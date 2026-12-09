'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ProofreadDialog, type ProofreadPhase } from './ProofreadDialog'
import { applySuggestionsToHtml, applySuggestionsToSubject, htmlToProofreadText } from '@/modules/unified-inbox/lib/proofread-text'
import {
  MAX_PROOFREAD_CHARS,
  ProofreadAnswer,
  ProofreadAvailability,
  ProofreadSuggestionSchema,
  ProofreadWarningSchema,
  type ProofreadSuggestion,
  type ProofreadWarning,
} from '@/modules/unified-inbox/lib/proofread-schema'

// The spelling and grammar check in front of Send, for the composer.
//
// ONE RULE ABOVE THE REST: this can never be the reason an email does not go.
// Every way the check can go wrong - no checker installed, switched off, slow,
// erroring, answering nonsense, the request itself failing - ends at the same
// two doors: send it as it is, or go back to it. Nothing here touches the
// draft until somebody ticks something and presses Apply, and nothing here
// sends anything: it only decides when to call the composer's own send, which
// is unchanged and keeps its own double-press guard.
//
// On a site with no proofreader the availability answer is "no", fetched once
// when the composer first has an email to send, and `run` is then a plain call
// to what it was given - no modal, no wait.

/** The browser gives up a little after the server does, so a slow check is
 *  answered in the server's plain words rather than the browser's. */
const CHECK_TIMEOUT_MS = 25_000

/** A check that fails for a reason that might clear up on its own (the AI
 *  service busy or down, a timeout, the connection dropping, an answer that
 *  could not be read) is tried again by itself while the dialog stays open,
 *  with "Send anyway" there the whole time. These are the waits before each
 *  further go; when they run out it stops and offers a button instead, so a
 *  tab left open on the dialog does not ask the AI forever. */
const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 15_000, 15_000, 15_000]

/** Answers that another go would only repeat: the request was refused, the
 *  person is signed out, or the site has no checker. */
