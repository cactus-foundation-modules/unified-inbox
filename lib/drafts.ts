import { forwardSubject, replySubject } from './subjects'
import { inboxHref } from './list'
import type {
  Draft, DraftAttachment, DraftBodyFormat, DraftMode, DraftProduct, DraftSendState, InboxKind,
} from './types'

// ---------------------------------------------------------------------------
// Drafts: the pure half.
//
// Everything here is what a draft LOOKS like - what its row in the list says,
// where clicking it goes, and whether there is anything in it worth keeping.
// Nothing in this file opens a connection or writes a row, which is what makes
// the two decisions that actually cost something testable:
//
//   Whether a draft is empty. Saving an untouched composer would leave a row
//   that says nothing behind every conversation somebody merely looked at, and
//   a Drafts list full of blanks is worse than no Drafts list.
//
//   Where a saved draft is picked back up. A reply lives under its conversation
//   and a new message lives on the compose screen, and sending somebody to the
//   wrong one of those loses the writing in front of them.
// ---------------------------------------------------------------------------

/** Addresses as somebody types them: commas, semicolons, and whatever spacing
 *  they felt like. Shared by both composers so "a, b" means the same thing on
 *  the new-message screen as it does under a conversation. */
export function splitAddresses(value: string): string[] {
  return value.split(/[,;]/).map((address) => address.trim()).filter(Boolean)
}

/** What can be saved. An untouched composer is not a draft - it is a screen
 *  somebody opened and walked away from, and the difference matters because
 *  one of them belongs in the list and the other does not. */
export function isWorthSaving(draft: {
  to?: string[]
  cc?: string[]
  bcc?: string[]
  subject?: string | null
  body?: string
  attachments?: unknown[]
  products?: unknown[]
}): boolean {
  if ((draft.body ?? '').trim()) return true
  if ((draft.subject ?? '').trim()) return true
  if ((draft.to ?? []).length > 0) return true
  if ((draft.cc ?? []).length > 0) return true
  if ((draft.bcc ?? []).length > 0) return true
  if ((draft.attachments ?? []).length > 0) return true
  // A message that is nothing but two chairs off the catalogue is still
  // somebody's work: they went and found them.
  return (draft.products ?? []).length > 0
}

/** Who a draft is addressed to, in the one line the list has room for. A
 *  reply carries its recipients on the conversation rather than on the draft,
 *  so it says so rather than pretending to know. */
export function draftRecipientLabel(draft: {
  to: string[]
  threadId: string | null
  mode?: DraftMode
  answersTo?: string | null
}): string {
  if (draft.to.length === 1) return draft.to[0]!
  if (draft.to.length > 1) return `${draft.to[0]!} and ${draft.to.length - 1} other${draft.to.length > 2 ? 's' : ''}`
  // A forward takes nobody off the conversation (prepareSend fills the To line
  // in for a reply or reply-all only), so one with nobody typed in has no
  // recipient at all - not "a reply".
  if (draft.mode === 'forward') return 'No recipient yet'
  if (!draft.threadId) return 'No recipient yet'
  // A reply with nobody typed in goes to whoever the message answered came
  // from, which the query works out; say so when it is known.
  return draft.answersTo ? `Reply to ${draft.answersTo}` : 'A reply'
}

/** The "To ..." line on somebody else's unfinished draft. The same question as
 *  draftRecipientLabel from the other side of the screen: a reply with nobody
 *  typed in is not going to "nobody", it is going to whoever it answers. */
export function draftToLine(draft: {
  to: string[]
  mode?: string
  answersTo?: string | null
}): string {
  if (draft.to.length > 0) return `To ${draft.to.join(', ')}`
  if (draft.answersTo && (draft.mode === 'reply' || draft.mode === 'reply-all')) {
    return `To ${draft.answersTo}`
  }
  return 'To nobody yet'
}

/** The subject the email will go out under, or null when there is nothing
 *  honest to say: a new message with none typed, or a reply whose message has
 *  no subject we have read. For a sentence that quotes it ("X was set to go
 *  out"), where "(no subject)" in quotation marks would read as though that
 *  were its name. */
