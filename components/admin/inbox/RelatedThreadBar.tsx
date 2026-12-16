'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

// "This looks like the same thing as that one" - said once, under the
// conversation's header, and only when it is nearly certain.
//
// The attach picker (LinkActions) waits to be asked. This does not, which is
// exactly why it is so much stricter: it offers at most one conversation, and
// only one that shares a run of identifying words with this one - the
// customer's name, their postcode, the product codes - rather than one that
// happens to mention the same town (isStrongMatch in lib/related-threads.ts).
// A suggestion bar that is right most of the time is a bar people learn to
// ignore; this one should be right nearly every time it appears.
//
// Asked for AFTER the conversation is on the screen, never while it is being
// drawn: reading the mail for matches takes a moment, and that moment is not
// worth adding to every conversation anybody opens. It lives in the pinned
// header, so it stays in view while the messages scroll under it.
//
// Two answers, and both make it go away. Attaching puts the other conversation
// on the context line (and this one on the other's). Ignoring is remembered on
// both, and after it neither offers anything again - not the next-best match
// either, which is usually a lookalike of the one just turned down. See
// ignoreThreadSuggestion and suggestThreads. The picker still finds them all.

type Suggestion = {
  reference: string
  label: string
  detail: string | null
  /** The query string that opens it, after `?`. */
  open: string
}

/** Small text that has to be read as a failure - the darker end of the danger
 *  ramp, for the reason given in LinkActions. */
const ERROR_TEXT = { color: 'var(--color-destructive-hover)' } as const

export function RelatedThreadBar({ threadId, base }: { threadId: string; base: string }) {
  const router = useRouter()
  const [found, setFound] = useState<Suggestion | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Mounted afresh for each conversation (ThreadPane keys it by the thread), so
  // there is nothing from the last one to clear before asking.
  useEffect(() => {
    let current = true
    fetch(`/api/m/unified-inbox/threads/${encodeURIComponent(threadId)}/links?kind=thread&strong=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { records?: Suggestion[] } | null) => {
        const first = Array.isArray(data?.records) ? data.records[0] : undefined
        if (current && first) setFound(first)
      })
      // Nothing found and the question failing look the same from here, and
      // both mean the same thing: no bar. The picker is still there.
      .catch(() => {})
    return () => { current = false }
  }, [threadId])

  if (!found) return null

  async function answer(ignore: boolean) {
    if (!found) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/m/unified-inbox/threads/${encodeURIComponent(threadId)}/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'thread', reference: found.reference, ...(ignore ? { ignore: true } : {}) }),
      })
      if (!response.ok) {
        setError(response.status === 401 || response.status === 403
          ? 'You are not allowed to change the context here.'
          : 'That did not work. Try again in a moment.')
        return
      }
      setFound(null)
      // Attached, it belongs on the context line above, which is drawn on the
      // server. Ignored, there is nothing else on the screen to change.
      if (!ignore) router.refresh()
    } catch {
      setError('The site could not be reached, so nothing changed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="uin-related" role="region" aria-label="A conversation that looks related">
      <div className="uin-related-text">
        <span className="uin-related-lead">Looks related:</span>{' '}
        {/* A new tab, like every other piece of context: the point is to read
            it while answering this one, not instead of it. */}
        <a href={`${base}?${found.open}`} target="_blank" rel="noreferrer">{found.label}</a>
        {found.detail && <span className="uin-related-detail">{found.detail}</span>}
      </div>
      <div className="uin-related-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { void answer(false) }}>
          Attach as context
        </button>
        <button type="button" className="uin-chip" disabled={busy} onClick={() => { void answer(true) }}>
          Ignore
        </button>
      </div>
      {error && <span className="uin-related-detail" role="alert" style={ERROR_TEXT}>{error}</span>}
    </div>
  )
}
