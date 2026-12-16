import { prisma } from '@/lib/db/prisma'
import type { SessionUser } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { getSiteTimezone } from '@/lib/config/timezone.server'
import { canOpenThread, visibleInboxIds } from './access'
import { detailLine, shortDate } from './adapters/format'
import { SUGGEST_LIMIT } from './adapters/types'
import {
  getThreadDetail, linksForThread, listInboxes, listThreads, SEARCH_VECTOR,
  type ThreadListFilters, type ThreadListRow,
} from './db'
import { buildThreadContextQuery } from './identity'
import { participantLabel, threadUrlKey } from './list'
import { visibleChannelKeys } from './provider-registry'
import { rememberRemovedAutoLink } from './message-handlers-db'
import { identifyingTokens } from './related-terms'
import type { RecordLink } from './types'

// Another conversation, attached to this one as context.
//
// The case it was built for: somebody writes to a supplier asking for a price on
// a customer's behalf, with the customer's postcode and the products in it, and
// wants the customer's own first email beside it while the answers come in. So
// the picker does not wait to be told what to look for. Opened with nothing
// typed, it reads THIS conversation for the words that identify somebody or
// something (lib/related-terms.ts), asks the search index which other
// conversations hold them, and offers the best few - the customer's email
// first, because it holds their postcode AND their name AND the product.
//
// A link between two conversations is stored as an ordinary record link
// (uin_record_links), owned by this module: module 'unified-inbox', type
// 'thread', id the other conversation. No schema of its own, so a backup and a
// restore carry it with everything else, and a merge moves it the way it moves
// every other link.
//
// Two rules hold throughout:
//
//   - Nobody is offered, or shown, a conversation they could not open in the
//     inbox. A subject on a context line is the conversation's first line, and
//     naming one from an address somebody is not on is the same leak as
//     opening it. The visibility clause goes INSIDE the query that lists them
//     (E17), exactly as the inbox's own list does.
//   - Linking goes both ways. The supplier's answer belongs beside the
//     customer's email as much as the other way round, and a link only one of
//     the two conversations knows about is half a link.

export const THREAD_LINK_MODULE = 'unified-inbox'
export const THREAD_LINK_TYPE = 'thread'

/** Whether a stored link points at another conversation rather than a record. */
export function isThreadLink(link: Pick<RecordLink, 'moduleName' | 'recordType'>): boolean {
  return link.moduleName === THREAD_LINK_MODULE && link.recordType === THREAD_LINK_TYPE
}

/** One conversation offered in the picker. Shaped like a record suggestion, so
 *  the picker draws both the same way. */
export type ThreadSuggestion = {
  /** The conversation's id: what is sent back to attach it. */
  reference: string
  label: string
  detail: string | null
  status: string | null
  /** The query string that opens it in the inbox, after `?`. */
  open: string
}

/** The query string that opens one conversation in the inbox, by its readable
 *  address (threadUrlKey). */
function threadOpenQuery(row: ThreadListRow, timezone: string): string {
  return `tab=unified-inbox&thread=${encodeURIComponent(threadUrlKey(row, timezone))}`
}

/** Longest a subject is allowed to be on the context line, which is one line
 *  and already shared with every other record on the conversation. */
const MAX_LABEL_SUBJECT = 80

/** What a linked conversation is called: who it is with, and what about. The
 *  subject alone - "Re: Quote" - says nothing beside two others like it. */
export function threadLinkLabel(row: {
  subject: string | null
  participantName: string | null
  participantAddress: string | null
}): string {
  const raw = row.subject?.trim() || 'No subject'
  const subject = raw.length > MAX_LABEL_SUBJECT ? `${raw.slice(0, MAX_LABEL_SUBJECT)}...` : raw
  const who = row.participantName?.trim() || row.participantAddress?.trim()
  return who ? `${who}: ${subject}` : subject
}

// ---------------------------------------------------------------------------
// Who may see which conversations.
// ---------------------------------------------------------------------------

/**
 * The visibility half of the inbox's own list filters, for this reader: every
 * address they may read, the channels they may see, and the unrouted post only
 * for somebody who manages the whole thing - the same three answers the inbox
 * screen gives (components/admin/InboxPanel.tsx).
 */
