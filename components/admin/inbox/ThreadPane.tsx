import Link from 'next/link'
import type { ReactNode } from 'react'
import type { AttachmentRow, ThreadDetail, ThreadEventRow, ThreadMessageRow } from '@/modules/unified-inbox/lib/db'
import type { DraftForComposer } from '@/modules/unified-inbox/lib/drafts'
import type { ProductChoice } from '@/modules/unified-inbox/lib/products/types'
import type { ReplyStyle } from '@/modules/unified-inbox/lib/channel-reply'
import { channelLabel, formatFull, formatStamp, formatWhen, inboxHref, splitQuotedText, threadUrlKey } from '@/modules/unified-inbox/lib/list'
import { draftHref, draftToLine } from '@/modules/unified-inbox/lib/drafts'
import {
  attributionLine, forwardHeaderRows, forwardSubject as forwardSubjectOf, replySubject as replySubjectOf,
} from '@/modules/unified-inbox/lib/compose'
import { normaliseSubject } from '@/modules/unified-inbox/lib/threading'
import { messageCredit, repliedMessageIds } from '@/modules/unified-inbox/lib/message-credit'
import { isSideText } from '@/modules/unified-inbox/lib/text-rules'
import { threadContacts } from '@/modules/unified-inbox/lib/thread-contact'
import type { QuotedPreview } from '@/modules/unified-inbox/lib/quoted-preview'
import { describeSendAt } from '@/modules/unified-inbox/lib/scheduled'
import { describeEvents, weaveTimeline, type TimelineEvent, type TimelineLine } from '@/modules/unified-inbox/lib/timeline'
import { AtIcon, BackIcon, ClockIcon, CloseIcon, NoteIcon, PaperclipIcon, PhoneIcon, TickIcon } from './icons'
import { MessageBody } from './MessageBody'
import { MessageText } from './MessageText'
import { RetryButton } from './RetryButton'
import { ThreadActions } from './ThreadActions'
import { ThreadSubject } from './ThreadSubject'
import { ThreadContactPicker } from './ThreadContactPicker'
import { DeleteMessageButton } from './MessageActions'
import { ProviderAudio, type ProviderAudioFile } from './ProviderAudio'
import { BlockParticipant } from './BlockParticipant'
import { ComposerOpenProvider, ComposerSlot } from './ComposerOpen'
import { MessageMenu } from './MessageMenu'
import { MessageSteps } from './MessageSteps'
import { NoteBar } from './NoteBar'
import { ThreadContext, hasThreadContext, type ThreadContextView } from './ThreadContext'
import { UnmergeButton, type ThreadMergeView } from './Unmerge'
import { AddressLine } from './AddressLine'
import { ScrollToMessage } from './ScrollToMessage'
import { SendDraftForColleague } from './SendDraftForColleague'
import { MentionActions } from './MentionActions'
import { DeliveryHistory } from './DeliveryHistory'
import { RelatedThreadBar } from './RelatedThreadBar'
import { ThreadAddress } from './ThreadAddress'

// One conversation, oldest message first - the order the story happened in.
//
// Which way a message went is said three ways over, because saying it in colour
// alone fails anybody who cannot tell the two colours apart: the words in the
// header, the style of the left edge, and the tint. There used to be an arrow
// beside the words as well; it was a fourth telling of something the words
// already said outright, and it read as a download button. An internal note is
// a fourth thing again and says so in as many words, since a note that reads
// as a reply is how something private ends up sounding like it was sent to the
// customer.

export type ThreadMessageView = ThreadMessageRow & {
  attachments: AttachmentRow[]
  /** Whether this came from us rather than from a stranger - anything we sent,
   *  and anything sent by a colleague or from one of our own domains. Its only
   *  job is the pictures: ours are shown without asking. */
  ownSender: boolean
}