export function draftDerivedSubject(draft: {
  subject: string | null
  mode?: DraftMode
  threadId?: string | null
  answersSubject?: string | null
}): string | null {
  const subject = (draft.subject ?? '').trim()
  if (subject) return subject
  if (!draft.threadId || !draft.mode || draft.mode === 'new') return null
  if (!(draft.answersSubject ?? '').trim()) return null
  return draft.mode === 'forward'
    ? forwardSubject(draft.answersSubject)
    : replySubject(draft.answersSubject)
}

/** What the email will be called. Its own subject if somebody typed one;
 *  otherwise, on a reply or forward, the one the send will work out from the
 *  message it answers (prepareSend in lib/send.ts) - a reply is saved with no
 *  subject of its own, and a list of queued replies all reading "(no subject)"
 *  says the opposite of what goes out. */
export function draftSubjectLabel(draft: {
  subject: string | null
  mode?: DraftMode
  threadId?: string | null
  answersSubject?: string | null
}): string {
  const subject = (draft.subject ?? '').trim()
  if (subject) return subject
  if (draft.threadId && draft.mode && draft.mode !== 'new') {
    return draft.mode === 'forward'
      ? forwardSubject(draft.answersSubject)
      : replySubject(draft.answersSubject)
  }
  return '(no subject)'
}

/**
 * What a draft says, as words rather than as whatever it is stored in.
 *
 * A body written in the new box is markup, and the two places that show one
 * without sending it - the row in the Drafts list and the read-only view of a
 * colleague's - both want the words. Deliberately a flattener rather than a
 * sanitiser: nothing here goes into the page as markup, it goes in as TEXT, so
 * the tags are stripped for legibility and never trusted. The one place markup
 * is actually rendered is the writing box itself, and what it is handed was
 * cleaned on the way into the database.
 *
 * A body stored as text is handed back untouched, because "a < b" is a thing
 * somebody typed and not a tag.
 */