async function visibilityFor(user: SessionUser): Promise<Pick<ThreadListFilters,
  'viewerUserId' | 'inboxIds' | 'includeUnrouted' | 'providerModules'>> {
  const allInboxes = await listInboxes()
  const [inboxIds, providerModules, includeUnrouted] = await Promise.all([
    visibleInboxIds(user, allInboxes.map((i) => i.id)),
    visibleChannelKeys(user),
    hasPermission(user, 'unifiedinbox.manage'),
  ])
  return { viewerUserId: user.id, inboxIds, includeUnrouted, providerModules }
}

/** The conversations this one already has attached, so the picker does not
 *  offer them again. */
function alreadyLinked(links: readonly RecordLink[]): Set<string> {
  return new Set(links.filter(isThreadLink).map((l) => l.recordId))
}

// ---------------------------------------------------------------------------
// Ranking by what the conversation says.
// ---------------------------------------------------------------------------

/** How many messages of this conversation are read for words. The newest
 *  thirty of a long conversation say everything the first thirty did. */
const MAX_OWN_MESSAGES = 30

/** How many candidates are ranked before the reader's own visibility trims
 *  them. Generous, because an address they cannot read may hold the best few. */
const MAX_CANDIDATES = 40

/**
 * A word in more messages than this says nothing about any one of them, and is
 * not used at all. One in a hundred of the site's messages, within sensible
 * bounds: on a small site "Birmingham" may be in a dozen and still worth
 * matching; on a big one, a supplier's town is in hundreds.
 */
export function commonWordCeiling(totalMessages: number): number {
  return Math.max(25, Math.min(400, Math.round(totalMessages / 100)))
}

type Candidate = {
  threadId: string
  score: number
  /** The words it shares with this conversation, most telling first, as they
   *  were written here. */
  tokens: string[]
  /** How many of those are NOT the other party's own vocabulary - their
   *  signature, their company - which is what says two conversations are about
   *  the same thing rather than with the same people. */
  own: number
  /** How many of those own words carry a digit: a postcode, a product code. */
  ownCoded: number
  /** Whether one of the own words could only ever belong to one customer: a
   *  long number, an address. */
  strong: boolean
}

/**
 * Whether a candidate is so plainly about the same thing that it is worth
 * saying so unasked, in the bar under the conversation's header.
 *
 * Deliberately far stricter than being on the picker's list. Four words in
 * common that are not merely the other party's signature, one of them a code -
 * a postcode, a product code - or six without one. A customer's enquiry behind
 * a supplier's quote shares their name, their town, their postcode and the
 * product, and clears this easily; two conversations that happen to mention
 * the same town do not.
 */
export function isStrongMatch(c: Pick<Candidate, 'own' | 'ownCoded' | 'strong'>): boolean {
  return (c.own >= 4 && (c.ownCoded >= 1 || c.strong)) || c.own >= 6
}

/**
 * Which candidates are worth offering at all.
 *
 * Two matching words, or one that could only ever belong to one customer - a
 * phone number, a tracking number, an address: one Capitalised word in common
 * is a coincidence. And nothing scoring under a fifth of the best, so a strong
 * match is not followed by a tail of conversations that merely share a town.
 */
export function worthOffering<T extends { score: number; tokens: string[]; strong: boolean }>(
  candidates: readonly T[],
): T[] {
  const kept = candidates.filter((c) => c.tokens.length >= 2 || c.strong)
  const best = kept[0]?.score ?? 0
  return kept.filter((c) => c.score >= best * 0.2)
}

/**
 * Every other conversation holding the identifying words of this one, best
 * first.
 *
 * Each word is weighed by how rare it is across the site's messages - the
 * search index is asked how many hold it, which it answers from the same GIN
 * index the search box uses (migrations/004_ui.sql), so this is one index probe
 * a word rather than a pass over the mail. Then:
 *
 *   - a word found in a message the OTHER party wrote counts double one found
 *     only in a message the site sent. The customer's own email holds their
 *     postcode because they typed it; a second supplier's quote request holds
 *     it because we did. Both are relevant, and the first is what is wanted;
 *   - a word the people on THIS conversation also use elsewhere counts a
 *     quarter. That is their signature, their company name, their phone number:
 *     true of every conversation with them, and so no evidence that any one of
 *     those is about the same thing as this one.
 *
 * A conversation scores each word once, however often it says it.
 */
