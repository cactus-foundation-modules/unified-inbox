'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from './ConfirmDialog'

// Taking a piece of context off a conversation, and putting one on by hand.
//
// The first of these is what makes automatic linking acceptable at all: every
// link we worked out ourselves says so on its face and comes off in one click.
// A guess nobody can see and nobody can undo is not a guess worth making on
// somebody else's behalf.

/** Small text that has to be read as a failure. The plain danger colour is
 *  under AA at this size on a subtle ground, which is why the failed-send tag
 *  in inbox.css uses the darker end of the ramp; the same applies here. */
const ERROR_TEXT = { color: 'var(--color-destructive-hover)' } as const

export function LinkActions({
  linkId, label, onThread,
}: {
  linkId: string
  label: string
  /** Whether this rail is beside a conversation or on a person's page, so the
   *  question asked before taking a link off names the right thing. */
  onThread: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const where = onThread ? 'conversation' : 'person'

  async function remove() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/m/unified-inbox/links/${linkId}`, { method: 'DELETE' })
      if (!response.ok) {
        // Told apart on purpose. Silence here used to mean both "you are not
        // allowed to" and "it went wrong", which reads as the button being
        // broken in one case and as nothing at all in the other.
        setError(response.status === 401 || response.status === 403
          ? 'You are not allowed to change the context here.'
          : 'That would not come off. Try again in a moment.')
        return
      }
      router.refresh()
    } catch {
      setError('The site could not be reached, so nothing changed.')
    } finally {
      // The question closes either way: the answer to it is underneath.
      setAsking(false)
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="uin-ctx-x"
        disabled={busy}
        onClick={() => { setError(''); setAsking(true) }}
        // A cross says nothing out loud, so the whole sentence has to be in the
        // label and in the tooltip: "Remove Order 1234 from this conversation"
        // rather than "button", and the same words for a mouse hovering it.
        aria-label={`Remove ${label} from this ${where}`}
        title={`Remove ${label} from this ${where}`}
      >
        <span aria-hidden="true">&times;</span>
      </button>
      {error && <span className="uin-ctx-sub uin-ctx-x-error" role="alert" style={ERROR_TEXT}>{error}</span>}
      <ConfirmDialog
        open={asking}
        title="Take this off?"
        body={`${label} stops being context for this ${where}. The record itself stays exactly where it is, and you can add it again afterwards.`}
        confirmLabel="Take it off"
        destructive
        busy={busy}
        onCancel={() => { if (!busy) setAsking(false) }}
        onConfirm={() => { void remove() }}
      />
    </>
  )
}

/** What can be put on a conversation as context: a record of another module's,
 *  or another conversation (lib/related-threads.ts). */
export type ContextKind = 'order' | 'po' | 'quote' | 'thread'

export type LinkKindChoice = { id: ContextKind; label: string }

type Suggestion = {
  reference: string
  label: string
  detail: string | null
  status: string | null
}

/** Long enough to recognise an order number, short enough not to push the rail
 *  wider than the conversation beside it. */
function shorten(value: string, max = 24): string {
  return value.length > max ? `${value.slice(0, max)}...` : value
}

/**
 * Putting a record on a conversation as context.
 *
 * Typing the number was the whole of this to begin with, and it assumed
 * somebody had the number. The supplier answering a purchase order does not
 * quote it, the customer asking where their desk is quotes it wrong, and the
 * person reading the message has the other screen open in another tab either
 * way. So the list comes to them: open it and the records that are plausibly
 * this conversation's are already there, theirs first, with typing narrowing it
 * rather than being the only way in.
 *
 * Which kind it opens on is decided on the server from what the inbox is used
 * for, so purchasing's address offers purchase orders and the shop's offers
 * orders without anybody choosing twice.
 *
 * Another conversation is one more kind on the same list. Opened with nothing
 * typed, it offers the conversations that mention the same names, places and
 * numbers as this one, most alike first - the customer's own email behind a
 * request for a quote sent to a supplier, say. Typing searches by address,
 * subject or anything in the messages, as the search box does. There is no
 * adding one "by its number": a conversation is chosen off the list or not at
 * all.
 */
export function AddLink({
  threadId, kinds, defaultKind,
}: {
  threadId: string
  kinds: LinkKindChoice[]
  defaultKind: ContextKind | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ContextKind>(defaultKind ?? kinds[0]?.id ?? 'order')
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<Suggestion[]>([])
  const [searching, setSearching] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Every search that comes back is checked against the one being waited for.
  // Two keystrokes in flight at once come back in whichever order the database
  // felt like, and the older one landing last shows the wrong list.
  const request = useRef(0)

  useEffect(() => {
    if (!open) return
    const mine = ++request.current
    const timer = setTimeout(() => {
      setSearching(true)
      const url = `/api/m/unified-inbox/threads/${threadId}/links`
        + `?kind=${encodeURIComponent(kind)}&q=${encodeURIComponent(term.trim())}`
      fetch(url)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no'))))
        .then((data: { records?: Suggestion[] }) => {
          if (mine !== request.current) return
          setResults(Array.isArray(data.records) ? data.records : [])
        })
        .catch(() => { if (mine === request.current) setResults([]) })
        .finally(() => { if (mine === request.current) setSearching(false) })
      // Long enough that typing a six-figure order number is one search rather
      // than six, short enough that it feels like the list is keeping up.
      // Searching the mail is a bigger question than looking up a number, so
      // it waits a little longer for somebody to stop typing.
    }, term.trim() ? (kind === 'thread' ? 350 : 250) : 0)
    return () => clearTimeout(timer)
  }, [open, kind, term, threadId])

  async function add(reference: string) {
    if (!reference.trim()) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/m/unified-inbox/threads/${threadId}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, reference }),
      })
      if (!response.ok) {
        setError((await response.json().catch(() => null))?.error ?? 'That could not be added.')
        return
      }
      setTerm('')
      setOpen(false)
      router.refresh()
    } catch {
      setError('The site could not be reached, so nothing changed.')
    } finally {
      setBusy(false)
    }
  }

  // Nothing on this site keeps records anybody adds by hand - no shop, no
  // purchasing, or no permission to see either. An invitation to add something
  // that could only ever answer "nothing has that number" is worse than no
  // invitation.
  if (kinds.length === 0) return null

  if (!open) {
    return (
      <button type="button" className="uin-chip"
              onClick={() => { setSearching(true); setOpen(true) }}>
        Add context
      </button>
    )
  }

  const typed = term.trim()
  const first = results[0]
  const conversations = kind === 'thread'

  return (
    <div className="uin-ctx-add">
      {kinds.length > 1 && (
        <>
          <label className="sr-only" htmlFor="uin-link-kind">What kind of record</label>
          <select id="uin-link-kind" value={kind} disabled={busy}
                  onChange={(e) => {
                    setKind(e.target.value as ContextKind)
                    setResults([])
                    setSearching(true)
                    setError('')
                  }}>
            {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </>
      )}
      <label className="sr-only" htmlFor="uin-link-ref">
        Search {kinds.find((k) => k.id === kind)?.label.toLowerCase() ?? 'records'}
      </label>
      <input
        id="uin-link-ref"
        value={term}
        disabled={busy}
        placeholder={conversations ? 'Address, subject or words' : 'Number, name or address'}
        onChange={(e) => { setTerm(e.target.value); setSearching(true) }}
        // Return takes the record at the top of the list, because that is the
        // one somebody typing "12" is looking at. Adding the raw "12" is
        // still there, on the button that says so in as many words - except
        // for a conversation, which has no number anybody would type.
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (first) void add(first.reference)
          else if (!conversations) void add(typed)
        }}
      />

      {/* The list appears and disappears under the box as somebody types, which
          is silent unless it is said out loud. */}
      <p className="sr-only" aria-live="polite">
        {searching
          ? ''
          : results.length > 0
            ? `${results.length} to choose from.`
            : typed ? 'Nothing matches that.' : ''}
      </p>

      {conversations && !typed && results.length > 0 && (
        <p className="uin-ctx-sub">Mentioning the same names, places and numbers, most alike first.</p>
      )}
      {results.length > 0 ? (
        <ul className="uin-ctx-picker">
          {results.map((r) => (
            <li key={r.reference}>
              <button type="button" disabled={busy} onClick={() => add(r.reference)}>
                <span className="uin-ctx-main">
                  <span>{r.label}</span>
                  {r.status && <span className="uin-tag">{r.status}</span>}
                </span>
                {r.detail && <span className="uin-ctx-sub">{r.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="uin-ctx-sub">
          {searching
            ? 'Looking...'
            : conversations
              ? typed
                ? 'No conversation you can open matches that.'
                : 'Nothing else mentions the same names, places or numbers. Search by address, subject or words.'
              : typed
                ? 'Nothing here matches that. Add it by its number if you know it is right.'
                : 'Nothing to choose from yet.'}
        </p>
      )}

      <div className="uin-ctx-add-actions">
        {typed && !conversations && (
          <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                  onClick={() => add(typed)}>
            {/* Whatever was pasted in there is not allowed to set how wide the
                rail is. */}
            Add {shorten(typed)}
          </button>
        )}
        <button type="button" className="uin-chip" disabled={busy}
                onClick={() => { setOpen(false); setError(''); setTerm('') }}>
          Cancel
        </button>
      </div>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
    </div>
  )
}
