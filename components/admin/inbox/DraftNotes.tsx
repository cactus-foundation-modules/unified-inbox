'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

// Notes on a draft: what colleagues have said about an unsent message, and a
// box to add one. See lib/draft-notes.ts.
//
// Shown in two places. A colleague reading somebody's draft from the Drafts
// folder under their name (DraftReadView), where the note is the thing they
// can do instead of rewriting it. And the author's own writing screen, once a
// note is on it, so the answer to "the second desk is on last year's price"
// is sitting above the words it is about.
//
// Plain words, drawn as text: nothing here is ever set as HTML. Dates arrive
// already written out by the server, since a Date does not survive the trip to
// a client component.

export type DraftNoteView = {
  id: string
  authorName: string
  /** "2 hours ago", or whatever formatWhen says, written on the server. */
  when: string
  /** The full date and time, for the tooltip. */
  whenFull: string
  text: string
}

type Props = {
  draftId: string
  /** The Drafts folder the draft was read from, when the reader is not its
   *  author - whose draft it is comes from that folder on the server. Null on
   *  the author's own screen. */
  folderInboxId: string | null
  notes: DraftNoteView[]
  /** Who the notes are for, for the empty state and the box: "Sarah". Null on
   *  the author's own screen. */
  authorName: string | null
}

export function DraftNotes({ draftId, folderInboxId, notes, authorName }: Props) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    const words = text.trim()
    if (!words) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/m/unified-inbox/drafts/${draftId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(folderInboxId ? { text: words, inboxId: folderInboxId } : { text: words }),
      })
      if (!response.ok) {
        const said = await response.json().catch(() => null) as { error?: unknown } | null
        setError(typeof said?.error === 'string' && said.error ? said.error : 'That note could not be saved.')
        return
      }
      setText('')
      router.refresh()
    } catch {
      setError('The site could not be reached.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="uin-draft-notes" aria-label="Notes on this draft">
      <h3 className="uin-draft-notes-title">Notes on this draft</h3>
      {notes.length > 0 ? (
        <ol className="uin-draft-notes-list">
          {notes.map((note) => (
            <li key={note.id} className="uin-draft-note">
              <p className="uin-draft-note-who">
                {note.authorName}
                {' - '}
                <span title={note.whenFull}>{note.when}</span>
              </p>
              <p className="uin-draft-note-text">{note.text}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="uin-draft-notes-empty">
          {authorName
            ? `Nothing yet. A note here is for ${authorName} and colleagues only, and moves onto the conversation when it is sent.`
            : 'Nothing yet.'}
        </p>
      )}
      <form
        className="uin-draft-notes-form"
        onSubmit={(event) => { event.preventDefault(); void save() }}
      >
        <label className="sr-only" htmlFor={`uin-draft-note-${draftId}`}>Your note</label>
        <textarea
          id={`uin-draft-note-${draftId}`}
          className="uin-draft-notes-box"
          rows={2}
          maxLength={5000}
          value={text}
          placeholder={authorName ? `A note for ${authorName}` : 'Answer the note'}
          onChange={(event) => { setText(event.target.value); setError('') }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              void save()
            }
          }}
        />
        <div className="uin-draft-notes-actions">
          <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !text.trim()}>
            {busy ? 'Saving...' : 'Add note'}
          </button>
          {error && (
            <span className="uin-draft-notes-error" role="alert">{error}</span>
          )}
        </div>
      </form>
    </section>
  )
}
