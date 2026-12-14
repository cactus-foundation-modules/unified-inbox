import Link from 'next/link'
import type { Draft } from '@/modules/unified-inbox/lib/types'
import { formatFull, formatWhen, inboxHref } from '@/modules/unified-inbox/lib/list'
import { draftBodyText, draftSubjectLabel } from '@/modules/unified-inbox/lib/drafts'
import { scheduleLabel } from '@/modules/unified-inbox/lib/scheduled'
import { MessageBody } from './MessageBody'
import { DraftNotes, type DraftNoteView } from './DraftNotes'
import { SendDraftForColleague } from './SendDraftForColleague'
import { PaperclipIcon } from './icons'

// A colleague's half-written message: read it, and - if you may send from their
// address - send it out for them as it stands.
//
// It exists because a Drafts folder that only listed subjects would answer half
// the question somebody covering an address actually has. "Sam has started
// something to the Hendersons" is worth knowing; whether it already says the
// thing you were about to say is the reason you looked.
//
// There is still no writing box, and that is the whole shape of the screen: the
// two things a coverer may do with somebody's unfinished reply are read it and
// post it untouched. Editing it would be putting words in somebody's mouth on
// an address that signs as them, and canEditDraft in lib/drafts.ts still answers
// "only the author" - what moved is sending, which is canSendDraftForOwner.
//
// The button is drawn only when the server would actually let it through. An
// offer that ends in "you do not have permission" is worse than no offer, so
// `canSend` is the answer canReplyToInbox already gave the panel for the address
// the draft goes out on, and the route asks the same question again for itself.
//
// The body is drawn the way the email would be, in the same sealed frame every
// message is shown in (MessageBody, E16), loaded from the draft's own route -
// which builds it the way the send does, products rendered in their slots and
// the typed half sanitised (lib/draft-preview.ts). Flattened to words, a quoted
// desk used to read as one run-together line of name, option and price. Nothing
// here is ever set as HTML on this page.

type Props = {
  base: string
  params: Record<string, string>
  draft: Draft
  /** Whose it is, for the line that says so. The address's own name when the
   *  account behind it has gone - an owner-less address is still somewhere an
   *  administrator has to be able to read. */
  ownerName: string
  /** What the address is called, for the same line. */
  inboxName: string
  /** And its id, which goes back to the server with a send: both halves of the
   *  question - whose draft, which address - are answered against the address
   *  the panel resolved rather than against anything on the draft row (E17). */
  inboxId: string
  /** Whether this reader may send from the address it goes out on, which is
   *  the whole of whether they may send it out for its author. Settled by the
   *  panel from the addresses this person may SEND from, and asked again by the
   *  route before anything leaves. */
  canSend: boolean
  /** The address it goes out on, when that is not the owner's own - for the
   *  question the Send button asks. */
  fromName?: string | null
  /** What colleagues have already said about it, written out by the server.
   *  Anybody reading it may add one - see lib/draft-notes.ts. */
  notes: DraftNoteView[]
  now: Date
  timezone: string
}

export function DraftReadView({
  base, params, draft, ownerName, inboxName, inboxId, canSend, fromName = null, notes, now, timezone,
}: Props) {
  const body = draftBodyText(draft).trim()
  // When it is set to go out, or why the last attempt was refused. Worth saying
  // loudest of all on somebody else's draft: a message leaving on its own on
  // Thursday is a message you must not send a second copy of today.
  const going = scheduleLabel(draft, now, timezone)
  const waitingToSend = draft.sendState === 'scheduled' && draft.sendAt !== null

  return (
    <div className="uin-draft-read">
      <div className="uin-draft-read-head">
        <h2 className="uin-draft-read-subject">{draftSubjectLabel(draft)}</h2>
        <p className="uin-draft-read-who">
          Started by {ownerName} on {inboxName}, last touched{' '}
          <span title={formatFull(draft.updatedAt, timezone)}>
            {formatWhen(draft.updatedAt, now, timezone)}
          </span>
        </p>
        <dl className="uin-draft-read-fields">
          <div>
            <dt>To</dt>
            <dd>{draft.to.length > 0 ? draft.to.join(', ') : 'Nobody yet'}</dd>
          </div>
          {draft.cc.length > 0 && (
            <div>
              <dt>Cc</dt>
              <dd>{draft.cc.join(', ')}</dd>
            </div>
          )}
          {/* Bcc deliberately absent. A blind copy is a fact its author kept off
              the message, and a folder somebody else reads is not the place it
              stops being one. */}
          {draft.threadId && (
            <div>
              <dt>Answering</dt>
              <dd>
                <Link href={inboxHref(base, params, {
                  id: draft.threadId, draft: null, compose: null, page: null,
                })}>
                  Open the conversation
                </Link>
              </dd>
            </div>
          )}
          {draft.attachments.length > 0 && (
            <div>
              <dt>Attached</dt>
              <dd>
                {PaperclipIcon}{' '}
                {draft.attachments.length === 1
                  ? draft.attachments[0]!.filename
                  : `${draft.attachments.length} files`}
              </dd>
            </div>
          )}
        </dl>
        {going && (
          <p className={draft.sendState === 'failed' ? 'alert alert-danger' : 'alert alert-info'}>
            {going}
          </p>
        )}
      </div>

      <div className="uin-draft-read-body">
        {body || draft.products.length > 0
          ? (
            <MessageBody
              messageId={`draft-${draft.id}`}
              hasRemoteImages={false}
              ownSender
              bodySrc={`/api/m/unified-inbox/drafts/${encodeURIComponent(draft.id)}/body?inbox=${encodeURIComponent(inboxId)}`}
            />
          )
          : <p className="uin-draft-read-nothing">Nothing written yet - only the details above.</p>}
        {/* Under the words rather than in the foot: a note is about what is
            written, and the foot is about what may be done with it. */}
        <DraftNotes draftId={draft.id} folderInboxId={inboxId} notes={notes} authorName={ownerName} />
      </div>

      {/* At the foot rather than the head: somebody came here to read the words
          first. The sentence beside the button says what pressing it does NOT
          do - it does not hand over the writing - because a Send on somebody
          else's draft is otherwise easy to read as "open it and finish it". */}
      <div className="uin-draft-read-foot">
        {canSend && !waitingToSend ? (
          <>
            <p className="uin-draft-read-note">
              It is {ownerName}&apos;s writing, so only they can change it. You can send it out for
              them exactly as it stands.
            </p>
            <div className="uin-draft-read-actions">
              <SendDraftForColleague
                draftId={draft.id}
                inboxId={inboxId}
                ownerName={ownerName}
                fromName={fromName}
              />
            </div>
          </>
        ) : waitingToSend ? (
          <p className="uin-draft-read-note">
            This is {ownerName}&apos;s writing and it is set to go out on its own, so it is here to
            read only. Sending a second copy would be worse than leaving it alone.
          </p>
        ) : (
          <p className="uin-draft-read-note">
            This is {ownerName}&apos;s writing, so only they can finish it or send it. You can leave
            them a note about it above.
          </p>
        )}
      </div>
    </div>
  )
}