type Props = {
  base: string
  params: Record<string, string>
  thread: ThreadDetail
  inboxName: string | null
  /** Who the conversation is with, by name or address - what the line under
   *  the subject leads with. Null on a discussion, which says its channel. */
  contactLabel: string | null
  /** Where each outsider's address on these messages goes when pressed - every
   *  conversation they are in - keyed by the address in lower case. Our own
   *  addresses and colleagues' are never in it, so they stay plain text. */
  outsiderLinks: Record<string, string>
  /** Every conversation with whoever this is with, where they are an outsider
   *  with an address to look for. */
  contactHref: string | null
  /** Their contact record, opened in a dialog over this conversation - where
   *  the name under the subject goes when pressed. Null with no contact. */
  contactCardHref: string | null
  messages: ThreadMessageView[]
  events: ThreadEventRow[]
  /** Who this conversation can be HANDED to. Narrowed on somebody's own inbox,
   *  where the only person who can open it is the one it already belongs to. */
  staff: Array<{ id: string; name: string }>
  /** Who can be ASKED to look at it, which is a different list and a longer
   *  one. Being tagged lets somebody into this one conversation, so asking a
   *  colleague outside the address is the whole point rather than a mistake -
   *  and on a private inbox the narrowed list above would be this reader
   *  alone, which is nobody. */
  taggable: Array<{ id: string; name: string }>
  staffById: Record<string, string>
  canReply: boolean
  cannotReplyReason: string | null
  /** How this conversation is answered: whether somebody types who it goes to,
   *  and what a reply on it can carry. Worked out on the server from the
   *  channel that owns it - see lib/channel-reply.ts. */
  style: ReplyStyle
  /** Messages on a channel conversation that came in by mail (an email merged
   *  into a chat). Answered by email whatever `style` says - see
   *  answersByEmail. Empty on nearly every conversation. */
  emailMessageIds?: string[]
  /** The message a plain reply answers. */
  newestIncomingId?: string | null
  /** The channel's name when its conversation can also be answered by email
   *  (the visitor left an address). Null otherwise. */
  alsoByEmail?: string | null
  /** The chat has been ended, so it takes no more messages: the entries that
   *  answer on the chat itself are not offered. */
  chatEnded?: boolean
  /** Who the reply goes to, in words, where the conversation decides that
   *  itself rather than asking. Null on email. */
  destinationLine: string | null
  replyTo: string[]
  replyAllTo: string[]
  /** Per message, who answering THAT message goes to (see QuotedPreview).
   *  replyTo / replyAllTo above are the conversation's, for a reply with no
   *  message named. */
  replyByMessage?: Record<string, { to: string[]; all: string[] }>
  /** What the subject line would say if nobody opened it in the reply box,
   *  worked out on the server the same way the send route works it out. */
  replySubject: string
  forwardSubject: string
  /** What this reader left half-written under this conversation, if anything.
   *  Nobody else's, ever - a shared inbox is not a shared notepad. */
  draft: DraftForComposer | null
  /** Whether this person may put anything out of the catalogue on a message. */
  canAddProducts: boolean
  /** What the draft was carrying out of it, already looked up on the server. */
  draftProducts: ProductChoice[]
  /** Whether anything installed on this site can draft a reply, so the writing
   *  box knows whether to offer the button. Resolved once for the whole screen
   *  rather than per conversation - see core's
   *  lib/conversations/reply-suggestions.ts. */
  canSuggestReplies: boolean
  /** Newest message at the top, with the writing box above the messages to
   *  match. A site setting, not a per-reader one. */
  newestFirst: boolean
  /** Whether this reader may get rid of a message this channel owns. The
   *  channel has to offer it AND the reader has to be allowed on that channel,
   *  and both halves are settled on the server. */
  canDeleteMessages: boolean
  /** Whether this reader may rearrange the conversation itself: throw one
   *  message away for everybody who can see the address, or move one out onto
   *  a conversation of its own. `unifiedinbox.manage`, the same grant merging
   *  and emptying a bin take, because all three change what everybody sees
   *  rather than what one person's screen shows. */
  canManage: boolean
  /** Whether the other party on this conversation can be refused from here.
   *  Null when the channel cannot refuse anybody, which is most of them. */
  blockState: { blocked: boolean; channelLabel: string } | null
  /** Junk, as THIS reader sees it: whether they have put this conversation in
   *  their own spam folder, who wrote it, whether that sender is already
   *  refused site-wide, and whether this reader may do the refusing.
   *
   *  Not the same thing as `blockState` above and deliberately not folded into
   *  it. That one asks a CHANNEL to refuse the party on one conversation - the
   *  phone dropping a caller before it rings - and only a channel that can
   *  refuse anybody has it at all. This one is about email addresses, is the
   *  site's own list rather than anybody else's, and covers every inbox on the
   *  site rather than one conversation on one channel. */
  spamState: {
    spam: boolean
    /** The colleague whose bin it would go into, when that is not the reader -
     *  a conversation in somebody else's own address. Null on your own post and
     *  on every shared address. */
    ownerName: string | null
    senderAddress: string | null
    senderBlocked: boolean
    canBlock: boolean
  }
  /** The bin, as THIS reader sees it: whether the conversation has been deleted
   *  into the relevant bin, and whose that is. Its own prop rather than a third
   *  field on `spamState`, because the two are different decisions with
   *  different consequences - junk is refused and kept for ever, while a bin
   *  can be emptied - and folding them together is how a screen ends up
   *  offering one word for both. */
  binState: {
    binned: boolean
    /** The colleague whose bin it would go into, when that is not the reader.
     *  Null on your own post and on every shared address. */
    ownerName: string | null
  }
  now: Date
  /** The site's timezone. Every clock time on this pane is stamped in it: the
   *  server renders these, and its own clock is UTC. */
  timezone: string
  /** Messages that were set to go out to this person and were stood down when
   *  this conversation arrived. Almost always empty; when it is not, it is the
   *  most important thing on the screen. */
  heldDrafts: HeldDraftView[]
  /** Whoever is reading. A discussion's done and bin are each colleague's own,
   *  and so are the lines in the conversation that record them. */
  viewerUserId: string
  /** What colleagues have started writing under this conversation and not sent.
   *  Read-only, every one of them: see OthersDrafts. */
  othersDrafts: OtherDraftView[]
  /** One of those, opened from its author's Drafts or Scheduled folder: shown
   *  open, scrolled to, and - where this reader may send from the author's own
   *  address and it is not already set to go - with the button that sends it
   *  for them. Null on an ordinary visit. */
  focusDraft?: {
    id: string
    sendAs: { inboxId: string; ownerName: string; fromName: string | null } | null
  } | null
  /** Who this is with and what it is about, drawn under the actions. What the
   *  rest of the site knows ABOUT that person - their orders, their quotes -
   *  is a different question and stays in the panel beside the conversation. */
  context: ThreadContextView
  /** THIS READER's own ask on this conversation, when a colleague has tagged
   *  them in a note on it. Never anybody else's: what a colleague was asked and
   *  whether they have got to it yet is between them and whoever asked. Null on
   *  the ordinary conversation nobody has been pulled into. */
  asked: AskedView | null
  /** Conversations merged into this one that could still be separated out
   *  again. Empty on everything that has never been merged, which is nearly
   *  everything - and empty as well for anybody who would not be allowed to
   *  take one apart, since the server only asks when they would. Read by the
   *  log at the foot of the conversation, which is where the merge is recorded
   *  and now where it can be undone. */
  merges: ThreadMergeView[]
  /** The site's other addresses this conversation also belongs to, by name.
   *  Only a merge across two addresses puts anything here - it is what makes
   *  the conversation visible in both of their tabs, so the header says so
   *  rather than leaving somebody to wonder why it is in theirs. */
  otherInboxNames: string[]
  /** The message this conversation should open on, when it should open on one
   *  rather than at the top. Only ever set when the site reads oldest first, in
   *  which case the top of the pane is the oldest message and the one worth
   *  reading is at the far end of it. Worked out on the server, because it turns
   *  on whether the conversation was unread when it was opened - which stops
   *  being true the moment it is. */
  scrollToMessageId: string | null
  /** The mobile on the contact card of whoever this is with, when the site can
   *  send texts and this reader may answer - which puts "Send text message" on
   *  every message's dots. Null otherwise, and always on anything that is not
   *  an email conversation. See lib/text-links.ts. */
  textTo: string | null
}

/** One ask, in the little the banner needs. Dates are already words by the time
 *  they get here - the banner is rendered on the server and the controls under
 *  it are not, and a Date handed to a client component arrives as an empty
 *  object. */
export type AskedView = {
  id: string
  status: string
  note: string | null
  /** Who wanted them, by name. Null when that colleague has since left. */
  askedBy: string | null
  /** When it comes back, said the way the rest of this pane says a date. */
  backWhen: string | null
}

/** One stood-down message, said in the little the warning needs: who it was
 *  for, what it was about, when it was going to go, and where to open it. */
/** A colleague's unfinished reply, as the conversation shows it. Strings all the
 *  way down: a Date in props arrives at a client component as an empty object. */
export type OtherDraftView = {
  id: string
  authorName: string
  mode: string
  to: string[]
  /** Who a reply with nobody typed in will reach, when it is known. */
  answersTo: string | null
  body: string
  /** Whether anything out of the catalogue is quoted in it - a draft can be
   *  nothing but a product card, and that is still something to show. */
  hasProducts: boolean
  attachmentCount: number
  updatedAt: string
  sendAt: string | null
  /** Set to go out on its own, rather than merely saved. */
  waiting: boolean
}