function worthRetrying(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

type Pending = {
  html: string
  proceed: (html: string) => void
  scheduling: boolean
  checkedText: string
  /** The subject that was sent to be checked, or null when it was not. */
  checkedSubject: string | null
}

export type SendProofread = {
  /** Checks, then calls `proceed` with the markup to send - the draft as it is,
   *  or with the ticked corrections in. Calls it straight away when there is
   *  nothing to check with. */
  run: (proceed: (html: string) => void, options?: { scheduling?: boolean }) => void
  dialog: ReactNode
  /** Whether the check's dialog is on screen, for a host that traps the keyboard
   *  itself and must stand aside while it is. */
  open: boolean
}

export function useSendProofread(options: {
  /** Whether this is an email going out: not a note, not a channel's reply. */
  enabled: boolean
  /** The draft's markup. */
  html: string
  subject: string | null
  /** The corrections went into the draft; put them in the box too. */
  onApplied: (html: string) => void
  /** How many files are attached, when the composer knows for certain. Left out
   *  when it cannot tell (a forward carries the original's files). */
  attachmentCount?: number
  attachmentNames?: string[]
  /** The subject can be seen and changed here, so it is checked too. */
  checkSubject?: boolean
  /** Corrections to the subject went in; put them in its box too. */
  onSubjectApplied?: (subject: string) => void
}): SendProofread {
  const { enabled, html, subject, onApplied, attachmentCount, attachmentNames, checkSubject, onSubjectApplied } = options
  const [available, setAvailable] = useState(false)
  const asked = useRef(false)

  // Once, and only when there is an email to send: a conversation on a chat
  // channel never asks. A failure is a "no", and is not retried - the cost of a
  // wrong "no" is a send with no check, which is exactly what sending was.
  useEffect(() => {
    if (!enabled || asked.current) return
    asked.current = true
    let alive = true
    void fetch('/api/m/unified-inbox/proofread', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        const parsed = ProofreadAvailability.safeParse(data)
        if (alive && parsed.success) setAvailable(parsed.data.available)
      })
      .catch(() => { /* No answer is no check. */ })
    return () => { alive = false }
  }, [enabled])

  const [phase, setPhase] = useState<ProofreadPhase | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set())
  const abort = useRef<AbortController | null>(null)
  // Which check is the live one, so an answer that lands after somebody has
  // gone back to editing is ignored rather than reopening a dialog.
  const generation = useRef(0)
  // Whether a check is already on screen. A ref, because two presses in the same
  // frame both see the state as it was before the first one.
  const checking = useRef(false)
  // The next automatic go after a failure, and the way to start a fresh run of
  // them by hand once the automatic ones have run out.
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const retryAgain = useRef<(() => void) | null>(null)

  const close = useCallback(() => {
    generation.current += 1
    if (retryTimer.current) clearTimeout(retryTimer.current)
    retryTimer.current = null
    retryAgain.current = null
    abort.current?.abort()
    abort.current = null
    checking.current = false
    setPhase(null)
    setPending(null)
    setTicked(new Set())
  }, [])

  // The page going away mid-check must not leave a request running.
  useEffect(() => () => {
    abort.current?.abort()
    if (retryTimer.current) clearTimeout(retryTimer.current)
  }, [])

  const run = useCallback((proceed: (html: string) => void, runOptions?: { scheduling?: boolean }) => {
    const checkedText = htmlToProofreadText(html).slice(0, MAX_PROOFREAD_CHARS)
    // A second press while the check is open is ignored, not queued.
    if (checking.current) return
    if (!enabled || !available || checkedText === '') {
      proceed(html)
      return
    }
    checking.current = true
    const mine = generation.current + 1
    generation.current = mine
    const sentSubject = subject?.trim() || null
    setPending({
      html,
      proceed,
      scheduling: runOptions?.scheduling === true,
      checkedText,
      checkedSubject: checkSubject === true ? sentSubject : null,
    })
    setPhase({ name: 'checking' })
    setTicked(new Set())

    const settle = (next: ProofreadPhase) => {
      if (generation.current !== mine) return
      setPhase(next)
      if (next.name === 'found') setTicked(new Set(next.suggestions.map((_, i) => i)))
    }

    const body = JSON.stringify({
      text: checkedText,
      subject: sentSubject,
      ...(attachmentCount !== undefined ? { attachmentCount, attachmentNames: attachmentNames?.slice(0, 100) } : {}),
      ...(checkSubject === true && sentSubject ? { checkSubject: true } : {}),
    })

    // One go at the check. `tries` counts this one. A failure worth another go
    // keeps the failed dialog up (Send anyway always on it) and books the next
    // go; close() cancels the booking along with everything else.
    const attempt = (tries: number) => {
      if (generation.current !== mine) return
      const controller = new AbortController()
      abort.current = controller
      const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)

      const fail = (message: string, retryable: boolean) => {
        if (generation.current !== mine) return
        const delay = retryable ? RETRY_DELAYS_MS[tries - 1] : undefined
        if (delay === undefined) {
          settle({ name: 'failed', message, tries, retrying: false, canRetry: retryable })
          return
        }
        settle({ name: 'failed', message, tries, retrying: true, canRetry: false })
        retryTimer.current = setTimeout(() => {
          retryTimer.current = null
          attempt(tries + 1)
        }, delay)
      }

      void (async () => {
        try {
          const response = await fetch('/api/m/unified-inbox/proofread', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            signal: controller.signal,
          })
          const data: unknown = await response.json().catch(() => null)
          if (!response.ok) {
            const message = data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
              ? (data as { error: string }).error
              : 'The check could not be done just now.'
            fail(message, worthRetrying(response.status))
            return
          }
          const parsed = ProofreadAnswer.safeParse(data)
          if (!parsed.success) {
            fail('The check came back in a form that could not be read.', true)
            return
          }
          const suggestions: ProofreadSuggestion[] = []
          for (const raw of parsed.data.suggestions) {
            const one = ProofreadSuggestionSchema.safeParse(raw)
            if (one.success) suggestions.push(one.data)
          }
          const warnings: ProofreadWarning[] = []
          for (const raw of parsed.data.warnings ?? []) {
            const one = ProofreadWarningSchema.safeParse(raw)
            if (one.success && !warnings.some((w) => w.kind === one.data.kind)) warnings.push(one.data)
          }
          if (suggestions.length === 0 && warnings.length === 0) {
            // Clean. Straight through, with no extra press. A warning is never
            // clean: somebody has to look at it before it goes.
            if (generation.current !== mine) return
            close()
            proceed(html)
            return
          }
          settle({ name: 'found', suggestions, warnings })
        } catch (err) {
          if (generation.current !== mine) return
          const timedOut = err instanceof DOMException && err.name === 'AbortError'
          fail(timedOut ? 'The check took too long.' : 'The site could not be reached to check it.', true)
        } finally {
          clearTimeout(timer)
        }
      })()
    }

    retryAgain.current = () => {
      if (generation.current !== mine) return
      settle({ name: 'checking' })
      attempt(1)
    }
    attempt(1)
  }, [attachmentCount, attachmentNames, available, checkSubject, close, enabled, html, subject])

  const dialog = useMemo(() => {
    const go = (nextHtml: string) => {
      const then = pending
      close()
      then?.proceed(nextHtml)
    }
    return (
      <ProofreadDialog
        phase={phase}
        scheduling={pending?.scheduling === true}
        ticked={ticked}
        previewOf={pending?.checkedText ?? ''}
        onToggle={(index) => setTicked((was) => {
          const next = new Set(was)
          if (next.has(index)) next.delete(index)
          else next.add(index)
          return next
        })}
        onBack={close}
        onRetry={() => retryAgain.current?.()}
        onSkip={() => { if (pending) go(pending.html) }}
        onAsWritten={() => { if (pending) go(pending.html) }}
        onApply={() => {
          if (!pending || phase?.name !== 'found') return
          const chosen = phase.suggestions.filter((_, i) => ticked.has(i))
          const { html: corrected } = applySuggestionsToHtml(pending.html, chosen)
          if (corrected !== pending.html) onApplied(corrected)
          if (pending.checkedSubject !== null) {
            const { subject: correctedSubject } = applySuggestionsToSubject(pending.checkedSubject, chosen)
            if (correctedSubject !== pending.checkedSubject) onSubjectApplied?.(correctedSubject)
          }
          go(corrected)
        }}
      />
    )
  }, [close, onApplied, onSubjectApplied, pending, phase, ticked])

  return { run, dialog, open: phase !== null }
}