export async function rankRelatedThreads(
  threadId: string,
  tokens: readonly string[],
  theirs: { emails: string[]; domains: string[] },
): Promise<Candidate[]> {
  const counted = await prisma.$queryRaw<{ total: number }[]>`
    SELECT count(*)::int AS "total" FROM "uin_messages"
  `
  const total = counted[0]?.total ?? 0
  const ceiling = commonWordCeiling(total)
  // Each word becomes the search index's own form of it, the same stemming the
  // index was built with. Only plain words and addresses survive, and each is
  // turned into a query by the tsquery cast rather than by to_tsquery, so a
  // lexeme is matched exactly as it is and nothing in it is read as syntax.
  const rows = await prisma.$queryRaw<{
    thread_id: string; score: number; tokens: string[]; own: number; own_coded: number; strong: boolean
  }[]>`
    WITH tokens AS (
      SELECT tok, ord FROM unnest(${tokens as string[]}::text[]) WITH ORDINALITY AS x(tok, ord)
    ),
    terms AS (
      SELECT lex AS term, (array_agg(tok ORDER BY ord))[1] AS token
        FROM tokens, unnest(tsvector_to_array(to_tsvector('english', tok))) AS lex
       WHERE lex ~ '^[[:alnum:]._@+-]+$' AND length(lex) <= 64
       GROUP BY lex
    ),
    hits AS (
      SELECT t.term, h."thread_id", h."direction", h."from_address"
        FROM terms t
        CROSS JOIN LATERAL (
          SELECT m."thread_id", m."direction", m."from_address"
            FROM "uin_messages" m
           WHERE ${SEARCH_VECTOR} @@ quote_literal(t.term)::tsquery
           LIMIT ${ceiling + 1}
        ) h
    ),
    rarity AS (
      SELECT h.term, count(*)::float AS n,
             bool_or(h."thread_id" <> ${threadId} AND h."direction" = 'in' AND (
               lower(h."from_address") = ANY(${theirs.emails}::text[])
               OR split_part(lower(h."from_address"), '@', 2) = ANY(${theirs.domains}::text[])
             )) AS theirs
        FROM hits h
       GROUP BY h.term
      HAVING count(*) <= ${ceiling}
    ),
    scored AS (
      SELECT h."thread_id", h.term, r.theirs,
             max(CASE WHEN h."direction" = 'in' THEN 1.0 ELSE 0.5 END)
               * CASE WHEN r.theirs THEN 0.25 ELSE 1.0 END
               * ln(greatest(${total}::float, 2) / r.n) AS w
        FROM hits h
        JOIN rarity r ON r.term = h.term
       WHERE h."thread_id" <> ${threadId}
       GROUP BY h."thread_id", h.term, r.n, r.theirs
    )
    SELECT s."thread_id",
           sum(s.w)::float AS "score",
           array_agg(t.token ORDER BY s.w DESC, t.token) AS "tokens",
           (count(*) FILTER (WHERE NOT s.theirs))::int AS "own",
           (count(*) FILTER (WHERE NOT s.theirs AND s.term ~ '[[:digit:]]'))::int AS "own_coded",
           coalesce(bool_or(NOT s.theirs AND (s.term ~ '@' OR (s.term ~ '[[:digit:]]' AND length(s.term) >= 5))), false) AS "strong"
      FROM scored s
      JOIN terms t ON t.term = s.term
     GROUP BY s."thread_id"
     ORDER BY sum(s.w) DESC, s."thread_id"
     LIMIT ${MAX_CANDIDATES}
  `
  return rows.map((r) => ({
    threadId: r.thread_id,
    score: Number(r.score),
    tokens: r.tokens ?? [],
    own: Number(r.own),
    ownCoded: Number(r.own_coded),
    strong: r.strong === true,
  }))
}

/** This conversation's own words - each message's subject and the top of its
 *  text - newest messages first. */
export async function threadTexts(threadId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ subject: string | null; body: string | null }[]>`
    SELECT "subject", left(coalesce("body_text", ''), 4000) AS "body"
      FROM "uin_messages"
     WHERE "thread_id" = ${threadId}
     ORDER BY "created_at" DESC
     LIMIT ${MAX_OWN_MESSAGES}
  `
  return rows.flatMap((r) => [r.subject ?? '', r.body ?? ''])
}

/** The detail line under one offered conversation: who, when, and - for one
 *  found by what it says - the words it shares with this one, so it is clear
 *  why it is on the list. */
function detailFor(row: ThreadListRow, timezone: string, shared: readonly string[] = []): string | null {
  return detailLine(
    participantLabel(row),
    shortDate(row.lastMessageAt, timezone),
    shared.length > 0 ? `mentions ${shared.slice(0, 4).join(', ')}` : null,
  )
}

