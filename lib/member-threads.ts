import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db/prisma'
import type { SessionUser } from '@/lib/auth/session'
import { canOpenThread, visibleInboxIds } from '@/modules/unified-inbox/lib/access'

// The email conversations with one site member, for the admin member page
// (core's members.admin-member-detail extension point).
//
// "With them" means either of two things, because neither alone is complete:
//   - the conversation's person has the member's address among their email
//     identities - the normal case, and the one that survives a person having
//     several addresses;
//   - the conversation's contact address IS the member's address - for a
//     thread whose people pass never ran and was left with no person at all.
// Matched case-insensitively on both sides, as everywhere else an address is
// compared.
//
// Conversations folded into another by a merge are left out: the one they were
// merged into is listed, and opening the loser only redirects to it anyway.
//
// Nobody is shown a conversation they could not open in the inbox itself. The
// candidates are read first, then each is put to the same guest-list question
// the inbox asks (lib/access.ts) - by address in one go for the usual case, by
// the full rule only for the odd one that address alone refuses.

export type MemberThread = {
  id: string
  inboxId: string | null
  subject: string | null
  preview: string | null
  status: 'open' | 'snoozed' | 'done'
  unread: boolean
  messageCount: number
  lastMessageAt: Date | null
  lastDirection: 'in' | 'out' | null
  inboxName: string | null
}

type Row = {
  id: string
  inbox_id: string | null
  provider_module: string | null
  subject: string | null
  preview: string | null
  status: 'open' | 'snoozed' | 'done'
  unread: boolean
  message_count: number
  last_message_at: Date | null
  last_direction: string | null
  absorbed_inbox_ids: string[] | null
}

export const MEMBER_THREADS_LIMIT = 50

export async function listMemberThreads(user: SessionUser, email: string): Promise<{ threads: MemberThread[]; more: boolean }> {
  const address = email.trim()
  if (!address) return { threads: [], more: false }

  const rows = await prisma.$queryRaw<Row[]>`
    SELECT t."id", t."inbox_id", t."provider_module", t."subject", t."preview", t."status", t."unread",
           t."message_count", t."last_message_at", t."last_direction",
           -- Every other address a merge has given it, as the lists read them.
           COALESCE(
             ARRAY(SELECT ti."inbox_id" FROM "uin_thread_inboxes" ti WHERE ti."thread_id" = t."id"),
             ARRAY[]::text[]
           ) AS absorbed_inbox_ids
    FROM "uin_threads" t
    WHERE t."channel" = 'email'
      AND t."merged_into_id" IS NULL
      AND (
        t."person_id" IN (
          SELECT i."person_id" FROM "uin_person_identities" i
          WHERE i."kind" = 'email' AND LOWER(i."value") = LOWER(${address})
        )
        OR LOWER(t."contact_address") = LOWER(${address})
      )
    ORDER BY t."last_message_at" DESC NULLS LAST, t."id"
    LIMIT ${MEMBER_THREADS_LIMIT + 1}
  `

  // A merged conversation belongs to every address it was merged across, and
  // anybody who can read ANY of them can read the whole of it (lib/access.ts) -
  // so the guest list is asked about all of them, not just the first.
  const homes = (row: Row): string[] => [row.inbox_id, ...(row.absorbed_inbox_ids ?? [])]
    .filter((id): id is string => !!id)
  const inboxIds = [...new Set(rows.flatMap(homes))]
  const readable = new Set(inboxIds.length > 0 ? await visibleInboxIds(user, inboxIds) : [])

  // The address each row is shown under: the one it is filed in when this
  // reader may see it, otherwise another it belongs to that they can. Never one
  // they cannot - naming it would be telling them it exists.
  const shownUnder = (row: Row): string | null => homes(row).find((id) => readable.has(id)) ?? null

  const allowed: Row[] = []
  for (const row of rows) {
    if (shownUnder(row)) { allowed.push(row); continue }
    if (await canOpenThread(user, {
      id: row.id,
      inboxId: row.inbox_id,
      providerModule: row.provider_module,
      absorbedInboxIds: row.absorbed_inbox_ids ?? [],
    })) allowed.push(row)
  }

  // Names for the addresses chosen, one lookup for the lot - the address a row
  // is filed in and, for a merged one, an address it was merged into alike.
  const wanted = [...new Set(allowed.map(shownUnder).filter((id): id is string => !!id))]
  const names = new Map<string, string>()
  if (wanted.length > 0) {
    const found = await prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT "id", "name" FROM "uin_inboxes" WHERE "id" IN (${Prisma.join(wanted)})
    `
    for (const inbox of found) names.set(inbox.id, inbox.name)
  }

  return {
    threads: allowed.slice(0, MEMBER_THREADS_LIMIT).map((r) => ({
      id: r.id,
      inboxId: shownUnder(r),
      subject: r.subject,
      preview: r.preview,
      status: r.status,
      unread: r.unread,
      messageCount: r.message_count,
      lastMessageAt: r.last_message_at,
      lastDirection: r.last_direction === 'in' || r.last_direction === 'out' ? r.last_direction : null,
      inboxName: shownUnder(r) ? names.get(shownUnder(r) as string) ?? null : null,
    })),
    more: rows.length > MEMBER_THREADS_LIMIT,
  }
}