export function draftBodyText(draft: { body: string; bodyFormat?: DraftBodyFormat }): string {
  if (draft.bodyFormat !== 'html') return draft.body
  return draft.body
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Last, or an escaped "&lt;" turns back into a tag on the way through.
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Whether there is anything actually written in a box that holds markup. An
 *  empty one is not always an empty string - a browser will leave a stray break
 *  or a non-breaking space behind - and "you have written nothing" is the wrong
 *  thing to say to somebody who has, or the wrong thing to refuse to say to
 *  somebody who has not. */
export function htmlHasWriting(html: string): boolean {
  // A photo with no words round it is still a message: "here it is" can be the
  // whole of one. Only a picture that points somewhere counts - a stray <img>
  // with nothing in it is the same nothing as a stray line break.
  return draftBodyText({ body: html, bodyFormat: 'html' }).length > 0
    || /<img\b[^>]*\ssrc\s*=\s*["']\s*[^"'\s]/i.test(html)
}

/** The two sentences a composer says when a box has simply been left empty.
 *  Named rather than typed out twice, because a composer has to be able to
 *  recognise its OWN warning afterwards: the moment the box has something in
 *  it the sentence has stopped being true, and a warning left standing over a
 *  box that no longer deserves it is one people learn to read straight past. */
export const NOTHING_TO_SEND = 'There is nothing to send yet.'
export const NEEDS_A_SUBJECT = 'Give the message a subject.'
export const NEEDS_A_RECIPIENT = 'Say who this is going to.'
export const NEEDS_SOMEBODY_TO_FORWARD_TO = 'Say who to forward it to.'

/** The first line or so of what was written, for the list. Nothing is
 *  sanitised here because nothing is rendered as markup - what it is handed is
 *  words by the time it gets here, and it goes into the page as text. */
export function draftPreview(body: string, limit = 140): string {
  const flat = body.replace(/\s+/g, ' ').trim()
  if (flat.length <= limit) return flat
  return `${flat.slice(0, limit - 1).trimEnd()}…`
}

/**
 * Where a draft is picked back up.
 *
 * A reply goes to its conversation, because that is where the reply box is and
 * where the customer's own words are sitting above it. A new message goes to
 * the compose screen carrying its id. Either way Drafts stays the open tab, so
 * finishing one and going back for the next is one click rather than a hunt.
 */
export function draftHref(
  base: string,
  params: Record<string, string>,
  draft: { id: string; threadId: string | null },
): string {
  if (draft.threadId) {
    return inboxHref(base, params, {
      id: draft.threadId,
      compose: null,
      draft: null,
      person: null,
      page: null,
    })
  }
  return inboxHref(base, params, {
    compose: '1',
    draft: draft.id,
    id: null,
    person: null,
    page: null,
  })
}

/** The shape both composers hand to the browser. Dates are no use to a client
 *  component and a Date in props arrives as an empty object anyway, so they do
 *  not make the trip. */
export type DraftForComposer = {
  id: string
  inboxId: string | null
  /** Which message on the conversation this answers, so a draft reopened
   *  tomorrow still quotes the message it was written against rather than
   *  whatever has arrived since. Null means the newest one. */
  inReplyToMessageId: string | null
  mode: Draft['mode']
  to: string[]
  cc: string[]
  bcc: string[]
  subject: string | null
  body: string
  /** What `body` is written in, so the box knows whether to drop it straight
   *  back in or turn its line breaks into markup first. */
  bodyFormat: DraftBodyFormat
  attachments: DraftAttachment[]
  /** The catalogue items on it, as references. The composer holds what each one
   *  is called and what it costs separately, fetched fresh - the draft only
   *  remembers WHICH. */
  products: DraftProduct[]
  /** When it goes out on its own, as an ISO stamp. A Date in props arrives at a
   *  client component as an empty object, so it makes the trip as a string. */
  sendAt: string | null
  sendState: DraftSendState
  sendError: string | null
  /** How long after it goes out the conversation should come back if nobody has
   *  answered, or null for a message nobody wants chasing. */
  followUpMinutes: number | null
  /** When the conversation should stay asleep until once this one has gone, as
   *  an ISO stamp - a Date in props arrives at a client component as an empty
   *  object, so it makes the trip as a string like the departure time above. */
  snoozeUntil: string | null
  /** Whether mail from the recipient stood it down before it could leave. The
   *  conversation it was held by is not sent to the browser: the composer only
   *  has to say that the timer came off and why. */
  held: boolean
}

export function forComposer(draft: Draft): DraftForComposer {
  return {
    id: draft.id,
    inboxId: draft.inboxId,
    inReplyToMessageId: draft.inReplyToMessageId,
    mode: draft.mode,
    to: draft.to,
    cc: draft.cc,
    bcc: draft.bcc,
    subject: draft.subject,
    body: draft.body,
    bodyFormat: draft.bodyFormat,
    attachments: draft.attachments,
    products: draft.products,
    sendAt: draft.sendAt ? draft.sendAt.toISOString() : null,
    sendState: draft.sendState,
    sendError: draft.sendError,
    followUpMinutes: draft.followUpMinutes,
    snoozeUntil: draft.snoozeUntil ? draft.snoozeUntil.toISOString() : null,
    held: draft.heldByThreadId !== null,
  }
}

// ---------------------------------------------------------------------------
// Who may see a draft, and who may change one.
//
// One question, one answer: a draft belongs to whoever wrote it. Reading it,
// opening it, changing it and discarding it are all "is this yours", and
// sharing the address it is filed on grants none of them.
//
// A shared inbox shares what has been sent and what has arrived. Half-written
// text is neither. Somebody typing a price they have not checked yet, or an
// apology they have not decided to make, gets the privacy those words get in
// every other mail program - which is what migrations/013_drafts.sql set out to
// build, and what this is back to after a spell of letting colleagues read and
// finish each other's.
//
// SENDING is the one exception, and it is a narrow one: a draft in somebody's
// Drafts folder may be sent out, exactly as it stands, by a colleague who has
// been let into that person's address and may send from the address the draft
// leaves from. Nothing is read that they could not already read - an individual
// inbox's Drafts folder is theirs to open or it is not - and nothing is
// changed, which is the point.
// It is the way out of the one case the privacy rule costs: an unsent quote
// sitting finished on the address of somebody who is on leave. See
// canSendDraftForOwner.
//
// The SQL twin is `draftScope` in lib/db.ts, which is the one that actually
// keeps anybody out - if you change one, change the other, and the tests below
// are what will tell you that you did not.
// ---------------------------------------------------------------------------

/** Whether this person may READ this draft. */
export function canReadDraft(
  draft: { authorUserId: string },
  userId: string,
): boolean {
  return draft.authorUserId === userId
}

/** Whether this person may change or discard this draft. The same question as
 *  reading it: a draft nobody else may see is a draft nobody else may finish.
 *  Kept as its own name because the two are separate ideas that happen to have
 *  one answer, and the screens read better saying which they mean.
 *
 *  Sending is no longer part of this - see canSendDraftForOwner below, which is
 *  a narrower right with a different answer. */
export function canEditDraft(
  draft: { authorUserId: string },
  userId: string,
): boolean {
  return draft.authorUserId === userId
}

/**
 * Whether this person may send somebody else's draft out for them, untouched.
 *
 * The one thing a coverer may DO with a colleague's half-written message, and it
 * is deliberately not "finish it". Sending it as it stands is a decision about
 * a message that already exists, taken by somebody who can read every word of
 * it before they take it; editing it would be putting words in somebody's mouth.
 * So the button sends, and there is still no writing box - which is the whole
 * difference between this and canEditDraft.
 *
 * The rule, in full:
 *
 *   The folder is somebody's OWN address - an individual inbox with an owner -
 *   and the reader was let into it, which the caller has settled by finding
 *   the folder at all. That is the door: it is how they are reading the
 *   owner's drafts in the first place.
 *
 *   The draft is the owner's. Somebody else's writing is not in this folder,
 *   whatever address it is filed on.
 *
 *   It has an address to leave from, and the reader may send FROM that address
 *   - `mayReplyFromDraftAddress`, the answer canReplyToInbox gives for the
 *   draft's own address. Usually that is the owner's own, but not always: a
 *   request for a quote Sam began from purchasing@ leaves as purchasing@, and
 *   somebody who may send as purchasing@ may send it. What they may NOT do is
 *   send anything from an address they could not have written from themselves
 *   (D16) - being let in to read Sam's post does not make anybody purchasing@.
 *
 * `mayReplyFromDraftAddress` is handed in rather than worked out, so this stays
 * a pure statement of the rule with the database question answered by the
 * caller.
 */
export function canSendDraftForOwner(
  draft: { authorUserId: string; inboxId: string | null },
  folder: { id: string; kind: InboxKind; ownerUserId: string | null },
  mayReplyFromDraftAddress: boolean,
): boolean {
  if (!mayReplyFromDraftAddress) return false
  if (folder.kind !== 'individual' || !folder.ownerUserId) return false
  if (!draft.inboxId) return false
  return draft.authorUserId === folder.ownerUserId
}

/**
 * Who a new note on a draft should reach, in the bell.
 *
 * Pure. A colleague's note reaches the draft's author, who is the person it is
 * for. The author's own note is an answer, and reaches everybody else who has
 * written on that draft. Never the writer themselves, and never anybody twice.
 */
export function draftNoteRecipients(input: {
  draftAuthorId: string
  writerId: string
  earlierWriterIds: Array<string | null>
}): string[] {
  const out: string[] = []
  const add = (id: string | null) => {
    if (id && id !== input.writerId && !out.includes(id)) out.push(id)
  }
  if (input.writerId !== input.draftAuthorId) {
    add(input.draftAuthorId)
  } else {
    for (const id of input.earlierWriterIds) add(id)
  }
  return out
}
