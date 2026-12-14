import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@prisma/client'
// Type only, and the queries are imported inside beforeAll: the shared Prisma
// client is built the first time it is imported and reads DATABASE_URL as it
// goes.
import type { ExtendedPrismaClient } from '@/lib/db/prisma'
import {
  vpsConfigFromEnv,
  createTestRole,
  createTestDatabase,
  dropTestDatabase,
  dropTestRole,
  dropStaleTestObjects,
  type VpsConfig,
  type TestRole,
  type TestDatabase,
} from '@/lib/backup/vps-database'

// ---------------------------------------------------------------------------
// Notes on a draft, executed (lib/draft-notes.ts, migrations/082_draft_notes.sql).
//
// Every query here is raw SQL, which nothing else in this repository runs. The
// claims worth a real database:
//
//   A NOTE IS KEPT AND READ BACK, oldest first, with its writer's name.
//
//   SENDING MOVES THE NOTES ONTO THE CONVERSATION, as internal notes, with the
//   times they were written - once. A second carry (a Send pressed twice) moves
//   nothing, and somebody else's draft id moves nothing.
//
//   DISCARDING TAKES THE NOTES WITH IT, and a note outlives its writer's
//   account.
//
//   THE BELL GOES UP for the author, pointing at their own draft.
//
// Skipped unless opted into, so a plain npm test never touches the network:
//
//   RUN_INBOX_DRAFT_NOTES=1 npx vitest run \
//     modules/unified-inbox/lib/draft-notes.live.test.ts --testTimeout 120000
//
// with the deskwell-sys1 login exported (~/bin/cactus-db-gates.sh sets it).
// A SKIP HERE IS A FAIL - the whole point is that the SQL runs.
// ---------------------------------------------------------------------------

const shouldRun = process.env.RUN_INBOX_DRAFT_NOTES === '1'
if (shouldRun) {
  try {
    ;(process as unknown as { loadEnvFile: (p: string) => void }).loadEnvFile('.env')
  } catch {
    // No .env - the guard below fails the suite loudly rather than skipping.
  }
}

const CORE_SCHEMA = path.join(process.cwd(), 'prisma/migrations/20260626000000_init/migration.sql')
const MODULE_MIGRATIONS = path.join(process.cwd(), 'modules/unified-inbox/migrations')

const KEY = 'a'.repeat(64)

type Extension = (typeof import('@/lib/db/prisma'))['stalePlanRetryExtension']