/** The conversations somebody said are NOT related to this one, from the bar
 *  under its header. Any at all and the bar offers nothing more here (see
 *  suggestThreads). Stored where taken-
 *  off automatic links are (uin_record_link_removals), because it is the same
 *  answer: "not this one". Attaching one by hand clears it (recordLink). */
async function ignoredThreads(threadId: string): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<{ record_id: string }[]>`
    SELECT "record_id" FROM "uin_record_link_removals"
     WHERE "thread_id" = ${threadId}
       AND "module_name" = ${THREAD_LINK_MODULE}
       AND "record_type" = ${THREAD_LINK_TYPE}
  `
  return new Set(rows.map((r) => r.record_id))
}

/**
 * The conversations somebody could mean.
 *
 * 'browse', nothing typed: the ones that say the same identifying things as
 * this one, best first (see rankRelatedThreads), for the attach picker.
 *
 * 'browse', something typed: the inbox's own search - an address or part of
 * one, words of the subject, words of the messages - newest first, exactly as
 * the search box would find them.
 *
 * 'strong': at most one, and only a conversation so plainly about the same
 * thing (isStrongMatch) that the bar under the header offers it unasked. And
 * nothing at all once somebody has pressed Ignore on the bar here, or on the
 * other conversation of a pair that included this one.
 *
 * Every way, this conversation, the ones merged away and the ones already
 * attached are left out, and nothing the reader could not open is offered.
 */
export async function suggestThreads(
  user: SessionUser,
  threadId: string,
  personId: string | null,
  term: string,
  mode: 'browse' | 'strong' = 'browse',
): Promise<ThreadSuggestion[]> {
  const [visibility, links, timezone, ignored] = await Promise.all([
    visibilityFor(user),
    linksForThread(threadId),
    getSiteTimezone(),
    mode === 'strong' ? ignoredThreads(threadId) : Promise.resolve(new Set<string>()),
  ])
  // "Ignore" on the bar means "stop suggesting things here", not "not that
  // one, try the next". Leaving it at the one pressed sent the bar straight
  // back with the next-best match on the next opening, and the next-best match
  // is usually a lookalike - purchase order 119 after purchase order 120 - so
  // it read as the ignored suggestion coming back. One answer per pair, both
  // ways round, so the other conversation of an ignored pair goes quiet too.
  if (mode === 'strong' && ignored.size > 0) return []

  const linked = alreadyLinked(links)
  const typed = mode === 'browse' ? term.trim() : ''

  if (typed) {
    const rows = await listThreads({
      ...visibility,
      search: typed,
      status: 'all',
      page: 1,
      perPage: SUGGEST_LIMIT + linked.size + 1,
    })
    return rows
      .filter((row) => row.id !== threadId && !linked.has(row.id))
      .slice(0, SUGGEST_LIMIT)
      .map((row) => suggestion(row, detailFor(row, timezone), timezone))
  }

  const [texts, query] = await Promise.all([
    threadTexts(threadId),
    buildThreadContextQuery(threadId, personId),
  ])
  const emails = query?.emails ?? []
  const tokens = identifyingTokens(texts, new Set(emails))
  if (tokens.length === 0) return []

  const candidates = (await rankRelatedThreads(threadId, tokens, { emails, domains: query?.domains ?? [] }))
    .filter((c) => !linked.has(c.threadId) && !ignored.has(c.threadId))
  const ranked = mode === 'strong' ? candidates.filter(isStrongMatch) : worthOffering(candidates)
  if (ranked.length === 0) return []

  // The reader's visibility, applied the way the inbox list applies it - inside
  // the query - and then put back into the order the ranking chose.
  const rows = await listThreads({
    ...visibility,
    threadIds: ranked.map((c) => c.threadId),
    status: 'all',
    page: 1,
    perPage: ranked.length,
  })
  const byId = new Map(rows.map((row) => [row.id, row]))
  const limit = mode === 'strong' ? 1 : SUGGEST_LIMIT
  const out: ThreadSuggestion[] = []
  for (const candidate of ranked) {
    const row = byId.get(candidate.threadId)
    if (!row) continue
    out.push(suggestion(row, detailFor(row, timezone, candidate.tokens), timezone))
    if (out.length >= limit) break
  }
  return out
}

