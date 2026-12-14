// ---------------------------------------------------------------------------
// The reading screen's pure half: what the URL means, what a row says, and
// where a quoted reply stops being new writing and starts being history.
//
// All of it is here rather than in a component for two reasons. It is the part
// worth testing, and the panel is a server component - the tabs, the list and
// the thread are all rendered from the query string, because the core Inbox
// host renders only the tab the URL asks for and hands the params straight
// through. Anything held in client state would describe a screen the server had
// not drawn.
// ---------------------------------------------------------------------------

import { calendarDateIn, formatInSiteTimezone, normaliseTimezone, wallClockDaysAhead } from '@/lib/config/timezone'

export const PER_PAGE = 25

/** The four states a conversation is genuinely in, which is what a search can
 *  be pointed at and what the column actually holds. */
export type SearchStatus = 'open' | 'snoozed' | 'done' | 'all'

/** The four above, plus the one the tab row adds on a shared address: the open
 *  conversations nobody has picked up yet.
 *
 *  A cut across `open` rather than a fifth state in the table, which is exactly
 *  what it is - a shared address is a queue, and "has anybody taken this?" is
 *  the first question asked of a queue every morning. It rides in the same
 *  `status` slot because it is the same choice, what the list is a list of, and
 *  two params that cannot both be true have no business being two params. It is
 *  deliberately NOT the `assignee=unassigned` filter wearing a tab: that one
 *  answers the same question of any status, and the pair of them contradicting
 *  each other is settled where each is set rather than left to the reader. */
export type StatusFilter = SearchStatus | 'unassigned'

export type InboxParams = {
  /** The inbox chosen in the tabs, or null for everything this person may see. */
  inboxId: string | null
  /** A channel another module owns, chosen in the tabs. Written `m:<module>` in
   *  the address, because it takes the same place as an inbox and there is no
   *  sense in two params that cannot both be true. */
  providerModule: string | null
  /** The "Not filed" tab: mail that reached the account and matched
   *  none of the site's addresses. Only somebody who administers the whole
   *  thing sees it at all. */
  unroutedOnly: boolean
  /** The "Drafts" tab: this person's own half-written messages,
   *  across every address they can write from. It takes the same slot as an
   *  inbox because it is the same choice - what the list is a list of. */
  draftsOnly: boolean
  /** The "Scheduled" tab: this person's own messages with a departure time on
   *  them, waiting for it. The same rows as Drafts, in the same table, split
   *  off it because they answer a different question - "what is going out
   *  without me" rather than "what have I not finished" - and a list holding
   *  both made the Drafts count read as work outstanding when half of it was
   *  work already decided. Same slot as an inbox, same reason as the rest. */
  scheduledOnly: boolean
  /** The "Sent" tab: everything that has left, across every address this person
   *  may read. Takes the same slot for the same reason. */
  sentOnly: boolean
  /** The "Contacts" tab: the address book rather than the post. Takes the same
   *  slot as an inbox because it is the same choice - what the list on the left
   *  is a list of. */
  contactsOnly: boolean
  /** The "Campaigns" tab: the same email to a great many people. Same slot
   *  again, and the same reason. */
  campaignsOnly: boolean
  /** The "Mentioned" tab: conversations colleagues have tagged this person in.
   *  Same slot again - it is a list of things to work through, and which list
   *  is on the left is one choice. */
  mentionsOnly: boolean
  /** The "Spam" tab: what THIS reader has marked as junk, across every address
   *  they can read. Same slot again, and the same reason.
   *
   *  One person's own, always. Junk is an opinion rather than a fact about the
   *  mail (see migrations/041_spam.sql), so unlike Sent and Mentioned there is
   *  no colleague's version of this folder to scope it to: `sam@` has no spam
   *  folder, Sam does. */
  spamOnly: boolean
  /** The "Bin" tab: what THIS reader has deleted, across every address they can
   *  read. Same slot again, and the same reason.
   *
   *  Scoped the way Spam is - `bin:<inbox id>` is the bin of whoever owns that
   *  address - because a conversation deleted out of a colleague's own address
   *  lands in THEIR bin, and somebody covering their post has to be able to go
   *  and look at it. It is the one folder where that matters most: the Bin has
   *  a button on it that destroys what is in it. */
  binOnly: boolean
  /** Which colleague's address the Sent or Mentioned list above is narrowed to,
   *  or null for this reader's own across every address they can read. The rail
   *  offers no Drafts folder under a colleague - a draft is its author's - but
   *  an address typed into this slot beside `drafts` still narrows the reader's
   *  OWN drafts to the ones filed on it, which is all the query will hand back.
   *
   *  Written into the same slot as everything else - `sent:<id>` - because it is
   *  the same choice, what the list on the left is a list of, and two params
   *  that cannot both be true have no business being two params. Null on every
   *  other tab: an inbox chosen in the ordinary way is `inboxId`, and reading
   *  one out of the other is how a Sent folder ends up scoped to a conversation
   *  list's address. */
  folderInboxId: string | null
  /** Which campaign is open, if any. */
  campaignId: string | null
  /** Which half of the address book is being listed. Only read on the Contacts
   *  tab, where the two are the same people seen from either end. */
  contactsView: ContactsView
  /** The organisation whose own card is open, if any. */
  organisationId: string | null
  /** The labels the contacts list is narrowed to, if any. A contact wearing
   *  any one of them is shown. */
  categoryIds: string[]
  /** Bringing an address book in from a file. */
  importing: boolean
  /** Whether the open card is being corrected rather than read. */
  editingContact: boolean
  status: StatusFilter
  unreadOnly: boolean
  /** Which end of the list to start at. Only ever the two, and only ever off
   *  the one word in the address - nothing a reader types reaches an ORDER BY
   *  (see THREAD_LIST_ORDER in lib/db.ts). */
  oldestFirst: boolean
  /** A user id, the literal 'unassigned', or null for no filter. */
  assignee: string | null
  search: string | null
  /** Whether this address is a search's OWN screen rather than a list somebody
   *  has narrowed where it stands. The two ask the same question of the same
   *  rows - the difference is what is drawn over them: the box in the head of
   *  the list narrows what is in front of you and leaves the screen alone,
   *  while the search everybody arrives at through the magnifier draws its own
   *  head across the list and the conversation, with every cut it made showing
   *  in it. Written as one word in the address rather than guessed from the
   *  cuts, because a search typed into the little box is not the same act and
   *  has no business rearranging the screen. */
  searchPage: boolean
  /** The narrower cuts the search dialog can add on top of the words: who it
   *  came from, who it went to, what the subject says, whether anything is
   *  attached, and the two ends of a date range. All of them optional, all of
   *  them read off the address like everything else on this screen. */
  fromText: string | null
  toText: string | null
  /** Somebody who is anywhere on the conversation - who a message came from,
   *  or who one went or was copied to. What pressing an outsider's address on
   *  a message asks for: everything they are in. */
  withText: string | null
  subjectText: string | null
  withAttachment: boolean
  /** Calendar dates, "YYYY-MM-DD", meant in the site's own timezone. Kept as
   *  the strings they arrived as: turning them into instants needs the zone,
   *  which this file has no business knowing. */
  after: string | null
  before: string | null
  page: number
  /** The conversation open on the right, if any. */
  threadId: string | null
  /** The one message in that conversation to open on, if the address names one.
   *  Where a mention, a sent row or a search hit points: at the message itself
   *  rather than at the top of whatever it is in. Only means anything beside
   *  `threadId`, and only if that conversation holds it. */
  messageId: string | null
  /** Composing a brand new message rather than answering one. */
  composing: boolean
  /** Which of the four the compose button was asked for. An email unless the
   *  address says otherwise, so every link written before the menu existed
   *  still opens the thing it always opened. */
  composeKind: ComposeKind
  /** The draft being finished, if the address names one. */
  draftId: string | null
  /** The person whose own page is open, if any. Takes the same place on the
   *  screen as a conversation, because it answers the same question about the
   *  same human from a different angle. */
  personId: string | null
  /** A contact record shown in a dialog over the open conversation - pressing
   *  the name under its subject. Only means anything with a conversation open;
   *  on its own, `person` is the way to show somebody. */
  contactCardId: string | null
}