export type HeldDraftView = {
  id: string
  threadId: string | null
  to: string[]
  subject: string | null
  sendAt: string | null
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Keyed on what the sync engine actually stores. 'out-of-office' was here and
// is not one of them - the engine writes 'auto-reply' - so that label never
// appeared and every automatic reply fell through to the general one.
// 'own-notification' is deliberately absent: mail the site sent itself carries
// no flag at all (see below), so it needs no wording here either.
const AUTO_LABELS: Record<string, string> = {
  bounce: 'This one bounced - it never reached them',
  'auto-reply': 'An automatic out-of-office reply',
  bulk: 'Sent to a list rather than written to you',
}

/** When a message happened: "Today, 14:20", "Yesterday, 09:05", then a weekday
 *  this week and a date after that, the way the list writes it - with the full
 *  date in the tooltip for anybody working out exactly when. */
function MessageWhen({ at, now, timezone }: { at: Date | string | null; now: Date; timezone: string }) {
  return <span className="uin-msg-when" title={formatFull(at, timezone)}>{formatStamp(at, now, timezone)}</span>
}

/**
 * Who wrote a message. Words only: the circle of initials that used to stand
 * in front of it has gone from the whole inbox, since nobody here or among the
 * customers has a picture to put in one and a column of initials was a column
 * of decoration taking the width a narrow pane needs.
 */
function MessageHeader({ message, sideText, isReply, staffById, outsiderLinks, now, timezone, steps, tools }: {
  message: ThreadMessageView
  /** A text carried on an email conversation, which says so: without it a
   *  customer's text reads as an email with no address on it. */
  sideText: boolean
  /** Whether it answered somebody, rather than being the first thing said. */
  isReply: boolean
  staffById: Record<string, string>
  outsiderLinks: Record<string, string>
  now: Date
  timezone: string
  /** The arrow and the dots, drawn at the trailing end of the header. Handed in
   *  already built, because ThreadPane is a server component and those two are
   *  the only part of a message that has to be interactive. */
  tools: ReactNode
  /** The arrows to the message above and below, between the date and the
   *  dots - see MessageSteps. */
  steps: ReactNode
}) {
  if (message.direction === 'note') {
    const author = message.authorUserId ? staffById[message.authorUserId] : null
    return (
      <div className="uin-msg-head">
        <div className="uin-msg-head-lines">
          <div className="uin-msg-head-line">
            <span className="uin-msg-who">{author ?? 'Somebody here'}</span>
            <span className="uin-msg-dir">{NoteIcon} Internal note</span>
          </div>
        </div>
        <MessageWhen at={message.sentAt} now={now} timezone={timezone} />
        {steps}
        {tools}
      </div>
    )
  }
  if (message.direction === 'out') {
    const { from, onBehalf } = messageCredit(message, staffById)
    return (
      <div className="uin-msg-head">
        <div className="uin-msg-head-lines">
          <div className="uin-msg-head-line">
            <span className="sr-only">Sent by</span>
            <span className="uin-msg-who">
              {sideText
                ? (from ? `${from} sent a text` : 'A text was sent')
                : (from ? `${from} ${isReply ? 'replied' : 'sent this'}` : 'Sent from here')}
            </span>
            {sideText && <span className="uin-msg-dir">{PhoneIcon} Text message</span>}
            {message.fromAddress ? <AddressLine text={`<${message.fromAddress}>`} /> : null}
          </div>
          {/* A live chat or a web form has no email address to have been sent
              to, so there is nothing missing to report and no second line.
              Saying "nobody recorded" there invented an absence, and read as a
              fault. A text has a number instead, which is what it went to. */}
          <ToLine
            addresses={sideText && message.fromPhone ? [message.fromPhone] : message.toAddresses}
            links={outsiderLinks}
          />
          {onBehalf && <div className="uin-msg-head-line uin-msg-head-to">{onBehalf}</div>}
        </div>
        <MessageWhen at={message.sentAt} now={now} timezone={timezone} />
        {steps}
        {tools}
      </div>
    )
  }
  const named = (message.fromName || message.fromAddress || (sideText ? message.fromPhone : '') || '').trim() || null
  // An outsider's name and address open everything they are in.
  const fromHref = message.fromAddress ? outsiderLinks[message.fromAddress.trim().toLowerCase()] ?? null : null
  return (
    <div className="uin-msg-head">
      <div className="uin-msg-head-lines">
        <div className="uin-msg-head-line">
          {/* The words "Received from" used to sit here in front of the
              address. They said out loud what the header says three other ways
              - the sender's name right beside it, the solid left edge, the
              tint - and it was the words, not the address, taking up the width
              a narrow column has to find. Kept for a screen reader, which has
              none of those three to go on. */}
          <span className="sr-only">Received from</span>
          {fromHref && named
            ? (
                <Link
                  className="uin-msg-who uin-msg-with"
                  href={fromHref}
                  title={`Every conversation with ${message.fromAddress}`}
                >
                  {named}
                </Link>
              )
            : <span className="uin-msg-who">{named ?? 'Unknown sender'}</span>}
          {/* Only where the name is a name: with no name to go on, the bold
              part is already the address, and showing it twice was never the
              idea. */}
          {message.fromName && message.fromAddress
            ? <AddressLine text={`<${message.fromAddress}>`} parts={[{ text: `<${message.fromAddress}>`, href: fromHref }]} />
            : null}
          {sideText && <span className="uin-msg-dir">{PhoneIcon} Text message</span>}
        </div>
        <ToLine addresses={message.toAddresses} links={outsiderLinks} />
      </div>
      <MessageWhen at={message.sentAt} now={now} timezone={timezone} />
      {steps}
      {tools}
    </div>
  )
}

/** Who a message went to, on a line of its own under the sender - the way a
 *  mail program has always laid a message out. Nothing at all where there is
 *  nobody to name, which is every message on a channel that has no addresses
 *  in it. */
function ToLine({ addresses, links }: { addresses: string[]; links: Record<string, string> }) {
  if (addresses.length === 0) return null
  return (
    <div className="uin-msg-head-line uin-msg-head-to">
      <span className="uin-msg-dir-label">To:</span>
      <AddressLine
        text={addresses.join(', ')}
        parts={addresses.map((address) => ({ text: address, href: links[address.trim().toLowerCase()] ?? null }))}
      />
    </div>
  )
}

/** What a message is called in the page, so that the pane can be opened on one.
 *  In one place because two things need to agree on it: the message that gets
 *  the attribute, and the island that goes looking for it. */
function messageDomId(messageId: string): string {
  return `uin-msg-${messageId}`
}

/** A recording a channel handed over by url - a call, a voicemail - rather than
 *  a file held here. */
function isRecording(file: { externalUrl: string | null; contentType: string | null; filename: string }): boolean {
  return !!file.externalUrl
    && (!!file.contentType?.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/i.test(file.filename))
}

function Message({ message, sideText, isReply, threadSubject, staffById, outsiderLinks, now, timezone, canDelete, steps, tools }: {
  message: ThreadMessageView
  /** A text carried on an email conversation - see MessageHeader. */
  sideText: boolean
  /** Whether it answered somebody - see MessageHeader. */
  isReply: boolean
  /** What the conversation is called, so a message called something else can
   *  say so. */
  threadSubject: string | null
  staffById: Record<string, string>
  outsiderLinks: Record<string, string>
  now: Date
  timezone: string
  /** Whether this reader may get rid of a message the channel owns. Decided on
   *  the server, per channel and per person - see InboxPanel. */
  canDelete: boolean
  /** Answering this message, and the rarer things beside it. */
  tools: ReactNode
  /** The arrows to the neighbouring messages. */
  steps: ReactNode
}) {
  const kind = message.direction === 'note' ? 'note' : message.direction === 'out' ? 'out' : 'in'

  // Only a message a channel owns can be deleted at the far end, and only where
  // that channel says it can. Today that means a voicemail - not a call log
  // line or a text, which the phone company keeps regardless.
  const offerDelete = canDelete
    && message.source === 'provider'
    && message.providerMessageId?.startsWith('voicemail:')

  const recordings: ProviderAudioFile[] = message.attachments
    .filter(isRecording)
    .map((file) => ({ id: file.id, filename: file.filename, url: file.externalUrl!, contentType: file.contentType }))

  return (
    <article id={messageDomId(message.id)} className={`uin-msg uin-msg-${kind}`}>
      <MessageHeader
        message={message}
        sideText={sideText}
        isReply={isReply}
        staffById={staffById}
        outsiderLinks={outsiderLinks}
        now={now}
        timezone={timezone}
        steps={steps}
        tools={tools}
      />
      {/* Its own subject, wherever that is not the conversation's. A conversation
          keeps the subject it started with, and a supplier who answers "Quote"
          with "PO 1234 - revised delivery date" has told you something the
          heading at the top of the pane is not going to. Compared the way
          threading compares them - "Re:", "Fwd:" and list tags off, case
          ignored - so an ordinary reply does not repeat the heading on every
          message. Never on a note, which has no subject to have. */}
      {message.direction !== 'note'
        && message.subject?.trim()
        && normaliseSubject(message.subject) !== normaliseSubject(threadSubject) && (
        <div className="uin-msg-subject">
          <span className="uin-msg-dir-label">Subject:</span> {message.subject.trim()}
        </div>
      )}
      {message.autoKind && message.autoKind !== 'own-notification' && (
        <div className="uin-msg-foot uin-msg-flag">
          <span className="uin-tag uin-tag-snoozed">{AUTO_LABELS[message.autoKind] ?? 'Sent automatically'}</span>
        </div>
      )}
      {/* What the modules listening for post made of it, one line each -
          "Filed on PO-01234 as the proforma". Said here, on the message it is
          about, rather than in the conversation's timeline, because a
          conversation can carry a dozen emails and only one of them was the
          proforma. Where it came from is on the title, for anybody wondering
          which part of the site did it. */}
      {message.handlerNotes.map((entry) => (
        <div
          key={entry.source}
          className="uin-msg-foot uin-msg-flag uin-msg-handler-note"
          title={`Noted automatically by ${entry.moduleName.replace(/[-_]+/g, ' ')}`}
        >
          {entry.note}
        </div>
      ))}
      <div className="uin-msg-body">
        {/* A NOTE IS NEVER PUT IN THE FRAME. The frame exists to hold a
            stranger's markup at arm's length (E16): it is a document of its own,
            with its own origin, its own white page and a height it has to
            measure and report back. A note has none of that to protect anybody
            from - `noteHtml` escapes what a colleague typed and turns the line
            breaks into <br>, so there is no markup in it at all - and putting
            one in there drew a white sheet on the note's amber ground with
            several hundred pixels of nothing under it, waiting for a height that
            two lines of text were never going to fill. */}
        {kind !== 'note' && message.hasHtml ? (
          <MessageBody
            messageId={message.id}
            hasRemoteImages={message.remoteImages > 0}
            ownSender={message.ownSender}
          />
        ) : (
          <MessageText
            text={message.bodyText ?? '(this message had nothing in it)'}
            foldQuoted={kind !== 'note'}
          />
        )}
      </div>
      {(message.attachments.length > 0 || message.deliveryStatus || offerDelete) && (
        <div className="uin-msg-foot">
          {/* A channel's recordings - a call, a voicemail - are drawn as players,
              together, by a small client island that also asks the channel what
              can be done to each one where it keeps them. */}
          {recordings.length > 0 && (
            <ProviderAudio
              messageId={message.id}
              files={recordings}
              canAct={canDelete && message.source === 'provider'}
            />
          )}
          {message.attachments
            .filter((file) => !isRecording(file))
            .map((file) => (
              <a
                key={file.id}
                className="uin-attachment"
                href={file.externalUrl || `/api/m/unified-inbox/attachments/${file.id}`}
                download={file.filename}
              >
                {PaperclipIcon}
                {file.filename}
                {file.sizeBytes ? <span style={{ color: 'var(--color-text-muted)' }}>{formatBytes(file.sizeBytes)}</span> : null}
              </a>
            ))}
          {message.deliveryStatus === 'sending' && (
            <span className="uin-tag">{ClockIcon} On its way</span>
          )}
          {message.deliveryStatus === 'sent' && (
            <>
              <span className="uin-tag uin-tag-done">{TickIcon} Sent</span>
              <DeliveryHistory
                messageId={message.id}
                receipt={{
                  deliveredAt: message.deliveredAt,
                  openedAt: message.openedAt,
                  lastOpenAt: message.lastOpenAt,
                  openCount: message.openCount,
                  openSource: message.openSource,
                  clickedAt: message.clickedAt,
                  lastClickAt: message.lastClickAt,
                  clickCount: message.clickCount,
                  bouncedAt: message.bouncedAt,
                  bounceKind: message.bounceKind,
                  sentVia: message.sentVia,
                  sentAt: message.sentAt,
                }}
                now={now}
                timezone={timezone}
              />
            </>
          )}
          {message.deliveryStatus === 'failed' && (
            <>
              <span className="uin-tag uin-tag-failed">It did not send</span>
              {/* What the mail server said about it is never put on the page. It
                  is written for whoever runs one, it can carry the whole message
                  back with it, and it tells a site owner nothing they can act
                  on. This sentence is the whole of what there is to do. */}
              <span style={{ color: 'var(--color-text-secondary)' }}>
                It would not go. Try again, and check the address is right if it will not.
              </span>
              <RetryButton messageId={message.id} />
            </>
          )}
          {message.appendStatus === 'failed' && (
            <span className="uin-tag" title="The email went; only the copy in your own Sent folder did not">
              Not copied to your Sent folder
            </span>
          )}
          {/* Pushed to the far end of the foot rather than floated over the
              message body, which is where it used to sit: a button hanging over
              somebody's words is in the way of reading them, and it moved
              depending on how long the message was. */}
          {offerDelete && (
            <div className="uin-msg-actions">
              <DeleteMessageButton messageId={message.id} />
            </div>
          )}
        </div>
      )}
    </article>
  )
}

/** One line in the conversation saying what happened to it, between the
 *  messages it happened between. Quiet on purpose - a rule either side and
 *  small words - because it is punctuation in the story, not a message in it.
 *
 *  The one line that can be acted on is a merge that can still be taken apart:
 *  the way out of it sits on the end of the line that records it. A merge
 *  already separated, or one this reader could not undo anyway, is a line with
 *  nothing on the end - the list of undoable merges is empty in both cases. */
function EventLine({ line, merges, now, timezone }: {
  line: TimelineLine
  merges: ThreadMergeView[]
  now: Date
  timezone: string
}) {
  const undoable = undoableFromEvent(line.event, merges)
  return (
    <div className="uin-event-line">
      <p className="uin-event-line-said">
        <span>{line.text}</span>{' '}
        <span className="uin-event-line-when" title={formatFull(line.event.createdAt, timezone)}>
          {formatWhen(line.event.createdAt, now, timezone)}
        </span>
      </p>
      {undoable.map((merge) => (
        <UnmergeButton key={merge.id} merge={merge} />
      ))}
    </div>
  )
}

/** Why a message of this reader's stopped waiting, as the opening of a
 *  sentence, read off the line that recorded it. Rows written before the cause
 *  was recorded - and a draft held with no line at all - read as the rule was
 *  then: they wrote first. */
function heldBecause(draftId: string, events: ThreadEventRow[], staffById: Record<string, string>): string {
  const held = [...events].reverse().find((event) =>
    event.kind === 'held'
    && Array.isArray(event.detail?.draftIds)
    && event.detail.draftIds.includes(draftId))
  if (held?.detail?.cause === 'colleague') {
    const by = held.userId ? staffById[held.userId] : null
    return by ? `${by} replied first` : 'A reply was sent from outside the inbox first'
  }
  return 'They wrote to you first'
}

/** The merges one log entry recorded that could still be taken apart.
 *
 *  The entry carries the ids it made; `merges` is what the server says is still
 *  undoable and that this reader is allowed to undo. The intersection is what
 *  gets a button - so a merge already separated out, or one on a conversation
 *  this reader may read but not manage, quietly has none. */
function undoableFromEvent(event: TimelineEvent, merges: ThreadMergeView[]): ThreadMergeView[] {
  if (event.kind !== 'merged' || merges.length === 0) return []
  const made = event.detail?.mergeIds
  if (!Array.isArray(made)) return []
  return merges.filter((merge) => made.includes(merge.id))
}

/**
 * Whether the catalogue is worth offering on this channel.
 *
 * It used to be offered on email and nothing else, on the reasoning that a
 * channel this module does not own carries words rather than markup and a table
 * of chairs would leave as nothing at all. Half right: the table does not
 * travel, but the words do - the same lines the text half of every email carries
 * - and an enquiry off the contact form is ANSWERED BY EMAIL, so the one channel
 * where somebody most obviously wants to quote a chair was the one channel that
 * would not let them.
 *
 * A text is the exception, and for a reason that is nothing to do with markup:
 * it is billed by the character. Three products silently trebling the cost of a
 * text is not a decision to make on somebody's behalf from a button with a
 * price tag on it.
 */
function productsTravel(channel: string): boolean {
  return channel !== 'sms' && channel !== 'phone'
}

type MessageRecipients = { to: string[]; all: string[] } | undefined

/** A message's own recipients, as the QuotedPreview fields, or nothing. */
function replyFieldsFor(recipients: MessageRecipients): Pick<QuotedPreview, 'replyTo' | 'replyAllTo'> {
  return recipients ? { replyTo: recipients.to, replyAllTo: recipients.all } : {}
}

/** Whether reply-all on this message reaches anybody a plain reply would not.
 *  Off the message's own recipients where it has them. */
function moreOnReplyAll(recipients: MessageRecipients, replyTo: string[], replyAllTo: string[]): boolean {
  return recipients ? recipients.all.length > recipients.to.length : replyAllTo.length > replyTo.length
}

export function ThreadPane({
  base, params, thread, inboxName, contactLabel, outsiderLinks, contactHref, contactCardHref, messages, events, staff, taggable, staffById,
  canReply, cannotReplyReason, style, emailMessageIds = [], newestIncomingId = null, alsoByEmail = null, chatEnded = false, destinationLine,
  replyTo, replyAllTo, replyByMessage = {}, replySubject, forwardSubject, draft,
  canAddProducts, draftProducts, canSuggestReplies, newestFirst,
  canDeleteMessages, canManage, blockState, spamState, binState, now, timezone, heldDrafts, viewerUserId, othersDrafts, focusDraft = null,
  context, asked, merges, otherInboxNames, scrollToMessageId, textTo,
}: Props) {
  // Everybody the name under the subject could be changed to.
  const contacts = threadContacts(messages)
  // The list arrives oldest first. Reversing a copy rather than sorting again:
  // the query already decided the order, and this only says which end to read
  // it from.
  //
  // A deleted message used to be hidden from this list by client-side state,
  // which is why the count under the subject went on disagreeing with it. The
  // delete button refreshes instead, so this is server truth again.
  //
  // What has happened to the conversation is woven in between the messages -
  // snoozed, woken, binned, a scheduled reply stood down - each line where it
  // happened, and the one caused by a message directly before it. See
  // lib/timeline.ts. Reversed as a whole for newest first, so a line still sits
  // between the same two messages.
  const lines = describeEvents(events, { staffById, timezone, viewerUserId })
  const replies = repliedMessageIds(messages)
  const woven = weaveTimeline(messages, lines)
  const ordered = newestFirst ? [...woven].reverse() : woven
  // The messages in the order they are on the screen, timeline lines left out,
  // so each one's arrows know which message is above it and which below.
  const shownIds = ordered.flatMap((entry) => (entry.type === 'line' ? [] : [entry.message.id]))

  /** Colleagues' unsent replies, placed where a reply sits - beside the newest
   *  message - so they read as part of the conversation rather than a note
   *  pinned above it. See OtherDraftView. */
  const othersDraftsBlock = (
    <>
        {focusDraft && (
          <ScrollToMessage key={focusDraft.id} threadId={thread.id} targetId={`uin-others-draft-${focusDraft.id}`} />
        )}
        {othersDrafts.map((other) => (
          <details
            key={other.id}
            id={`uin-others-draft-${other.id}`}
            className="uin-others-draft"
            // Open as a matter of course: a colleague's reply waiting under the
            // newest message IS part of the conversation, and a closed line at
            // the top of it was easy to read straight past. Still closable.
            open
          >
            <summary>
              <span className="uin-tag">{other.waiting ? 'Scheduled' : 'Draft'}</span>{' '}
              <strong>{other.authorName}</strong>{' '}
              {other.waiting && other.sendAt
                ? <>has a {other.mode === 'forward' ? 'forward' : 'reply'} set to go out{' '}
                    <span title={formatFull(new Date(other.sendAt), timezone)}>{formatWhen(new Date(other.sendAt), now, timezone)}</span></>
                : <>has started a {other.mode === 'forward' ? 'forward' : 'reply'} and not sent it</>}
              <span className="uin-others-draft-when">
                , last touched{' '}
                <span title={formatFull(new Date(other.updatedAt), timezone)}>{formatWhen(new Date(other.updatedAt), now, timezone)}</span>
              </span>
            </summary>
            <div className="uin-others-draft-body">
              <p className="uin-others-draft-to">
                {draftToLine(other)}
                {other.attachmentCount > 0 && ` - ${other.attachmentCount === 1 ? 'one file' : `${other.attachmentCount} files`} attached`}
              </p>
              {/* Drawn as the email it would become, in the same sealed frame
                  as every message, so a quoted product is the card the
                  customer would get rather than a run-together line. */}
              {other.body || other.hasProducts
                ? (
                  <MessageBody
                    messageId={`draft-${other.id}`}
                    hasRemoteImages={false}
                    ownSender
                    bodySrc={`/api/m/unified-inbox/drafts/${encodeURIComponent(other.id)}/body?thread=${encodeURIComponent(thread.id)}`}
                  />
                )
                : <p className="uin-others-draft-to">Nothing written yet.</p>}
              {focusDraft?.id === other.id && focusDraft.sendAs && !other.waiting ? (
                <>
                  <p className="uin-others-draft-to">
                    It is {other.authorName}&apos;s writing, so only they can change it. You can send
                    it out for them exactly as it stands.
                  </p>
                  <SendDraftForColleague
                    draftId={other.id}
                    inboxId={focusDraft.sendAs.inboxId}
                    ownerName={focusDraft.sendAs.ownerName}
                    fromName={focusDraft.sendAs.fromName}
                  />
                </>
              ) : (
                <p className="uin-others-draft-to">
                  It is {other.authorName}&apos;s writing, so only they can change it or send it.
                </p>
              )}
            </div>
          </details>
        ))}
    </>
  )


  // What the writing box shows under the words, folded away behind "Show the
  // earlier messages". Built here rather than fetched: the conversation has
  // already been read out of the database, and the line above the quotation is
  // written by the same functions that write it into the message that leaves -
  // so what the box shows and what the customer receives cannot drift apart.
  //
  // Notes are left out. One is written for colleagues on this screen and is
  // never quoted into anything that goes anywhere, which is also what the send
  // route's own lookup refuses to do.
  // Texts are left out for the same reason: one has no address and no
  // subject, and quoting a text into an email says something odd to both.
  const quotedPreviews: QuotedPreview[] = messages
    .filter((message) => message.direction !== 'note' && !isSideText(message, thread.channel))
    .map((message) => ({
      id: message.id,
      sentAtMs: message.sentAt.getTime(),
      attribution: attributionLine(message, timezone),
      replySubject: replySubjectOf(message.subject ?? thread.subject),
      forwardSubject: forwardSubjectOf(message.subject ?? thread.subject),
      forwardHeader: forwardHeaderRows(message, timezone),
      hasHtml: message.hasHtml,
      hasRemoteImages: message.remoteImages > 0,
      ownSender: message.ownSender,
      // Only where there is no markup to fetch into the frame. Carrying the
      // words of every message twice over would double a long conversation on
      // the wire to say something about one of them.
      bodyText: message.hasHtml ? null : message.bodyText,
      ...replyFieldsFor(replyByMessage[message.id]),
    }))

  // A draft opens the box on the way in, and nothing else does: a conversation
  // is opened to be read far more often than to be answered.
  const openAs = draft && draft.mode !== 'new' ? draft.mode : null

  // Where to open the conversation, when it is not at the top. Not while the
  // writing box is opening: somebody who came back to a half-written or queued
  // reply came for the box, so the pane goes to the box instead (below) rather
  // than leaving them at the top of a long thread to scroll for it. Nor while a
  // colleague's draft is being focused: that has its own target further down,
  // and a pane only has one place it can be scrolled to.
  const openOn = openAs || focusDraft ? null : scrollToMessageId

  return (
    // Keyed on the conversation, so opening the next one starts shut again
    // rather than inheriting whatever was open on the last.
    <ComposerOpenProvider key={thread.id} initialMode={openAs}>
    <div className="uin-thread uin-thread-conv">
      <div className="uin-thread-head">
        {/* The subject and the way out of it on one line, which is where every
            mail program has put them. On a phone the way out is the way back to
            a list that is not on the screen at all, so it says so in words and
            takes the line above; on anything wider it is a cross hard against
            the far edge, and shutting a conversation is how the list comes back
            whole - which there was previously no way at all to do. */}
        <div className="uin-thread-top">
          {/* Pressing the name renames the conversation - see ThreadSubject. */}
          <ThreadSubject threadId={thread.id} subject={thread.subject} />
          {/* What can be done TO the conversation, on the subject's own line and
              hard against the way out of it. Answering is not up here: the arrow
              lives on the message being answered, which is the one thing this
              row could never say which of. The subject gives up the width -
              two lines of it, then an ellipsis. */}
          <ThreadActions
            threadId={thread.id}
            status={thread.status}
            doneForMeOnly={thread.channel === 'discussion'}
            assigneeUserId={thread.assigneeUserId}
            snoozeUntil={thread.snoozeUntil ? thread.snoozeUntil.toISOString() : null}
            staff={staff}
            timezone={timezone}
            spam={spamState.spam}
            spamOwnerName={spamState.ownerName}
            senderAddress={spamState.senderAddress}
            senderBlocked={spamState.senderBlocked}
            canBlock={spamState.canBlock}
            /* Refusing a caller is asked where refusing a sender is asked:
               after the junk has been moved. It used to be a red button
               standing on its own in this header - see SpamButton. */
            channelBlock={blockState && { label: blockState.channelLabel, blocked: blockState.blocked }}
            binned={binState.binned}
            binOwnerName={binState.ownerName}
            closeHref={inboxHref(base, params, { id: null })}
          />
          {/* On a phone the controls take the first line, straight after the
              back chevron, and a cross on the end of them shuts the
              conversation the way the cross does on anything wider. Hidden
              from 640px, where the link below is the only way out. */}
          <Link className="uin-thread-close uin-thread-close-end" href={inboxHref(base, params, { id: null })}>
            <span aria-hidden="true">{CloseIcon}</span>
            <span className="sr-only">Close this conversation</span>
          </Link>
          <Link className="uin-thread-close" href={inboxHref(base, params, { id: null })}>
            <span className="uin-back-phone" aria-hidden="true">{BackIcon}<span className="uin-back-words">Back</span></span>
            <span className="uin-back-wide" aria-hidden="true">{CloseIcon}</span>
            {/* One name for it whichever of the two is showing, so the link is
                not announced twice on a phone. */}
            <span className="sr-only">Close this conversation and go back to the list</span>
          </Link>
        </div>
        <div className="uin-thread-meta">
          {/* Who it is with rather than how they got in touch - see the note
              where InboxPanel works it out. The channel stays for a discussion,
              which has nobody outside to name. */}
          {/* Pressing the name opens their contact record over the
              conversation (ContactModal); the pencil beside it changes who the
              conversation is with (ThreadContactPicker), only where there is
              somebody outside to choose between. With no record yet, the name
              goes where it always went: every conversation with them. */}
          {contactLabel
            ? (
                <span className="uin-thread-with-wrap">
                  {contactCardHref
                    ? (
                        <Link
                          className="uin-thread-with uin-contact-button uin-contact-name"
                          href={contactCardHref}
                          scroll={false}
                          title="Open their contact record"
                        >
                          {contactLabel}
                        </Link>
                      )
                    : contactHref
                    ? (
                        <Link className="uin-thread-with uin-msg-with" href={contactHref} title="Every conversation with them">
                          {contactLabel}
                        </Link>
                      )
                    : <span className="uin-thread-with">{contactLabel}</span>}
                  {contacts.length > 0 && (
                    <ThreadContactPicker
                      threadId={thread.id}
                      label={contactLabel}
                      href={contactHref}
                      contacts={contacts}
                      chosenAddress={thread.contactAddress}
                    />
                  )}
                </span>
              )
            : <span className="uin-thread-with">{channelLabel(thread.channel)}</span>}
          {inboxName && <span>&middot; {inboxName}</span>}
          {otherInboxNames.map((name) => <span key={name}>&middot; {name}</span>)}
          <span>&middot; {messages.length} message{messages.length === 1 ? '' : 's'}</span>
          {/* Said as a label with a date after it. "last Fri" on its own reads as
              the Friday before this one, and disagreed with the row in the list
              beside it, which says the same date as plainly "Fri". */}
          <span title={formatFull(thread.lastMessageAt, timezone)}>
            &middot; last message {formatWhen(thread.lastMessageAt, now, timezone)}
          </span>
          {thread.status === 'snoozed' && thread.snoozeUntil && (
            <span className="uin-tag uin-tag-snoozed">Back {formatWhen(thread.snoozeUntil, now, timezone)}</span>
          )}
          {thread.status === 'done' && <span className="uin-tag uin-tag-done">Done</span>}
          {/* With nothing attached and nowhere it came from, the arrow that
              attaches the first one rides on the end of this line rather than
              taking a strip of its own to say "No context yet" - see
              ThreadContext. */}
          {!hasThreadContext(context) && (
            <span className="uin-thread-meta-end">
              <ThreadContext threadId={thread.id} {...context} compact />
            </span>
          )}
        </div>
        {/* Why there is no arrow on any of the messages. Without it, a
            conversation with the obvious thing missing and no explanation is
            the sort of thing people report as broken. */}
        {!canReply && cannotReplyReason && (
          <p className="uin-thread-cannot">{cannotReplyReason}</p>
        )}
        {/* The way back in, and only once somebody is actually shut out.
            Shutting them out is not up here any more: it was the one control in
            this header that changed what a stranger gets when they next try to
            reach you, it was in front of everybody all day, and it was pressed
            by mistake. It is asked after the junk has been moved instead - see
            SpamButton. Letting somebody back in is the harmless half, so it
            stays where it is easy to find. */}
        {blockState?.blocked && (
          <BlockParticipant
            threadId={thread.id}
            channelLabel={blockState.channelLabel}
          />
        )}
        {/* Last in the header, under everything that can be pressed: what this
            conversation is about. Only once there is something to say - with
            nothing on it the arrow is up on the line above. */}
        {hasThreadContext(context) && <ThreadContext threadId={thread.id} {...context} />}
        {/* Another conversation that is plainly about the same thing, offered
            once with a choice to attach it or not. In the pinned header so it
            stays in view, and only for somebody who could attach it. Keyed so
            opening the next conversation asks afresh. */}
        {context.canEditLinks && <RelatedThreadBar key={thread.id} threadId={thread.id} base={base} />}
      </div>

      <div className="uin-thread-body">
        {/* Nothing to draw - it moves the pane and gets out of the way. Keyed on
            the conversation so that opening another one starts again rather
            than carrying on with the last one's corrections. */}
        {openOn && (
          <ScrollToMessage key={thread.id} threadId={thread.id} targetId={messageDomId(openOn)} />
        )}
        {/* The readable address in the bar, whichever address it was opened by. */}
        <ThreadAddress urlKey={threadUrlKey(thread, timezone)} />
        {/* A conversation with this reader's own draft or scheduled reply on it
            opens with the box out, and on the box: that is what they came
            back for. Same settling correction as above, because the messages
            over it grow as their frames load and push the box down. */}
        {openAs && (
          <ScrollToMessage key={`${thread.id}:composer`} threadId={thread.id} targetId="uin-composer" />
        )}
        {/* Before anything else, because on the conversations that have one it
            is the reason this reader is here at all: a colleague put their name
            on it. Its buttons settle THEIR ask and nothing else - the
            conversation's own status, up in the header, is shared by everybody
            who can read it, and three people asked about one order must not
            close it from under each other. (A discussion's done is the one
            exception, and already each reader's own - migrations/059.) */}
        {asked && (
          <div className="uin-asked" role="status">
            <span className="uin-asked-icon" aria-hidden="true">{AtIcon}</span>
            <div className="uin-asked-said">
              <strong>
                {asked.askedBy ? `${asked.askedBy} asked you to look at this.` : 'You were asked to look at this.'}
              </strong>
              {asked.note && <span className="uin-asked-note">&ldquo;{asked.note}&rdquo;</span>}
              {asked.status === 'done' && (
                <span className="uin-asked-state">You have marked this one done.</span>
              )}
              {asked.status === 'snoozed' && asked.backWhen && (
                <span className="uin-asked-state">Set to come back to you {asked.backWhen}.</span>
              )}
            </div>
            <MentionActions mentionId={asked.id} status={asked.status} timezone={timezone} />
          </div>
        )}

        {/* Then anything we had queued to this person, because it changes what
            you are about to do: something was standing by, and reading their
            message without knowing that is how you answer a question twice. Nothing has been sent, and the writing
            is untouched - the link opens it exactly where it was left. */}
        {heldDrafts.map((heldDraft) => (
          <div key={heldDraft.id} className="alert alert-info" role="status">
            <strong>A message to them was waiting to go out.</strong>{' '}
            {heldDraft.subject?.trim() ? `"${heldDraft.subject.trim()}" was set to go out` : 'It was set to go out'}
            {heldDraft.sendAt ? ` ${describeSendAt(heldDraft.sendAt, now, timezone)}` : ''}
            . {heldBecause(heldDraft.id, events, staffById)}, so it was cancelled and saved as a
            draft - nothing was sent.{' '}
            <Link href={draftHref(base, params, heldDraft)}>Open it</Link> to send it as it is,
            change it, or throw it away.
          </div>
        ))}

        {/* What colleagues are halfway through saying. Shut by default - it is
            somebody else's unfinished writing, and the fact that it exists is
            the news; the words are one press away for whoever needs them.
            There is no button on it that sends or changes anything: a draft is
            its author's until they send it. */}

        {thread.providerModule && messages.length === 0 && (
          <div className="alert alert-info">
            This conversation came from somewhere else on the site, and whatever used to serve it is
            not installed at the moment. What we already hold is still searchable.
          </div>
        )}

        {/* The writing box, when somebody has asked for one - the buttons that
            ask are in the row of actions above. It still appears beside the
            newest message rather than at the top of the pane, which reading
            newest first means above the list and otherwise below it: a reply
            belongs beside the thing being replied to. */}
        {newestFirst && othersDraftsBlock}
        {newestFirst && (
          <ComposerSlot
            threadId={thread.id}
            inboxId={thread.inboxId}
            replyTo={replyTo}
            replyAllTo={replyAllTo}
            canReply={canReply}
            /* Forwarding is an email's trick. The send route refuses it on a
               conversation another module owns, so it is not offered on one. */
            canForward={canReply && style.forward}
            style={style}
            emailMessageIds={emailMessageIds}
            newestIncomingId={newestIncomingId}
            alsoByEmail={alsoByEmail}
            destinationLine={destinationLine}
            staff={taggable}
            cannotReplyReason={cannotReplyReason}
            replySubject={replySubject}
            forwardSubject={forwardSubject}
            draft={draft}
            canAddProducts={canAddProducts && productsTravel(thread.channel)}
            draftProducts={draftProducts}
            quotedPreviews={quotedPreviews}
            canSuggestReplies={canSuggestReplies}
            timezone={timezone}
          />
        )}

        {messages.length === 0 && !thread.providerModule && (
          <div className="uin-empty">
            <strong>There is nothing to read in this one</strong>
            No messages are being kept against this conversation. It may have been cleared
            out, or it may go back further than this inbox does.
          </div>
        )}
        {ordered.length > 0 && (
          <div className="uin-messages">
            {ordered.map((entry) => {
              if (entry.type === 'line') {
                return (
                  <EventLine
                    key={`line-${entry.line.event.id}`}
                    line={entry.line}
                    merges={merges}
                    now={now}
                    timezone={timezone}
                  />
                )
              }
              const message = entry.message
              const sideText = isSideText(message, thread.channel)
              const at = shownIds.indexOf(message.id)
              return (
              <Message
                key={message.id}
                steps={(
                  <MessageSteps
                    previousId={at > 0 ? messageDomId(shownIds[at - 1]!) : null}
                    nextId={at >= 0 && at < shownIds.length - 1 ? messageDomId(shownIds[at + 1]!) : null}
                  />
                )}
                message={message}
                sideText={sideText}
                isReply={replies.has(message.id)}
                threadSubject={thread.subject}
                staffById={staffById}
                outsiderLinks={outsiderLinks}
                now={now}
                timezone={timezone}
                canDelete={canDeleteMessages}
                /* No arrow and no dots on an internal note. A note is
                   written for colleagues on this screen: there is nothing in
                   it to answer, forward or text anybody about, and the arrow
                   on it answered some other message entirely. */
                tools={message.direction === 'note' ? null : (
                  <MessageMenu
                    threadId={thread.id}
                    /* An answer quotes the message it was asked for, so the
                       arrow carries which one it sits on. */
                    messageId={message.id}
                    /* Which message the last entries act ON. */
                    actOn={message.id}
                    canReply={canReply}
                    /* Off the message the arrow sits on: reply-all on a
                       supplier's email copied to three people is worth
                       offering even when the newest message was to one. */
                    canReplyAll={canReply && moreOnReplyAll(replyByMessage[message.id], replyTo, replyAllTo)}
                    canForward={canReply && (style.forward || emailMessageIds.includes(message.id))}
                    alsoByEmail={emailMessageIds.includes(message.id) || replyTo.length === 0 ? null : alsoByEmail}
                    chatLabel={emailMessageIds.includes(message.id) ? null : alsoByEmail}
                    chatEnded={chatEnded}
                    /* Nothing to answer on something we sent ourselves: a chat
                       message or a text of ours has no arrow. Our emails keep
                       theirs. */
                    noReply={message.direction === 'out' && (sideText || message.channel === 'sms' || (thread.channel === 'chat' && !emailMessageIds.includes(message.id)))}
                    /* A subject already chosen for this conversation (a saved
                       draft's), so replying by email need not ask again. */
                    knownSubject={draft?.subject?.trim() || null}
                    /* Not where the foot of the message already carries the
                       far-end Delete: that one asks the channel to get rid of
                       it at the phone company as well, and two controls a few
                       pixels apart that both say Delete and mean different
                       things is how somebody deletes the wrong thing. */
                    canDeleteHere={canManage && (sideText || !(canDeleteMessages && message.source === 'provider'))}
                    /* A channel's message is a copy of something the owning
                       module still holds and would hand back on the next
                       collection, so it is not ours to move - and the only
                       message in a conversation is already on one of its own.
                       The route refuses both again; this is so the entry is
                       not drawn for somebody to press and be told no. */
                    canSplit={canManage && message.source !== 'provider' && messages.length > 1}
                    textTo={canReply ? textTo : null}
                    isText={sideText}
                    /* Their reply, filed here because somebody texted them from
                       this conversation. The route checks the rest. */
                    canMoveToPhone={canReply && sideText && message.direction === 'in'}
                    fullScreen={{
                      id: message.id,
                      from: message.fromName || message.fromAddress || message.fromPhone || 'Unknown sender',
                      subject: message.subject ?? thread.subject,
                      hasHtml: message.hasHtml,
                      hasRemoteImages: message.remoteImages > 0,
                      ownSender: message.ownSender,
                      bodyText: message.bodyText,
                    }}
                    base={base}
                    params={params}
                  />
                )}
              />
              )
            })}
          </div>
        )}

        {!newestFirst && othersDraftsBlock}
        {!newestFirst && (
          <ComposerSlot
            threadId={thread.id}
            inboxId={thread.inboxId}
            replyTo={replyTo}
            replyAllTo={replyAllTo}
            canReply={canReply}
            /* Forwarding is an email's trick. The send route refuses it on a
               conversation another module owns, so it is not offered on one. */
            canForward={canReply && style.forward}
            style={style}
            emailMessageIds={emailMessageIds}
            newestIncomingId={newestIncomingId}
            alsoByEmail={alsoByEmail}
            destinationLine={destinationLine}
            staff={taggable}
            cannotReplyReason={cannotReplyReason}
            replySubject={replySubject}
            forwardSubject={forwardSubject}
            draft={draft}
            canAddProducts={canAddProducts && productsTravel(thread.channel)}
            draftProducts={draftProducts}
            quotedPreviews={quotedPreviews}
            canSuggestReplies={canSuggestReplies}
            timezone={timezone}
          />
        )}
      </div>

      {/* Last inside the conversation and pinned to the bottom of it, so it is
          there whether you are at the top of a thread or four thousand pixels
          down one. Outside the body on purpose: the body is what scrolls. */}
      <NoteBar threadId={thread.id} staff={taggable} />
    </div>
    </ComposerOpenProvider>
  )
}
