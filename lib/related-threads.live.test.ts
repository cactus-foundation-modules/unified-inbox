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
// "Which other conversation is this one about?", executed.
//
// The ranking behind the conversation picker is one raw query over the search
// index (lib/related-threads.ts), and nothing else in this repository runs it:
// tsc sees a template string, eslint sees a template string, and a build never
// executes a query. Three claims here are worth a real database:
//
//   THE QUERY PARSES AND USES THE INDEX'S OWN WORDS. Each proposed word is
//   stemmed the way the index was built and cast to a query; get either wrong
//   and nothing ever matches, which looks exactly like "nothing similar".
//
//   THE CUSTOMER'S EMAIL COMES FIRST. The case the feature was asked for: a
//   request for a quote sent to a supplier, naming the customer and their
//   postcode, must put the customer's own enquiry at the top - above a second
//   supplier asked the same thing, and above the supplier's other
//   conversations, which share every word of their signature.
//
//   COMMON WORDS COUNT FOR NOTHING. A word in more messages than the ceiling
//   allows ties nothing to anything.
//
// Skipped unless opted into, so a plain npm test never touches the network:
//
//   RUN_INBOX_RELATED_SQL=1 npx vitest run \
//     modules/unified-inbox/lib/related-threads.live.test.ts --testTimeout 120000
//
// with the deskwell-sys1 login exported (~/bin/cactus-db-gates.sh sets it).
// A SKIP HERE IS A FAIL - the whole point is that the SQL runs.
// ---------------------------------------------------------------------------

const shouldRun = process.env.RUN_INBOX_RELATED_SQL === '1'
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

type Related = typeof import('./related-threads')
type Terms = typeof import('./related-terms')
type ThreadUrl = typeof import('./thread-url')
type List = typeof import('./list')

type Message = { direction: 'in' | 'out'; from: string; to: string; subject: string; body: string }