async function connect(uri: string, extension: Extension): Promise<ExtendedPrismaClient> {
  const db = new PrismaClient({ datasourceUrl: uri }).$extends(extension)
  for (let attempt = 0; ; attempt++) {
    try {
      await db.$queryRawUnsafe('SELECT 1')
      return db
    } catch (err) {
      if (attempt >= 15) throw err
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
}

type Notes = typeof import('./draft-notes')
type Stars = typeof import('./starred-folders')

describe.runIf(shouldRun)('notes on a draft, against a real database', () => {
  let vps: VpsConfig
  let role: TestRole
  let database: TestDatabase
  let db: ExtendedPrismaClient
  let notes: Notes
  let stars: Stars
  let purchasing: string
  let sarahsInbox: string

  async function user(id: string, name: string): Promise<void> {
    await db.$executeRawUnsafe(
      `INSERT INTO "User" ("id", "email", "username", "displayName", "roleId", "updatedAt")
       VALUES ($1, $2, $3, $4, 'role-staff', now())`,
      id, `${id}@example.co.uk`, id, name,
    )
  }

  async function draft(author: string, inboxId: string, subject: string): Promise<string> {
    const rows = await db.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO "uin_drafts" ("author_user_id", "inbox_id", "mode", "to_addresses", "subject", "body")
       VALUES ($1, $2, 'new', ARRAY['faye@dynamic.example']::text[], $3, 'Please quote for seven desks.')
       RETURNING "id"`,
      author, inboxId, subject,
    )
    return rows[0]!.id
  }

  async function thread(subject: string): Promise<string> {
    const rows = await db.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO "uin_threads"
         ("inbox_id", "channel", "subject", "subject_normalised", "preview",
          "last_message_at", "last_direction", "unread", "message_count", "status")
       VALUES ($1, 'email', $2, lower($2), $2, now(), 'out', false, 1, 'open')
       RETURNING "id"`,
      purchasing, subject,
    )
    return rows[0]!.id
  }

  beforeAll(async () => {
    if (!process.env.OVH_SERVER || !process.env.OVH_USER || (!process.env.OVH_PASSWORD && !process.env.OVH_SSH_KEY)) {
      throw new Error(
        'OVH_SERVER, OVH_USER and OVH_SSH_KEY (or OVH_PASSWORD) are needed for this suite. '
        + 'Export the database server details - a skip here is a fail.',
      )
    }
    vps = vpsConfigFromEnv()
    await dropStaleTestObjects(vps)

    const stamp = Date.now()
    role = await createTestRole(vps, `cactus_rt_role_${stamp}`)
    database = await createTestDatabase(vps, `cactus_rt_uindraftnotes_${stamp}`, role)
    process.env.DATABASE_URL = database.connectionUri
    process.env.ENCRYPTION_KEY = KEY

    const { stalePlanRetryExtension } = await import('@/lib/db/prisma')
    const { splitSqlStatements } = await import('@/lib/backup/restore')
    db = await connect(database.connectionUri, stalePlanRetryExtension)

    const applyFile = async (file: string) => {
      for (const statement of splitSqlStatements(readFileSync(file, 'utf8'))) {
        await db.$executeRawUnsafe(statement)
      }
    }
    await applyFile(CORE_SCHEMA)
    for (const file of readdirSync(MODULE_MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
      await applyFile(path.join(MODULE_MIGRATIONS, file))
    }
    // Twice: a module migration runs again on every install that has it, so it
    // has to be harmless the second time.
    await applyFile(path.join(MODULE_MIGRATIONS, '082_draft_notes.sql'))
    await applyFile(path.join(MODULE_MIGRATIONS, '083_starred_folders.sql'))

    await db.$executeRawUnsafe(`INSERT INTO "Role" ("id", "name") VALUES ('role-staff', 'Staff')`)
    await user('sarah', 'Sarah Owens')
    await user('chris', 'Chris Taylor')
    await user('marcus', 'Marcus Lee')

    const shared = await db.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO "uin_inboxes" ("name", "address") VALUES ('Purchasing', 'purchasing@example.co.uk') RETURNING "id"`,
    )
    purchasing = shared[0]!.id
    const own = await db.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO "uin_inboxes" ("name", "address", "kind", "owner_user_id")
       VALUES ('Sarah Owens', 'sarah@example.co.uk', 'individual', 'sarah') RETURNING "id"`,
    )
    sarahsInbox = own[0]!.id

    notes = await import('./draft-notes')
    stars = await import('./starred-folders')
  }, 600_000)

  afterAll(async () => {
    await db?.$disconnect().catch(() => {})
    if (!vps) return
    if (database) await dropTestDatabase(vps, database.name).catch(() => {})
    if (role) await dropTestRole(vps, role.name).catch(() => {})
    await dropStaleTestObjects(vps).catch(() => {})
  }, 600_000)

  it('keeps a note and reads it back, oldest first, with who wrote it', async () => {
    const id = await draft('sarah', purchasing, 'Quote request: seven desks')
    const first = await notes.addDraftNote(id, 'chris', 'The second desk is on last year\'s price.')
    await db.$executeRawUnsafe(
      `UPDATE "uin_draft_notes" SET "created_at" = now() - interval '1 hour' WHERE "id" = $1`, first.id,
    )
    await notes.addDraftNote(id, 'sarah', 'Fixed, thanks.')
    const read = await notes.listDraftNotes(id)
    expect(read.map((n) => [n.authorName, n.text])).toEqual([
      ['Chris Taylor', 'The second desk is on last year\'s price.'],
      ['Sarah Owens', 'Fixed, thanks.'],
    ])
  })

  it('moves the notes onto the conversation when the draft is sent, once, keeping their times', async () => {
    const id = await draft('sarah', purchasing, 'Quote request: chairs')
    const note = await notes.addDraftNote(id, 'chris', 'Ask about the black frame too.')
    await db.$executeRawUnsafe(
      `UPDATE "uin_draft_notes" SET "created_at" = '2026-12-14 09:15:30.250' WHERE "id" = $1`, note.id,
    )
    const sentOn = await thread('Quote request: chairs')

    // Somebody else's id moves nothing: the send route hands over whatever
    // draft the composer was carrying.
    expect(await notes.carryDraftNotes(id, 'chris', sentOn)).toBe(0)

    expect(await notes.carryDraftNotes(id, 'sarah', sentOn)).toBe(1)
    const onThread = await db.$queryRawUnsafe<{ direction: string; body_text: string; body_html: string; author_user_id: string; sent_at: Date }[]>(
      `SELECT "direction", "body_text", "body_html", "author_user_id", "sent_at"
         FROM "uin_messages" WHERE "thread_id" = $1`,
      sentOn,
    )
    expect(onThread).toHaveLength(1)
    expect(onThread[0]).toMatchObject({
      direction: 'note',
      body_text: 'Ask about the black frame too.',
      author_user_id: 'chris',
    })
    expect(onThread[0]!.sent_at.toISOString()).toBe('2026-12-14T09:15:30.250Z')
    const events = await db.$queryRawUnsafe<{ kind: string }[]>(
      `SELECT "kind" FROM "uin_events" WHERE "thread_id" = $1`, sentOn,
    )
    expect(events.map((e) => e.kind)).toEqual(['note'])

    // Pressed twice: nothing more.
    expect(await notes.carryDraftNotes(id, 'sarah', sentOn)).toBe(0)
    expect(await notes.listDraftNotes(id)).toEqual([])
  })

  it('escapes a note on its way onto the conversation', async () => {
    const id = await draft('sarah', purchasing, 'Quote request: tables')
    await notes.addDraftNote(id, 'chris', '<b>Bold</b> & brash\nsecond line')
    const sentOn = await thread('Quote request: tables')
    await notes.carryDraftNotes(id, 'sarah', sentOn)
    const html = await db.$queryRawUnsafe<{ body_html: string }[]>(
      `SELECT "body_html" FROM "uin_messages" WHERE "thread_id" = $1`, sentOn,
    )
    expect(html[0]!.body_html).toBe('&lt;b&gt;Bold&lt;/b&gt; &amp; brash<br>second line')
  })

  it('throws the notes away with the draft, and keeps a note when its writer leaves', async () => {
    const id = await draft('sarah', purchasing, 'Quote request: lamps')
    await notes.addDraftNote(id, 'marcus', 'Lamps are discontinued.')
    await db.$executeRawUnsafe(`DELETE FROM "User" WHERE "id" = 'marcus'`)
    const kept = await notes.listDraftNotes(id)
    expect(kept).toHaveLength(1)
    expect(kept[0]!.authorUserId).toBeNull()
    expect(kept[0]!.authorName).toBeNull()

    await db.$executeRawUnsafe(`DELETE FROM "uin_drafts" WHERE "id" = $1`, id)
    const left = await db.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS "n" FROM "uin_draft_notes" WHERE "draft_id" = $1`, id,
    )
    expect(left[0]!.n).toBe(0)
  })

  it("rings the author's bell, pointing at their own draft, and the coverer's when the author answers", async () => {
    const id = await draft('sarah', purchasing, 'Quote request: pedestals')
    const fromChris = await notes.addDraftNote(id, 'chris', 'Wrong postcode.')
    await notes.notifyDraftNote({ draftId: id, draftAuthorId: 'sarah', writerId: 'chris', noteId: fromChris.id })
    const answer = await notes.addDraftNote(id, 'sarah', 'Changed.')
    await notes.notifyDraftNote({ draftId: id, draftAuthorId: 'sarah', writerId: 'sarah', noteId: answer.id })

    const bells = await db.$queryRawUnsafe<{ dedupeKey: string; title: string; link: string }[]>(
      `SELECT "dedupeKey", "title", "link" FROM "Notification" WHERE "dedupeKey" LIKE $1 ORDER BY "title"`,
      `unified-inbox:draft-note:${id}:%`,
    )
    expect(bells).toEqual([
      {
        dedupeKey: `unified-inbox:draft-note:${id}:sarah`,
        title: 'Chris Taylor left Sarah Owens a note on a draft',
        link: `/inbox?tab=unified-inbox&compose=1&draft=${id}`,
      },
      {
        dedupeKey: `unified-inbox:draft-note:${id}:chris`,
        title: 'Sarah Owens answered Chris Taylor\'s note on a draft',
        link: `/inbox?tab=unified-inbox&inbox=${encodeURIComponent(`drafts:${sarahsInbox}`)}&draft=${id}`,
      },
    ])
  })

  // -------------------------------------------------------------------------
  // Starred folders (lib/starred-folders.ts, migrations/083_starred_folders.sql),
  // in the same database: the other raw SQL this change brings.
  // -------------------------------------------------------------------------

  it('stars a folder for somebody who has never arranged their rail, and keeps their order', async () => {
    expect(await stars.starredFoldersFor('chris')).toEqual([])
    expect(await stars.setFolderStarred('chris', `drafts:${sarahsInbox}`, true)).toEqual([`drafts:${sarahsInbox}`])
    // Twice is once.
    expect(await stars.setFolderStarred('chris', `drafts:${sarahsInbox}`, true)).toEqual([`drafts:${sarahsInbox}`])
    expect(await stars.setFolderStarred('chris', `sent:${sarahsInbox}`, true))
      .toEqual([`drafts:${sarahsInbox}`, `sent:${sarahsInbox}`])

    // Rearranging the top of the rail leaves the stars alone, and the other way round.
    const lib = await import('./db')
    await lib.setRailOrder('chris', ['sent', 'all'])
    expect(await lib.railOrderFor('chris')).toEqual(['sent', 'all'])
    expect(await stars.starredFoldersFor('chris')).toEqual([`drafts:${sarahsInbox}`, `sent:${sarahsInbox}`])

    expect(await stars.setFolderStarred('chris', `drafts:${sarahsInbox}`, false)).toEqual([`sent:${sarahsInbox}`])
    expect(await lib.railOrderFor('chris')).toEqual(['sent', 'all'])
    // Unstarring for somebody with no row at all is nothing, not an error.
    expect(await stars.setFolderStarred('sarah', `drafts:${sarahsInbox}`, false)).toEqual([])
  })

  it('stops adding stars at the ceiling', async () => {
    const { MAX_STARRED_FOLDERS } = await import('./list')
    for (let i = 0; i < MAX_STARRED_FOLDERS + 3; i++) {
      await stars.setFolderStarred('sarah', `sent:inbox-${i}`, true)
    }
    expect(await stars.starredFoldersFor('sarah')).toHaveLength(MAX_STARRED_FOLDERS)
  })
})