/** One row of the list as the picker and the bar draw it. */
function suggestion(row: ThreadListRow, detail: string | null, timezone: string): ThreadSuggestion {
  return {
    reference: row.id,
    label: threadLinkLabel(row),
    detail,
    status: null,
    open: threadOpenQuery(row, timezone),
  }
}

/**
 * "Not this one", from the bar under the header: remembered on both
 * conversations, since a pair that is not related is not related either way
 * round, and the other one would otherwise offer this one straight back.
 */
export async function ignoreThreadSuggestion(
  user: SessionUser,
  threadId: string,
  otherId: string,
): Promise<boolean> {
  const other = await getThreadDetail(otherId)
  if (!other || !await canOpenThread(user, other)) return false
  for (const [from, to] of [[threadId, otherId], [otherId, threadId]] as const) {
    await rememberRemovedAutoLink({
      threadId: from,
      moduleName: THREAD_LINK_MODULE,
      recordType: THREAD_LINK_TYPE,
      recordId: to,
      removedBy: user.id,
    })
  }
  return true
}

// ---------------------------------------------------------------------------
// Attaching, taking off, and showing.
// ---------------------------------------------------------------------------

/**
 * The conversation somebody chose, as it would be linked - or null when it is
 * not there, is this one, or is not theirs to open.
 *
 * A conversation that has since been merged into another is followed to the
 * one it now lives in: that is the conversation the reader would land in by
 * opening it, and linking the husk would be a link that opens somewhere else.
 */
export async function threadToLink(
  user: SessionUser,
  fromThreadId: string,
  targetId: string,
): Promise<{ id: string; label: string } | null> {
  const id = await currentThreadId(targetId)
  if (!id || id === fromThreadId) return null
  const thread = await getThreadDetail(id)
  if (!thread || !await canOpenThread(user, thread)) return null
  const rows = await listThreads({
    ...(await visibilityFor(user)),
    threadIds: [id],
    status: 'all',
    page: 1,
    perPage: 1,
  })
  // Not on the list after canOpenThread said yes is the conversation somebody
  // was asked to look at in a note (lib/access.ts) - theirs to open, outside
  // every list. The label is then built from the conversation itself.
  const row = rows[0]
  return {
    id,
    label: threadLinkLabel(row ?? {
      subject: thread.subject,
      participantName: thread.contactName,
      participantAddress: thread.contactAddress,
    }),
  }
}

/** Follows a chain of merges to the conversation that is still standing. */
async function currentThreadId(id: string): Promise<string | null> {
  let current = id
  for (let hop = 0; hop < 5; hop += 1) {
    const rows = await prisma.$queryRaw<{ merged_into_id: string | null }[]>`
      SELECT "merged_into_id" FROM "uin_threads" WHERE "id" = ${current}
    `
    if (rows.length === 0) return null
    const next = rows[0]!.merged_into_id
    if (!next) return current
    current = next
  }
  return null
}

/**
 * The links on a conversation as this reader may see them: every record link
 * as it stands, and only the linked conversations they could open themselves.
 *
 * A conversation since merged into another is shown as the one it now lives in,
 * a link that has come to point back at this conversation (after a merge of
 * the two) is dropped, and one whose conversation has gone - deleted, or kept
 * from this reader - is not drawn at all, so its subject is never shown to
 * somebody who could not read it.
 */
export async function visibleLinks(
  user: SessionUser,
  threadId: string,
  links: readonly RecordLink[],
): Promise<RecordLink[]> {
  if (!links.some(isThreadLink)) return [...links]
  const out: RecordLink[] = []
  const shown = new Set<string>()
  for (const link of links) {
    if (!isThreadLink(link)) { out.push(link); continue }
    const id = await currentThreadId(link.recordId)
    if (!id || id === threadId || shown.has(id)) continue
    const thread = await getThreadDetail(id)
    if (!thread || !await canOpenThread(user, thread)) continue
    shown.add(id)
    out.push(id === link.recordId ? link : { ...link, recordId: id })
  }
  return out
}

/** The other half of a link between two conversations: the link on the far
 *  conversation pointing back at this one, if there is one. */
export async function reverseThreadLinkId(threadId: string, otherThreadId: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "uin_record_links"
     WHERE "thread_id" = ${otherThreadId}
       AND "module_name" = ${THREAD_LINK_MODULE}
       AND "record_type" = ${THREAD_LINK_TYPE}
       AND "record_id" = ${threadId}
     LIMIT 1
  `
  return rows[0]?.id ?? null
}