export type ContactsView = 'people' | 'organisations'

/** The five things the new-message button can start. `email` is what the button
 *  itself does; the other four are on the little menu beside it. */
export type ComposeKind = 'email' | 'discussion' | 'sms' | 'call' | 'contact'

const COMPOSE_KINDS: ComposeKind[] = ['email', 'discussion', 'sms', 'call', 'contact']

/** What `?compose=` says, read defensively. '1' is the email composer and
 *  predates the menu, so every link written before it still opens what it
 *  always opened. Anything else at all opens nothing: a value nobody wrote is a
 *  mistyped address rather than an instruction, and this screen has always
 *  treated it that way. */
/** `?cat=` holds one label id or several joined with commas - ids are random
 *  strings with no commas in them, so the comma is free to be the separator.
 *  Capped, deduplicated and emptied of blanks, since it is typed into an
 *  address by whoever likes. */
export function parseCategoryIds(raw: string | undefined): string[] {
  if (!raw) return []
  return [...new Set(raw.split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 50)
}

export function parseComposeKind(raw: string | undefined): ComposeKind | null {
  if (!raw) return null
  if (raw === '1') return 'email'
  return COMPOSE_KINDS.includes(raw as ComposeKind) ? (raw as ComposeKind) : null
}

/** What a search may be narrowed to. The queue is not one of them: "nobody has
 *  picked this up" is a question about the address somebody is standing in, and
 *  a search looks across every address they can read. */
const STATUSES: SearchStatus[] = ['open', 'snoozed', 'done', 'all']

/** And what the tab row may be on, which is the four plus the queue. */
const TAB_STATUSES: StatusFilter[] = [...STATUSES, 'unassigned']

/** What "start a new one" is written as in the address. A word rather than a
 *  blank, so a link that dropped its value cannot be mistaken for it. */
export const NEW_CONTACT = 'new'

/** One of the search dialog's own boxes, trimmed and capped. Same ceiling as
 *  the words themselves: nothing on this screen has any business handing a
 *  thousand characters to a LIKE. */
function text(raw: string | undefined): string | null {
  const value = (raw ?? '').trim()
  return value.length > 0 ? value.slice(0, 200) : null
}

/** A calendar date off the address, or null for anything that is not one.
 *  Checked properly rather than by shape alone: "2026-13-45" is the right
 *  length and the wrong date, and Date.UTC would roll it forward into February
 *  rather than complain. */
function calendarDate(raw: string | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [y, m, d] = value.split('-').map(Number) as [number, number, number]
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? value : null
}

/** The lists that can be looked at inside ONE address as well as across every
 *  address somebody can read. Written `sent:<inbox id>` in the query string,
 *  which is what the folders under a colleague's name on the rail point at.
 *
 *  Two of them are scoped by a different thing from the other two and it
 *  matters. Sent and Mentioned narrow to an ADDRESS - what left sales@, what
 *  somebody was tagged in on sales@. A spam folder and a drafts folder belong to
 *  a PERSON, so `spam:<inbox id>`, `drafts:<inbox id>` and `scheduled:<inbox id>`
 *  mean "the bin, the half-written writing, or what is set to go out on its
 *  own, of whoever owns that address" and are only meaningful on an individual
 *  one - as does `bin:<inbox id>`, which is the same fact about a different
 *  folder. The panel resolves the id against the addresses this reader may open
 *  and refuses to find an owner for a shared address, so the folder under a
 *  colleague's name is theirs and the entry under Yours is your own. */
const SCOPED_FOLDERS = ['sent', 'drafts', 'scheduled', 'mentions', 'spam', 'bin'] as const

type ScopedFolder = (typeof SCOPED_FOLDERS)[number]

/**
 * What the `inbox` param says, once the prefixes are off it.
 *
 * Pure and tiny, and out here because "sent" and "sent:abc" mean the same list
 * scoped two different ways, and reading that in three separate ternaries below
 * is how one of them ends up disagreeing with the other two. An empty id after
 * the colon is not a scope - it is a link that lost its value - and falls back
 * to the unscoped folder rather than to an address nobody has.
 */
function readFolder(inbox: string): { folder: ScopedFolder | null; inboxId: string | null } {
  for (const folder of SCOPED_FOLDERS) {
    if (!inbox.startsWith(`${folder}:`)) continue
    const id = inbox.slice(folder.length + 1)
    return { folder, inboxId: id.length > 0 ? id : null }
  }
  return { folder: null, inboxId: null }
}

/**
 * The query string, read defensively. A mistyped ?page= once reached a database
 * query as NaN elsewhere in this codebase and rendered an error page instead of
 * page one, so everything here falls back rather than throws.
 */
export function parseInboxParams(sp: Record<string, string> = {}): InboxParams {
  const rawStatus = sp.status as StatusFilter | undefined
  const search = (sp.q ?? '').trim()
  const inbox = sp.inbox ?? ''
  // Anything with the channel prefix takes the channel slot, whether or not it
  // names a real one - "m:" alone is nobody's inbox id either.
  const isChannel = inbox.startsWith('m:')
  const channel = isChannel ? inbox.slice(2) : ''
  const scoped = readFolder(inbox)
  return {
    inboxId:
      !isChannel && !scoped.folder
        && inbox && inbox !== 'all' && inbox !== 'none' && inbox !== 'drafts'
        && inbox !== 'sent' && inbox !== 'contacts' && inbox !== 'campaigns'
        && inbox !== 'mentions' && inbox !== 'spam' && inbox !== 'bin'
        && inbox !== 'scheduled'
        ? inbox
        : null,
    providerModule: channel.length > 0 ? channel : null,
    unroutedOnly: inbox === 'none',
    draftsOnly: inbox === 'drafts' || scoped.folder === 'drafts',
    scheduledOnly: inbox === 'scheduled' || scoped.folder === 'scheduled',
    sentOnly: inbox === 'sent' || scoped.folder === 'sent',
    contactsOnly: inbox === 'contacts',
    campaignsOnly: inbox === 'campaigns',
    mentionsOnly: inbox === 'mentions' || scoped.folder === 'mentions',
    spamOnly: inbox === 'spam' || scoped.folder === 'spam',
    binOnly: inbox === 'bin' || scoped.folder === 'bin',
    folderInboxId: scoped.inboxId,
    campaignId: sp.campaign ? sp.campaign : null,
    contactsView: sp.view === 'organisations' ? 'organisations' : 'people',
    organisationId: sp.org ? sp.org : null,
    categoryIds: parseCategoryIds(sp.cat),
    importing: sp.import === '1',
    editingContact: sp.edit === '1',
    status: rawStatus && TAB_STATUSES.includes(rawStatus) ? rawStatus : 'open',
    unreadOnly: sp.unread === '1',
    oldestFirst: sp.sort === 'oldest',
    assignee: sp.assignee ? sp.assignee : null,
    search: search.length > 0 ? search.slice(0, 200) : null,
    searchPage: sp.find === '1',
    fromText: text(sp.from),
    toText: text(sp.to),
    withText: text(sp.with),
    subjectText: text(sp.subject),
    withAttachment: sp.att === '1',
    after: calendarDate(sp.after),
    before: calendarDate(sp.before),
    page: Math.max(1, parseInt(sp.page ?? '1', 10) || 1),
    // `thread` is the address as written now - the subject and when it began,
    // see threadUrlKey - and `id` the bare id every older link carries. Either
    // way this is only what the address SAYS: the panel turns it into the
    // conversation's id (resolveThreadRef) before anything asks the database.
    threadId: sp.thread || sp.id || null,
    messageId: sp.message ? sp.message : null,
    composing: parseComposeKind(sp.compose) !== null,
    composeKind: parseComposeKind(sp.compose) ?? 'email',
    draftId: sp.draft ? sp.draft : null,
    personId: sp.person ? sp.person : null,
    contactCardId: sp.contact ? sp.contact : null,
  }
}

/** Rebuild the screen's own address with one or two things changed. Anything
 *  set to null drops out, so "clear the search" and "back to page one" are the
 *  same operation as any other. */
export function inboxHref(
  base: string,
  current: Record<string, string>,
  changes: Record<string, string | null>,
): string {
  const params = new URLSearchParams()
  // The open conversation is written `thread=` - its subject and when it began,
  // see threadUrlKey - and older links say `id=`. Callers still name it `id`
  // in what they change, whichever they have in hand: the readable key from a
  // row, or a bare id where that is all there is. Both are folded into the one
  // `thread` slot here, so a link built from an address that said `id=` never
  // ends up carrying the conversation twice.
  const open = current.thread || current.id || null
  const merged: Record<string, string | null> = { ...current, ...changes }
  merged.thread = 'id' in changes ? changes.id ?? null : open
  merged.id = null
  // A message belongs to the conversation it was named beside. Pointing at a
  // different conversation (or closing this one) without saying which message
  // would otherwise carry the old one along, so it is dropped unless the same
  // call sets it.
  if ('id' in changes && changes.id !== open && !('message' in changes)) merged.message = null
  for (const [k, v] of Object.entries(merged)) {
    if (v === null || v === undefined || v === '') continue
    params.set(k, String(v))
  }
  const query = params.toString()
  return query ? `${base}?${query}` : base
}

/** What the search dialog can ask for. Every field is what somebody typed or
 *  picked, which is why they are all strings: the builder below is the one
 *  place they become an address, and it is the piece worth testing. */
export type SearchRequest = {
  /** Conversations, or the address book. Two different lists, one box. */
  mode: 'conversations' | 'contacts'
  /** The words themselves. */
  q: string
  /** Where to look: an inbox id, `m:<module>`, or 'all' for everything this
   *  person may see - which is what the dialog opens on, because a search that
   *  quietly only covered the inbox somebody happened to be standing in is the
   *  reason they could not find the message. */
  scope: string
  from: string
  to: string
  subject: string
  withAttachment: boolean
  unreadOnly: boolean
  /** One of the four statuses. 'all' by default: something answered and filed
   *  three weeks ago is exactly what people come to a search box for. */
  status: SearchStatus
  after: string
  before: string
}

export const EMPTY_SEARCH: SearchRequest = {
  mode: 'conversations',
  q: '',
  scope: 'all',
  from: '',
  to: '',
  subject: '',
  withAttachment: false,
  unreadOnly: false,
  status: 'all',
  after: '',
  before: '',
}

/**
 * The address a search asks for.
 *
 * Pure, and here rather than in the dialog, because what a search means is a
 * question about the query string and the query string is this file's job.
 * Everything already in the address survives except the things a new search has
 * no business keeping: the page, whatever was open beside the list, and the
 * composer.
 *
 * The address book takes the words and nothing else - "from" and "has an
 * attachment" are questions about post, and a contacts list cannot answer
 * them - so they are dropped rather than carried along invisibly.
 */
export function buildSearchHref(
  base: string,
  current: Record<string, string>,
  request: SearchRequest,
): string {
  const cleared = { page: null, id: null, message: null, person: null, compose: null, draft: null }
  const value = (raw: string) => {
    const trimmed = raw.trim()
    return trimmed.length > 0 ? trimmed.slice(0, 200) : null
  }
  if (request.mode === 'contacts') {
    return inboxHref(base, current, {
      ...cleared,
      find: '1',
      inbox: 'contacts',
      q: value(request.q),
      // The narrower cuts belong to the post, and so do the two views of it.
      from: null, to: null, subject: null, att: null, after: null, before: null,
      status: null, unread: null, assignee: null,
    })
  }
  return inboxHref(base, current, {
    ...cleared,
    // Every search lands on its own screen rather than on a list quietly
    // shorter than it was: the cuts that made it are then in front of the
    // reader to change, instead of behind a dialog that closed itself.
    find: '1',
    // The address book's own params go with it rather than lingering over a
    // list of conversations.
    view: null, org: null, edit: null, import: null, cat: null,
    inbox: request.scope || 'all',
    q: value(request.q),
    from: value(request.from),
    to: value(request.to),
    // The "everything they are in" cut is a press on a message rather than a
    // box in the search, so a search made after it starts clean of it.
    with: null,
    subject: value(request.subject),
    att: request.withAttachment ? '1' : null,
    unread: request.unreadOnly ? '1' : null,
    // Whoever a list happened to be narrowed to does not follow a search onto
    // its own screen: carried along, it would be a filter narrowing the results
    // with nothing anywhere saying so.
    assignee: null,
    // Open is what the ordinary list shows and needs no saying; the other three
    // are a deliberate choice and go in the address.
    status: request.status === 'open' ? null : request.status,
    after: calendarDate(request.after),
    before: calendarDate(request.before),
  })
}

/**
 * The address the way out of a search leads to: the same tab, with the search
 * and every cut it made taken off.
 *
 * Here rather than in the bar because it is the exact opposite of the builder
 * above and the two want reading together - a cut added in one and forgotten in
 * the other is a search somebody cannot get out of.
 */
export function leaveSearchHref(base: string, current: Record<string, string>): string {
  return inboxHref(base, current, {
    find: null, q: null, from: null, to: null, with: null, subject: null, att: null,
    after: null, before: null, unread: null, status: null, page: null,
  })
}

/**
 * The dialog's boxes, filled in from the address it was opened over.
 *
 * So that opening search on a list somebody has already narrowed shows what
 * they narrowed it with, rather than an empty form that would quietly throw it
 * away the moment they pressed Search. Takes the raw query string rather than
 * the parsed params because the dialog is a client component holding strings,
 * and the parsed shape would only have to be turned back into them.
 */
export function searchRequestFrom(current: Record<string, string>): SearchRequest {
  const inbox = current.inbox ?? ''
  const contacts = inbox === 'contacts'
  const status = current.status as SearchStatus | undefined
  // Whether the list underneath is already the answer to a search. It settles
  // where the dialog opens pointed: everywhere, when somebody is simply reading
  // an inbox and has come here BECAUSE they cannot find something - and at
  // whatever they chose last time, when they are refining the search they are
  // already looking at.
  const narrowed = !!(current.q || current.from || current.to || current.subject
    || current.att || current.after || current.before)
  return {
    mode: contacts ? 'contacts' : 'conversations',
    q: current.q ?? '',
    // Drafts, Sent, Contacts and Campaigns are not places to search in - they
    // are other lists entirely - so a search opened over one of them looks
    // everywhere rather than nowhere.
    scope: narrowed ? searchableScope(inbox) : 'all',
    from: current.from ?? '',
    to: current.to ?? '',
    subject: current.subject ?? '',
    withAttachment: current.att === '1',
    unreadOnly: current.unread === '1',
    // Anything already chosen stands; a search opened fresh looks everywhere,
    // because something dealt with a fortnight ago is exactly what people come
    // to a search box for.
    status: status && STATUSES.includes(status) ? status : 'all',
    after: current.after ?? '',
    before: current.before ?? '',
  }
}

/** The tabs a search can be pointed at: one address, one channel, the mail that
 *  landed nowhere, or the lot. The other five are not narrower views of the
 *  post - they are different lists altogether - so a search opened over one of
 *  them looks everywhere rather than at nothing. Mentioned belongs in this list
 *  for the same reason Drafts does: it is a list of jobs colleagues have asked
 *  about, the words never reach it, and a search pointed there would have been
 *  a search pointed at nothing while saying otherwise. */
const NOT_A_SCOPE = ['drafts', 'scheduled', 'sent', 'contacts', 'campaigns', 'mentions']

function searchableScope(inbox: string): string {
  if (!inbox || NOT_A_SCOPE.includes(inbox)) return 'all'
  // One colleague's Sent or Drafts is the same kind of thing narrowed to one
  // address, and searching it means searching that address - not a folder the
  // dialog has no way to express.
  const scoped = readFolder(inbox)
  if (scoped.folder) return scoped.inboxId ?? 'all'
  return inbox
}

/** A calendar date, as somebody would write it. No timezone involved and none
 *  wanted: "2026-09-03" is a date rather than an instant, and putting it
 *  through a formatter with a zone is how a date becomes the day before. */
export function formatCalendarDate(value: string): string {
  const [y, m, d] = value.split('-').map(Number)
  if (!y || !m || !d) return value
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${d} ${months[m - 1] ?? ''} ${y}`.trim()
}

/** Whether the list on screen is the answer to a search rather than a plain
 *  view of an inbox. Asked in three places - the empty state, the chips, the
 *  dialog - so it is written once. */
export function isSearching(params: InboxParams): boolean {
  return !!params.search
    || !!params.fromText
    || !!params.toText
    || !!params.withText
    || !!params.subjectText
    || params.withAttachment
    || !!params.after
    || !!params.before
}

/**
 * Which address a brand new message should go out as.
 *
 * Whichever inbox the list is showing, when that is one this person may send
 * from - "write a new one" from inside accounts@ means writing as accounts@,
 * and having to pick it again from a menu is the sort of thing that gets
 * forgotten and sends the supplier a note from hi@. Everything else - the All
 * view, Not filed, a channel another module owns, or an inbox this person may
 * read but not write from - falls back to the first they can send from, and
 * null when there is none. The menu is still there either way.
 */
export function chooseSendingInbox(
  sendableIds: string[],
  currentInboxId: string | null,
): string | null {
  if (currentInboxId && sendableIds.includes(currentInboxId)) return currentInboxId
  return sendableIds[0] ?? null
}

/**
 * Which tab the hub opens on when the address names none.
 *
 * Somebody with an address of their own lands on it rather than on All, which
 * is the whole point of having one - and it is decided here, before the params
 * are read, so every query, count and link on the screen is built from the same
 * answer. `all` is a real value rather than the absence of one for exactly this
 * reason: without it there would be no way to ask for All at all.
 */
export function effectiveInboxParam(
  raw: string | undefined,
  defaultInboxId: string | null,
): string | undefined {
  if (raw) return raw
  return defaultInboxId ?? undefined
}

/**
 * Where the hub opens when the address names no folder: whatever this person
 * keeps at the top of their own rail.
 *
 * It used to be their own inbox, full stop. Then the top of the rail became
 * theirs to arrange (migration 043), and somebody who dragged All to the top
 * because All is where they work still landed in their own address every
 * morning - one click from where they had said, in so many words, they wanted
 * to be.
 *
 * `own` is what the rail draws first under Yours, in that order (see
 * splitInboxes); the rest are the folders beside it. With no order saved the
 * answer is the first address of their own, which is exactly where the hub
 * used to open - and nobody with no address of their own lands anywhere but
 * All. Drafts and Scheduled only count while there is something in them,
 * because only then are they on the rail at all. Spam and the Bin never do:
 * they live behind More, and nobody means to start the day in either.
 */
export function landingInboxParam(
  own: string[],
  railOrder: string[],
  show: { drafts: boolean; scheduled: boolean },
): string {
  const keys = [
    ...own,
    'all',
    'mentions',
    ...(show.drafts ? ['drafts'] : []),
    ...(show.scheduled ? ['scheduled'] : []),
    'sent',
  ]
  const [first] = sortByStoredOrder(keys.map((key) => ({ key })), railOrder)
  return first?.key ?? 'all'
}

/**
 * The addresses along the top, with one person's own pulled to the front.
 *
 * `rest` stays in the site's own order, which is what the drag saves and what
 * everybody else sees. Pinning is per person and changes nothing for anybody
 * else, so it happens here at the last moment rather than in the query.
 *
 * A default naming an address this person cannot see - taken off the guest list
 * since, or removed altogether - pins nothing rather than showing a tab that
 * would not open.
 */
export function pinDefaultInbox<T extends { id: string }>(
  inboxes: T[],
  defaultInboxId: string | null,
): { pinned: T | null; rest: T[] } {
  const pinned = defaultInboxId
    ? inboxes.find((i) => i.id === defaultInboxId) ?? null
    : null
  if (!pinned) return { pinned: null, rest: inboxes }
  return { pinned, rest: inboxes.filter((i) => i.id !== pinned.id) }
}

/**
 * The rail's three groups of addresses: the ones that are this person's, the
 * ones the business shares, and colleagues' own post this person has been let
 * in to.
 *
 * Built on `pinDefaultInbox` rather than beside it, because there are two
 * different ways an address ends up under Yours and they are not the same fact.
 * An INDIVIDUAL inbox this person OWNS is theirs by its nature. A SHARED inbox
 * pinned as their own is a preference: purchasing@ is still the team's, it is
 * simply the one this person opens the hub on. Both belong at the top, and only
 * the second of them is per person.
 *
 * The third group is what an individual inbox someone ELSE owns became the day
 * one could be opened to a colleague - covering somebody's post while they are
 * away, working their diary. It is emphatically not "Yours", it is not the
 * business's either, and it must not be draggable: where it sits is decided by
 * whose it is. An individual inbox whose owner's account has gone belongs to
 * nobody, so it sits here too rather than being called somebody's.
 *
 * `shared` stays in the site's own order, which is what the drag saves and what
 * everybody else sees.
 */
export function splitInboxes<
  T extends { id: string; kind: 'individual' | 'shared'; ownerUserId?: string | null },
>(
  inboxes: T[],
  defaultInboxId: string | null,
  meUserId: string,
): { yours: T[]; shared: T[]; team: T[] } {
  const individual = inboxes.filter((i) => i.kind === 'individual')
  const mine = individual.filter((i) => i.ownerUserId === meUserId)
  const team = individual.filter((i) => i.ownerUserId !== meUserId)
  const { pinned, rest } = pinDefaultInbox(
    inboxes.filter((i) => i.kind !== 'individual'),
    defaultInboxId,
  )
  return { yours: pinned ? [...mine, pinned] : mine, shared: rest, team }
}

export function pageCount(total: number, perPage: number = PER_PAGE): number {
  if (total <= 0) return 1
  return Math.ceil(total / perPage)
}

/** The most rows a growing list will ever hold at once.
 *
 *  The conversation list does not turn pages. Pressing "Show more" puts the
 *  next twenty-five UNDER the ones already there, because a list of post is
 *  read in runs - "everything since Tuesday" is four rows on this page and
 *  three on the next one, and a page turn that throws away what was picked in
 *  the middle of choosing is the reason people give up and do it one at a time.
 *
 *  It stops somewhere, though. The address in the bar carries how much to show,
 *  so a hand-typed or shared ?page=100000 would otherwise ask the database for
 *  two and a half million conversations and hand the browser the lot. Twenty
 *  presses is far past what anybody does on purpose, and the foot of the list
 *  says what to do instead when it is reached. */
export const MAX_SHOWN = PER_PAGE * 20

/** How many rows a growing list should hold, given what the address asks for.
 *  One page of them to start with, one more page per press, capped. */
export function shownCount(page: number, perPage: number = PER_PAGE): number {
  const asked = Math.max(1, Math.floor(page)) * perPage
  return Math.min(MAX_SHOWN, asked)
}

const CHANNEL_LABELS: Record<string, string> = {
  email: 'Email',
  chat: 'Live chat',
  form: 'Contact form',
  phone: 'Phone',
  sms: 'Text',
  whatsapp: 'WhatsApp',
  discussion: 'Discussion',
}

/** What a channel is called in front of somebody who does not build websites. */
export function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? 'Message'
}

/** The drawings a channel row can wear in the rail. Names rather than the icons
 *  themselves, because this file is read by the browser AND by the server and
 *  has no business importing JSX. */
export type ChannelGlyph = 'phone' | 'mobile' | 'sms' | 'chat' | 'form' | 'mail'

/** Longest first, so "text message" is a text before it is a message and
 *  "video call" is a call rather than nothing. Matched against the channel's own
 *  label and then its key, both lowercased. */
const CHANNEL_GLYPH_WORDS: Array<[string, ChannelGlyph]> = [
  ['whatsapp', 'mobile'],
  ['telegram', 'mobile'],
  ['imessage', 'mobile'],
  ['signal', 'mobile'],
  ['mobile', 'mobile'],
  ['sms', 'sms'],
  ['text', 'sms'],
  ['telephone', 'phone'],
  ['phone', 'phone'],
  ['call', 'phone'],
  ['voice', 'phone'],
  ['dial', 'phone'],
  ['messenger', 'chat'],
  ['chat', 'chat'],
  ['message', 'chat'],
  ['enquir', 'form'],
  ['form', 'form'],
  ['email', 'mail'],
  ['mail', 'mail'],
]

/**
 * Which drawing a channel wears in the rail, or null for one nobody has a
 * picture for.
 *
 * Read off the channel's OWN name rather than from a list of module ids kept
 * here, and that is the whole design. A channel is published by some other
 * module - the phone by one, live chat by another, whatever a site installs
 * next by a third - and a lookup table of their ids in this module would be a
 * table that is wrong the day somebody writes a fourth. A channel that calls
 * itself WhatsApp gets the handset with a screen on it whoever wrote it.
 *
 * Null is a real answer: a channel nothing here recognises keeps the coloured
 * dot it has always worn, which is a mark that tells one row from another
 * without pretending to say what the row IS.
 */
export function channelGlyph(key: string, label: string): ChannelGlyph | null {
  const said = `${label} ${key}`.toLowerCase()
  for (const [word, glyph] of CHANNEL_GLYPH_WORDS) {
    if (said.includes(word)) return glyph
  }
  return null
}

/**
 * Where somebody's own picture is served from, or null when there is nobody to
 * look up.
 *
 * Addressed by WHO rather than by what their email hashes to, deliberately: the
 * hash never appears in the page, so nothing in the markup can be lifted and
 * asked of Gravatar by anybody else. The route does the looking up and answers
 * 404 when nobody has published one, which is what the initials underneath are
 * for. Here rather than in lib/avatars.ts because this file is read by the
 * browser and that one is not - it opens DNS sockets.
 */
export function avatarHref(kind: 'person' | 'user', id: string | null | undefined): string | null {
  return id ? `/api/m/unified-inbox/avatar/${kind}/${encodeURIComponent(id)}` : null
}

/** The name to show for a conversation, falling back through what we actually
 *  know: their name, then their address, then an honest admission. */
export function participantLabel(row: {
  participantName: string | null
  participantAddress: string | null
}): string {
  const name = row.participantName?.trim()
  if (name) return name
  const address = row.participantAddress?.trim()
  if (address) return address
  return 'Unknown sender'
}

/**
 * The two ends of a discussion, in names.
 *
 * Every other conversation has an outsider at one end and one of the site's own
 * addresses at the other, and the list says so by reading the newest message
 * that was not an internal note. A discussion has no outsider and no message
 * that is anything BUT a note, so both ends are colleagues and both are read
 * off the conversation itself (see migrations/040_discussion_parties.sql).
 *
 * Pure, and handed the same staff list the rest of the list is drawn from, so
 * nothing here goes near a database. A name that will not resolve - somebody
 * who has left - is left out rather than shown as an id, which is the answer
 * this list already gives for an assignee who has gone.
 */
export function discussionFrom(
  row: { channel: string; startedByUserId?: string | null },
  staffById: Record<string, string>,
): string | null {
  if (row.channel !== 'discussion') return null
  const id = row.startedByUserId
  return (id ? staffById[id] : null) ?? null
}

/** How many of the people a discussion was put to are named outright before the
 *  rest are counted. Two fits the width a list row has; past that it is a
 *  sentence rather than a heading. */
const NAMED_RECIPIENTS = 2

export function discussionTo(
  row: { channel: string; toUserIds?: string[] },
  staffById: Record<string, string>,
): string | null {
  if (row.channel !== 'discussion') return null
  const names = (row.toUserIds ?? [])
    .map((id) => staffById[id])
    .filter((name): name is string => !!name)
  if (names.length === 0) return null
  if (names.length === 1) return names[0]!
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  const rest = names.length - NAMED_RECIPIENTS
  return `${names.slice(0, NAMED_RECIPIENTS).join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`
}

/** One or two letters for the avatar circle. Deliberately not a colour: the
 *  circle is decoration, and nothing about who sent a message may depend on
 *  being able to tell two colours apart. */
export function initialsFor(label: string): string {
  const cleaned = label.replace(/[^\p{L}\p{N}\s@.]/gu, ' ').trim()
  if (!cleaned) return '?'
  const words = cleaned.split(/[\s@.]+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase()
  return (words[0]![0]! + words[1]![0]!).toUpperCase()
}

/**
 * When something happened, in the shortest form that is still unambiguous.
 * Today gets a clock, this week gets a weekday, anything older gets a date -
 * which is how a person scanning a list actually reads time.
 */
export function formatWhen(value: Date | string | null, now: Date, timezone: string): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const diff = now.getTime() - date.getTime()
  // "Today" and "this year" are questions about a calendar, and a calendar
  // belongs to a zone. `toDateString()`/`getFullYear()` answer in the server's
  // own, which is UTC - so a message sent at half past midnight was filed under
  // yesterday for the whole of British Summer Time.
  const dayOfDate = calendarDateIn(date, timezone)
  const dayOfNow = calendarDateIn(now, timezone)
  if (dayOfDate === dayOfNow) {
    return formatInSiteTimezone(date, timezone, { hour: '2-digit', minute: '2-digit' })
  }
  if (dayOfDate === dayBefore(dayOfNow)) return 'Yesterday'
  if (diff < 7 * 86_400_000 && diff >= 0) {
    return formatInSiteTimezone(date, timezone, { weekday: 'short' })
  }
  if (dayOfDate.slice(0, 4) === dayOfNow.slice(0, 4)) {
    return formatInSiteTimezone(date, timezone, { day: 'numeric', month: 'short' })
  }
  return formatInSiteTimezone(date, timezone, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The calendar day before a YYYY-MM-DD one. Done on the date itself rather
 *  than by taking 24 hours off the clock, which lands on the wrong day either
 *  side of a clock change. */
function dayBefore(day: string): string {
  const at = new Date(`${day}T12:00:00Z`)
  at.setUTCDate(at.getUTCDate() - 1)
  return at.toISOString().slice(0, 10)
}

/** When one message happened, for its own header: "Today, 14:20" and
 *  "Yesterday, 09:05" rather than a bare time or a weekday - "Mon" on a
 *  Tuesday made people count - and otherwise what the list says. */
export function formatStamp(value: Date | string | null, now: Date, timezone: string): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const day = calendarDateIn(date, timezone)
  const today = calendarDateIn(now, timezone)
  const time = () => formatInSiteTimezone(date, timezone, { hour: '2-digit', minute: '2-digit' })
  if (day === today) return `Today, ${time()}`
  if (day === dayBefore(today)) return `Yesterday, ${time()}`
  return formatWhen(date, now, timezone)
}

/** The long form, for the header of one message where there is room to be
 *  exact and somebody may be working out what happened when. */
export function formatFull(value: Date | string | null, timezone: string): string {
  if (!value) return ''
  return formatInSiteTimezone(value, timezone, {
    weekday: 'short', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

/** How long a snooze lasts, offered as the handful of answers people actually
 *  give. Computed from a passed-in `now` so the tests are not at the mercy of
 *  the clock. */
export function snoozeOptions(now: Date, timezone: string): Array<{ id: string; label: string; until: Date }> {
  const later = new Date(now.getTime() + 3 * 3_600_000)
  // "Tomorrow morning" has to mean nine o'clock to the person reading it.
  // `setHours(9, ...)` sets nine on the server's clock, which is UTC, so every
  // snooze came back an hour late from March to October.
  const tomorrow = wallClockDaysAhead(now, 1, '09:00', timezone)
  const nextWeek = wallClockDaysAhead(now, 7, '09:00', timezone)
  return [
    { id: 'later', label: 'In three hours', until: later },
    { id: 'tomorrow', label: 'Tomorrow morning', until: tomorrow },
    { id: 'week', label: 'Next week', until: nextWeek },
  ]
}

// ---------------------------------------------------------------------------
// Quoted history.
//
// Every reply carries the whole conversation underneath it, and showing that
// inline means the fourth message in a thread is four copies of the first. Both
// halves below find where the new writing stops; the caller collapses the rest
// behind something the reader can open.
// ---------------------------------------------------------------------------

/** Lines a mail client puts above the copy of what it is answering. */
const ATTRIBUTION_RE =
  /^(on .+wrote:\s*$|-{2,}\s*original message\s*-{2,}|-{2,}\s*forwarded message\s*-{2,}|from:\s.+)/i

/** Split plain text into what was written now and what is being quoted. */
export function splitQuotedText(text: string): { body: string; quoted: string | null } {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    if (ATTRIBUTION_RE.test(line)) {
      // A quote that starts on line one is the whole message - somebody
      // forwarding something with no covering note - so there is nothing to
      // hide behind a toggle.
      if (i === 0) return { body: text, quoted: null }
      return {
        body: lines.slice(0, i).join('\n').trimEnd(),
        quoted: lines.slice(i).join('\n').trim(),
      }
    }
    // A run of quoted lines with nothing but blank lines after it.
    if (line.startsWith('>') && i > 0) {
      const rest = lines.slice(i)
      if (rest.every((l) => l.trim() === '' || l.trim().startsWith('>'))) {
        return {
          body: lines.slice(0, i).join('\n').trimEnd(),
          quoted: rest.join('\n').trim(),
        }
      }
    }
  }
  return { body: text, quoted: null }
}

/** Containers the common mail clients wrap a quoted reply in. Matched on the
 *  opening tag only, because the closing one is somewhere the far side of
 *  however much markup the sender's client produced. */
const HTML_QUOTE_MARKERS = [
  /<blockquote\b/i,
  /<div\b[^>]*class="[^"]*gmail_quote/i,
  /<div\b[^>]*id="[^"]*(divRplyFwdMsg|appendonsend)/i,
  /<div\b[^>]*class="[^"]*(moz-cite-prefix|yahoo_quoted|OutlookMessageHeader)/i,
]

/**
 * Where the quoted history begins in an HTML body, or -1 when there is none.
 *
 * Index rather than a split, because the caller has to close whatever tags were
 * open at that point and the browser is better at that than a regular
 * expression is: the markup goes into a frame of its own, and an unbalanced
 * tag there costs a scrollbar rather than the admin's layout.
 */
export function quotedHtmlIndex(html: string): number {
  let found = -1
  for (const marker of HTML_QUOTE_MARKERS) {
    const match = marker.exec(html)
    if (match && (found === -1 || match.index < found)) found = match.index
  }
  const outlook = outlookHeaderIndex(html)
  if (outlook > -1 && (found === -1 || outlook < found)) found = outlook
  // Right at the top means the whole message is a quote, which is a forward
  // with no covering note rather than a reply with history under it.
  return found <= 0 ? -1 : found
}

/** The bold "From:" that opens the header block Outlook writes above a quoted
 *  reply. Optionally wrapped in a span, because Word's HTML puts the language
 *  and the font on one. */
const OUTLOOK_FROM_RE = /<(?:b|strong)\b[^>]*>\s*(?:<span\b[^>]*>\s*)?From:/gi

/** The rest of that header, which has to be there before the "From:" above it
 *  counts. Read out of the markup with the tags left in, so the check is on the
 *  words being present and in order rather than on how they are marked up. */
const OUTLOOK_HEADER_TAIL_RE = /<(?:b|strong)\b[^>]*>\s*(?:<span\b[^>]*>\s*)?Subject:/i

/** How far past the "From:" the rest of the header is allowed to be. Generous:
 *  Word writes a great deal of markup around four short lines. */
const OUTLOOK_HEADER_WINDOW = 2000

/** How far back from the "From:" to look for the div that block sits in. The
 *  divider Outlook draws above it belongs to the quote, not to the reply, so
 *  folding from the header itself would leave a stray hairline under the new
 *  writing. */
const OUTLOOK_WRAPPER_WINDOW = 600

/**
 * The start of the divs the header block is wrapped in, given the markup that
 * runs from the end of those divs' opening tags to the header itself.
 *
 * Walked outwards from the header rather than inwards from the window's edge,
 * and stopped the moment a div fails, because the only divs wanted here are the
 * ones that contain the header and NOTHING else. A div that closes again before
 * the header, or that has any of the sender's own words in it before the header
 * starts, is a div that holds part of the reply - Word wraps a signature in one
 * - and folding from there would hide what was actually written this time.
 */
function outlookWrapperStart(before: string): number {
  let start = -1
  for (let at = before.length; at >= 0; at--) {
    const found = before.toLowerCase().lastIndexOf('<div', at)
    if (found === -1) break
    const between = before.slice(found)
    if (/<\/div>/i.test(between)) break
    if (visibleText(between) !== '') break
    start = found
    at = found
  }
  return start
}

/** What is left of a fragment of markup once the tags and the spacing entities
 *  are gone: the words a reader would actually see. */
function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .trim()
}

/**
 * Where an Outlook-written quote starts, or -1.
 *
 * Outlook on Windows marks its quoted history with nothing whatsoever - no
 * blockquote, no class, no id, just a div with a hairline along the top and a
 * bold "From:" inside it - so every reply from it arrived with the whole
 * original still showing. It is found by its words instead, which is why the
 * Subject line has to be there too: a bold "From:" on its own is a thing
 * somebody could reasonably have typed, and hiding half of what they wrote is
 * worse than showing a quote.
 */
function outlookHeaderIndex(html: string): number {
  OUTLOOK_FROM_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = OUTLOOK_FROM_RE.exec(html))) {
    const at = match.index
    const window = html.slice(at, at + OUTLOOK_HEADER_WINDOW)
    if (!OUTLOOK_HEADER_TAIL_RE.test(window)) continue
    const from = Math.max(0, at - OUTLOOK_WRAPPER_WINDOW)
    const wrapper = outlookWrapperStart(html.slice(from, at))
    return wrapper === -1 ? at : from + wrapper
  }
  return -1
}

/**
 * The addresses along the top with one of them moved to a different place.
 *
 * Pure, and out here rather than inside the component, because "dropped on the
 * one below it" and "dropped on the one it already was" are exactly the cases
 * that are tedious to reproduce with a mouse and trivial to write down. Out of
 * range, or a move to where it already is, returns the list untouched, so the
 * caller can hand a drop straight in without checking first.
 */
export function moveInOrder<T>(list: T[], from: number, to: number): T[] {
  if (from === to) return list
  if (from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const next = [...list]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved!)
  return next
}

/**
 * The channels down the rail, in the order the site keeps them.
 *
 * An order that names none of them - a site nobody has rearranged - leaves the
 * list exactly as the modules were found in, which is what every install read
 * before any of this could be said. A channel the order does not name goes
 * after the ones it does, in the order it arrived in: a module installed this
 * morning belongs at the end of the group rather than in the middle of an
 * arrangement somebody chose.
 */
export function sortByChannelOrder<T extends { key: string }>(channels: T[], order: string[]): T[] {
  return sortByStoredOrder(channels, order)
}

/**
 * The same job for any list the rail keeps an order for, said by its keys.
 *
 * Two lists want it and they are not the same kind of thing: the channels,
 * whose order is the site's, and the top of the rail, whose order is one
 * person's own (see migrations/043_user_rail_order.sql). What they share is the
 * rule about absences, which is the part worth having in one place - an entry
 * the order has never heard of sorts after every entry it names, so a folder
 * added by an update arrives at the end of the group rather than in the middle
 * of an arrangement somebody chose.
 */
export function sortByStoredOrder<T extends { key: string }>(items: T[], order: string[]): T[] {
  if (order.length === 0) return items
  const rank = new Map(order.map((key, index) => [key, index]))
  // A stable sort, so two entries the order says nothing about stay in the
  // order they arrived in rather than swapping places between page loads.
  return [...items].sort((a, b) => (
    (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER)
  ))
}

/**
 * The stored order with a rearrangement of SOME of it dropped into place.
 *
 * Nobody drags a whole rail. A channel is governed by the module that owns it,
 * and a colleague's own inbox is only on the screen of the colleagues named on
 * it, so what the rail posts is only ever what the person dragging could see.
 * Replacing the stored order with that would throw away the place of
 * everything they could not - and, on the next visit by somebody who can see
 * those, move them all to the end for no reason anybody could name.
 *
 * So the moved ids are poured back into the slots the stored order already held
 * for them, in their new order, and everything else keeps the slot it had.
 * Anything moved that the stored order has never heard of - a channel installed
 * since it was last written - goes on the end.
 */
export function mergeOrder(stored: string[], moved: string[]): string[] {
  const moving = new Set(moved)
  const queue = [...moved]
  const merged: string[] = []
  const placed = new Set<string>()
  for (const key of stored) {
    if (placed.has(key)) continue
    if (!moving.has(key)) {
      merged.push(key)
      placed.add(key)
      continue
    }
    const next = queue.shift()
    if (next === undefined) continue
    merged.push(next)
    placed.add(next)
  }
  for (const key of queue) {
    if (placed.has(key)) continue
    merged.push(key)
    placed.add(key)
  }
  return merged
}

// ---------------------------------------------------------------------------
// A conversation's address.
//
// Written as its subject and the moment it began, to the millisecond -
// `quote-request-sch-wave-screens-in-sky-to-ng17-3fw-2026-12-14-124150-540` -
// rather than a string of hex nobody can read. The subject is for the person
// reading the address bar; the time is what actually finds it. Campaign mail
// starts dozens of conversations with one subject in the same second, so the
// second is not enough, and the millisecond has been on every conversation the
// live site holds (checked 2026-12-14: none of them share one). The subject can
// be renamed and the address still opens, because it is the time that is
// looked up; see resolveThreadRef.
//
// The time is the site's own wall clock, so it reads as the time on the screen.
// ---------------------------------------------------------------------------

/** Longest the subject part of the address is allowed to be. Enough to
 *  recognise; an address is not where the whole subject belongs. */
const URL_SUBJECT_MAX = 60

/** A subject as lower-case words joined by hyphens, accents off, nothing
 *  else. "Re: Sch! Wave" becomes "re-sch-wave". */
export function subjectSlug(subject: string | null | undefined): string {
  const words = (subject ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!words) return 'conversation'
  if (words.length <= URL_SUBJECT_MAX) return words
  // Cut at a word, not through one.
  const cut = words.slice(0, URL_SUBJECT_MAX)
  const lastBreak = cut.lastIndexOf('-')
  return (lastBreak > 20 ? cut.slice(0, lastBreak) : cut).replace(/-+$/, '')
}

/** The wall-clock parts of an instant in a timezone, two digits each. */
function wallClockParts(at: Date, timezone: string): Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string> {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: normaliseTimezone(timezone),
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour'), minute: get('minute'), second: get('second'),
  }
}

/** The time half of a conversation's address: `2026-12-14-124150-540`. */
export function threadUrlStamp(createdAt: Date | string, timezone: string): string | null {
  const at = createdAt instanceof Date ? createdAt : new Date(createdAt)
  if (Number.isNaN(at.getTime())) return null
  const p = wallClockParts(at, timezone)
  // Milliseconds are the same in every timezone - no zone is offset by less
  // than a minute - so they come straight off the instant.
  const ms = String(at.getUTCMilliseconds()).padStart(3, '0')
  return `${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}${p.second}-${ms}`
}

/**
 * The whole of a conversation's address: subject, then when it began. Falls
 * back to the bare id for a conversation with no start time on it, which
 * still opens - an address that does not open is worse than an ugly one.
 */
export function threadUrlKey(
  thread: { id: string; subject: string | null; createdAt: Date | string | null },
  timezone: string,
): string {
  const stamp = thread.createdAt ? threadUrlStamp(thread.createdAt, timezone) : null
  return stamp ? `${subjectSlug(thread.subject)}-${stamp}` : thread.id
}

/** What an address written by threadUrlKey says, or null for anything else -
 *  a bare id from an older link, say. */
export function parseThreadUrlKey(ref: string): {
  slug: string
  /** YYYY-MM-DD, on the site's wall clock. */
  date: string
  hour: number
  minute: number
  second: number
  ms: number
} | null {
  const match = /^(?:(.*)-)?(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})$/.exec(ref.trim())
  if (!match) return null
  const [, slug = '', y, mo, d, h, mi, se, ms] = match
  const hour = Number(h), minute = Number(mi), second = Number(se)
  if (hour > 23 || minute > 59 || second > 59 || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) {
    return null
  }
  return { slug, date: `${y}-${mo}-${d}`, hour, minute, second, ms: Number(ms) }
}

// ---------------------------------------------------------------------------
// Starred folders: a colleague's folder kept showing on the rail without
// opening their row, and - for Drafts and Scheduled - its messages listed at the
// head of All. See migrations/083_starred_folders.sql.
// ---------------------------------------------------------------------------

/** The folders under a colleague's name that can be starred - every one the
 *  rail hangs under somebody's row. */
export const STARRABLE_FOLDERS = ['drafts', 'scheduled', 'sent', 'mentions', 'spam', 'bin'] as const
export type StarrableFolder = typeof STARRABLE_FOLDERS[number]

/** How many one person may star. A handful of places, not a second rail. */
export const MAX_STARRED_FOLDERS = 40

/** What a starred key names - `drafts:<inbox id>` - or null for anything that
 *  is not one. Pure, and the one place the shape is read. */
export function parseStarredFolder(key: string): { folder: StarrableFolder; inboxId: string } | null {
  const at = key.indexOf(':')
  if (at <= 0) return null
  const folder = key.slice(0, at)
  const inboxId = key.slice(at + 1)
  if (!(STARRABLE_FOLDERS as readonly string[]).includes(folder)) return null
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(inboxId)) return null
  return { folder: folder as StarrableFolder, inboxId }
}

/** The addresses whose Drafts and whose Scheduled folder are starred, which is
 *  what decides whose half-written messages are listed at the head of All. */
export function starredDraftInboxes(keys: readonly string[]): { drafts: string[]; scheduled: string[] } {
  const drafts: string[] = []
  const scheduled: string[] = []
  for (const key of keys) {
    const parsed = parseStarredFolder(key)
    if (parsed?.folder === 'drafts' && !drafts.includes(parsed.inboxId)) drafts.push(parsed.inboxId)
    if (parsed?.folder === 'scheduled' && !scheduled.includes(parsed.inboxId)) scheduled.push(parsed.inboxId)
  }
  return { drafts, scheduled }
}
