import { prisma } from '@/lib/db/prisma'
import { instantAtWallClock } from '@/lib/config/timezone'
import { parseThreadUrlKey, subjectSlug, threadUrlStamp } from './list'

// Finding the conversation an address names, now that the address is its
// subject and the moment it began rather than its id (see threadUrlKey in
// ./list.ts for the format and why).
//
// Server only: it reads the database. The writing half is in ./list.ts, which
// the browser imports.

/** Either side of the wall-clock time, how far to look. An hour, because the
 *  clocks going back puts one hour on the calendar twice and the time in the
 *  address cannot say which of the two it meant. */
const AMBIGUITY_MS = 60 * 60 * 1000

/**
 * The id of the conversation an address names.
 *
 * A bare id - every link written before the change, every notification already
 * sent - comes back exactly as it is. An address in the readable form is
 * looked up by its time, to the millisecond, on the site's wall clock; the
 * subject in it only decides between two conversations begun in the same
 * millisecond, which the live site has never had. So a conversation renamed
 * since the address was copied still opens.
 *
 * Nothing found is answered with the address itself, unresolved, and the panel
 * then says the conversation is not here - which is true.
 */
export async function resolveThreadRef(ref: string | null, timezone: string): Promise<string | null> {
  if (!ref) return null
  const key = parseThreadUrlKey(ref)
  if (!key) return ref

  const minute = instantAtWallClock(
    key.date,
    `${String(key.hour).padStart(2, '0')}:${String(key.minute).padStart(2, '0')}`,
    timezone,
  )
  const at = minute.getTime() + key.second * 1000 + key.ms
  // Narrowed in the query by the seconds and milliseconds past the minute,
  // which no timezone changes, so an hour's window either side costs a
  // handful of rows rather than an hour of somebody's mail.
  const rows = await prisma.$queryRaw<{ id: string; subject: string | null; created_at: Date }[]>`
    SELECT "id", "subject", "created_at"
      FROM "uin_threads"
     WHERE "created_at" BETWEEN ${new Date(at - AMBIGUITY_MS)} AND ${new Date(at + AMBIGUITY_MS)}
       AND (floor(extract(epoch FROM "created_at") * 1000)::bigint % 60000) = ${key.second * 1000 + key.ms}
     LIMIT 20
  `
  const wanted = ref.trim().slice(-'2026-12-14-124150-540'.length)
  const exact = rows.filter((row) => threadUrlStamp(row.created_at, timezone) === wanted)
  if (exact.length === 0) return ref
  return (exact.find((row) => subjectSlug(row.subject) === key.slug) ?? exact[0]!).id
}