describe.runIf(shouldRun)('the conversation picker ranking, against a real database', () => {
  let vps: VpsConfig
  let role: TestRole
  let database: TestDatabase
  let db: ExtendedPrismaClient
  let related: Related
  let terms: Terms
  let threadUrl: ThreadUrl
  let list: List
  let inboxId: string

  const ids: Record<string, string> = {}

  async function seed(name: string, at: string, messages: Message[]): Promise<void> {
    const rows = await db.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO "uin_threads"
         ("inbox_id", "channel", "subject", "subject_normalised", "preview",
          "last_message_at", "last_direction", "unread", "message_count", "status")
       VALUES ($1, 'email', $2, lower($2), $2, $3::timestamp, 'in', false, $4, 'open')
       RETURNING "id"`,
      inboxId,
      messages[0]!.subject,
      at,
      messages.length,
    )
    ids[name] = rows[0]!.id
    for (const [index, message] of messages.entries()) {
      await db.$executeRawUnsafe(
        `INSERT INTO "uin_messages"
           ("thread_id", "direction", "channel", "from_name", "from_address",
            "to_addresses", "cc_addresses", "subject", "body_text", "sent_at", "created_at")
         VALUES ($1, $2, 'email', $3, $3, ARRAY[$4]::text[], ARRAY[]::text[], $5, $6,
                 $7::timestamp + make_interval(mins => $8::int), $7::timestamp + make_interval(mins => $8::int))`,
        ids[name],
        message.direction,
        message.from,
        message.to,
        message.subject,
        message.body,
        at,
        index,
      )
    }
  }

  const FAYE_SIGNATURE = '\n\nKind regards,\nFaye Whitmore\nDynamic Office Seating\nUnit 5 Kingsway\nBloxwich\nWS3 2XN'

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
    database = await createTestDatabase(vps, `cactus_rt_uinrelated_${stamp}`, role)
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

    const inbox = await db.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO "uin_inboxes" ("name", "address") VALUES ('Sales', 'sales@example.co.uk') RETURNING "id"`,
    )
    inboxId = inbox[0]!.id

    related = await import('./related-threads')
    terms = await import('./related-terms')
    threadUrl = await import('./thread-url')
    list = await import('./list')

    // The customer's own enquiry: their name, their postcode, the product.
    await seed('customer', '2026-11-02T09:00:00Z', [{
      direction: 'in',
      from: 'patricia@blazesigns.example',
      to: 'sales@example.co.uk',
      subject: 'Chairs for our office',
      body: 'Hello, could I get a price for two Orbit chairs delivered to 12 Market Street, '
        + 'Broadstairs CT10 2XZ please?\n\nThanks\nPatricia Enderby',
    }])

    // The conversation the picker is opened on: the request for a quote sent
    // to a supplier on her behalf, and the supplier's answer under it.
    await seed('current', '2026-11-03T09:00:00Z', [
      {
        direction: 'out',
        from: 'sales@example.co.uk',
        to: 'faye@dynamic.example',
        subject: 'Quote request',
        body: 'Hi Faye,\n\nPlease could you quote for two Orbit chairs (ORBIT01) delivered to our customer '
          + 'Patricia Enderby at Broadstairs, CT10 2XZ.\n\nThanks,\nChris',
      },
      {
        direction: 'in',
        from: 'faye@dynamic.example',
        to: 'sales@example.co.uk',
        subject: 'Re: Quote request',
        body: `Hi Chris, the price is attached.${FAYE_SIGNATURE}`,
      },
    ])

    // A second supplier asked the same thing - relevant, but not the
    // customer's own words.
    await seed('sibling', '2026-11-03T10:00:00Z', [{
      direction: 'out',
      from: 'sales@example.co.uk',
      to: 'orders@otherseating.example',
      subject: 'Price please',
      body: 'Morning, can you price two Orbit chairs for Patricia Enderby at Broadstairs CT10 2XZ?',
    }])

    // The same supplier about somebody else entirely: shares her whole
    // signature with the current conversation and nothing else.
    await seed('supplier-other', '2026-10-01T09:00:00Z', [{
      direction: 'in',
      from: 'faye@dynamic.example',
      to: 'sales@example.co.uk',
      subject: 'Your order has shipped',
      body: `Hi Chris, the desks for Mr Pemberton at Truro TR1 3AB left today.${FAYE_SIGNATURE}`,
    }])

    // Thirty conversations that all say "Thanks" and "Chris" and "Office",
    // which puts those words over the ceiling, and none of the identifying ones.
    for (let i = 0; i < 30; i++) {
      await seed(`noise-${i}`, '2026-09-01T09:00:00Z', [{
        direction: 'in',
        from: `someone${i}@elsewhere.example`,
        to: 'sales@example.co.uk',
        subject: `Office question ${i}`,
        body: `Hi Chris, a quick question about the Office range. Thanks, Sam Number${i}`,
      }])
    }
  }, 600_000)

  afterAll(async () => {
    await db?.$disconnect().catch(() => {})
    if (!vps) return
    if (database) await dropTestDatabase(vps, database.name).catch(() => {})
    if (role) await dropTestRole(vps, role.name).catch(() => {})
    await dropStaleTestObjects(vps).catch(() => {})
  }, 600_000)

  const rank = async () => {
    const texts = await related.threadTexts(ids.current!)
    const tokens = terms.identifyingTokens(texts, new Set(['faye@dynamic.example']))
    return related.rankRelatedThreads(ids.current!, tokens, {
      emails: ['faye@dynamic.example'],
      domains: ['dynamic.example'],
    })
  }

  it('puts the customer\'s own email first', async () => {
    const ranked = await rank()
    expect(ranked[0]?.threadId).toBe(ids.customer)
    // And says why, in the words as they were written.
    expect(ranked[0]?.tokens).toEqual(expect.arrayContaining(['CT10', '2XZ', 'Patricia', 'Enderby', 'Broadstairs']))
  })

  it('ranks a second supplier asked the same thing above the first supplier\'s other mail', async () => {
    const order = (await rank()).map((c) => c.threadId)
    expect(order.indexOf(ids.sibling!)).toBeGreaterThan(0)
    const other = order.indexOf(ids['supplier-other']!)
    if (other !== -1) expect(other).toBeGreaterThan(order.indexOf(ids.sibling!))
  })

  it('never offers the conversation itself, and ties nothing together on common words', async () => {
    const ranked = await rank()
    expect(ranked.map((c) => c.threadId)).not.toContain(ids.current)
    const offered = related.worthOffering(ranked).map((c) => c.threadId)
    expect(offered).toContain(ids.customer)
    for (let i = 0; i < 30; i++) expect(offered).not.toContain(ids[`noise-${i}`])
  })

  it('answers with nothing, rather than failing, for a conversation with no identifying words', async () => {
    expect(await related.rankRelatedThreads(ids['noise-0']!, [], { emails: [], domains: [] })).toEqual([])
  })

  it('puts the customer\'s email under the thread header, and not the supplier\'s other mail', async () => {
    const ranked = await rank()
    expect(related.isStrongMatch(ranked[0]!)).toBe(true)
    const other = ranked.find((c) => c.threadId === ids['supplier-other'])
    if (other) expect(related.isStrongMatch(other)).toBe(false)
  })

  // -------------------------------------------------------------------------
  // A conversation's readable address, looked up: the other raw query this
  // change brings (lib/thread-url.ts), on the start time to the millisecond.
  // -------------------------------------------------------------------------

  const startThread = async (subject: string, createdAt: string): Promise<{ id: string; subject: string; createdAt: Date }> => {
    const rows = await db.$queryRawUnsafe<{ id: string; created_at: Date }[]>(
      `INSERT INTO "uin_threads"
         ("inbox_id", "channel", "subject", "subject_normalised", "preview",
          "last_message_at", "last_direction", "unread", "message_count", "status", "created_at")
       VALUES ($1, 'email', $2, lower($2), $2, $3::timestamptz AT TIME ZONE 'UTC', 'in', false, 0, 'open',
               $3::timestamptz AT TIME ZONE 'UTC')
       RETURNING "id", "created_at"`,
      inboxId,
      subject,
      createdAt,
    )
    return { id: rows[0]!.id, subject, createdAt: rows[0]!.created_at }
  }

  it('opens the conversation an address names, and an old id link as it always did', async () => {
    const thread = await startThread('Delivery to Broadstairs', '2026-12-14T12:41:50.540Z')
    const key = list.threadUrlKey(thread, 'Europe/London')
    expect(key).toBe('delivery-to-broadstairs-2026-12-14-124150-540')
    expect(await threadUrl.resolveThreadRef(key, 'Europe/London')).toBe(thread.id)
    // Renamed since the address was copied: the time still finds it.
    expect(await threadUrl.resolveThreadRef('old-subject-2026-12-14-124150-540', 'Europe/London')).toBe(thread.id)
    expect(await threadUrl.resolveThreadRef(thread.id, 'Europe/London')).toBe(thread.id)
    // One millisecond out is somebody else's conversation, or nobody's.
    expect(await threadUrl.resolveThreadRef('delivery-to-broadstairs-2026-12-14-124150-541', 'Europe/London'))
      .toBe('delivery-to-broadstairs-2026-12-14-124150-541')
    expect(await threadUrl.resolveThreadRef(null, 'Europe/London')).toBeNull()
  })

  it('reads the time on the site\'s clock, summer time included', async () => {
    const thread = await startThread('Summer order', '2026-07-01T08:05:09.007Z')
    const key = list.threadUrlKey(thread, 'Europe/London')
    expect(key).toBe('summer-order-2026-07-01-090509-007')
    expect(await threadUrl.resolveThreadRef(key, 'Europe/London')).toBe(thread.id)
  })

  it('tells apart the two half past ones of the night the clocks go back, by subject', async () => {
    // 01:30:00.123 on Sunday the 25th of October 2026 happened twice in
    // London: once in summer time, once an hour later in winter time.
    const summer = await startThread('First of two', '2026-10-25T00:30:00.123Z')
    const winter = await startThread('Second of two', '2026-10-25T01:30:00.123Z')
    const summerKey = list.threadUrlKey(summer, 'Europe/London')
    const winterKey = list.threadUrlKey(winter, 'Europe/London')
    expect(summerKey).toBe('first-of-two-2026-10-25-013000-123')
    expect(winterKey).toBe('second-of-two-2026-10-25-013000-123')
    expect(await threadUrl.resolveThreadRef(summerKey, 'Europe/London')).toBe(summer.id)
    expect(await threadUrl.resolveThreadRef(winterKey, 'Europe/London')).toBe(winter.id)
  })
})
