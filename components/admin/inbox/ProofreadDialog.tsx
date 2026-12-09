'use client'

import { useMemo } from 'react'
import { ConfirmDialog } from './ConfirmDialog'
import { applySuggestionsToText } from '@/modules/unified-inbox/lib/proofread-text'
import type { ProofreadSuggestion, ProofreadWarning } from '@/modules/unified-inbox/lib/proofread-schema'

// What stands between pressing Send on an email and the email going, when the
// site has something to check it with.
//
// It is the inbox's own confirm dialog with three different things in it, which
// is deliberate: the keyboard trap, Escape, the return of focus and the look all
// come for free and all match every other question the inbox asks. Escape and
// the cross mean "back to editing" in every one of its three states, and in
// none of them is the draft ever touched until somebody says so.

export type ProofreadPhase =
  | { name: 'checking' }
  | { name: 'found'; suggestions: ProofreadSuggestion[]; warnings: ProofreadWarning[] }
  | {
      name: 'failed'
      message: string
      /** How many goes there have been, this one included. */
      tries: number
      /** Another go is booked and will start by itself. */
      retrying: boolean
      /** The automatic goes ran out on a failure that might still clear up, so
       *  a "Try again" button is worth offering. */
      canRetry: boolean
    }

type Props = {
  /** Null while there is nothing to show. */
  phase: ProofreadPhase | null
  /** Which of the sends this is in front of, in words: the check is the same
   *  either way, but "Apply and send" would be a lie over a message that is
   *  only being set to go out later. */
  scheduling: boolean
  /** Which suggestions are ticked, by position. */
  ticked: ReadonlySet<number>
  onToggle: (index: number) => void
  onBack: () => void
  /** Start the check again by hand, once the automatic goes have run out. */
  onRetry: () => void
  /** Go on without looking: from the first state, or the failed one. */
  onSkip: () => void
  /** Go on with the draft exactly as it is. */
  onAsWritten: () => void
  /** Go on with the ticked ones applied. */
  onApply: () => void
  /** The draft's words, for the small preview of how it would read. */
  previewOf: string
}

export function ProofreadDialog({
  phase, scheduling, ticked, onToggle, onBack, onRetry, onSkip, onAsWritten, onApply, previewOf,
}: Props) {
  const suggestions = phase?.name === 'found' ? phase.suggestions : null
  const preview = useMemo(() => {
    if (!suggestions) return ''
    return applySuggestionsToText(previewOf, suggestions.filter((_, i) => ticked.has(i))).text
  }, [previewOf, suggestions, ticked])

  const go = scheduling ? 'send later' : 'send'
  const goCapital = scheduling ? 'Send later' : 'Send'

  if (!phase) return null

  if (phase.name === 'checking') {
    return (
      <ConfirmDialog
        open
        title="Checking spelling and grammar"
        body={(
          <p className="uin-proof-working" role="status">
            <span className="uin-proof-spinner" aria-hidden="true" />
            Having a quick read before it goes. This takes a few seconds.
          </p>
        )}
        confirmLabel={`${goCapital} without checking`}
        cancelLabel="Back to editing"
        // Where the keyboard starts: on the safe answer. Somebody who pressed
        // Send with the keyboard and then taps Return has not asked to skip it.
        initialFocus="[data-uin-cancel]"
        onConfirm={onSkip}
        onCancel={onBack}
      />
    )
  }

  if (phase.name === 'failed') {
    return (
      <ConfirmDialog
        open
        title={phase.retrying ? 'The check did not work, trying again' : 'The check did not work'}
        body={(
          <>
            <p>{phase.message}</p>
            {phase.retrying && (
              <p className="uin-proof-working" role="status">
                <span className="uin-proof-spinner" aria-hidden="true" />
                Having another go by itself{phase.tries > 1 ? ` (that was try ${phase.tries})` : ''}. No need to wait for it.
              </p>
            )}
            {!phase.retrying && phase.tries > 1 && (
              <p>It was tried {phase.tries} times and gave up.</p>
            )}
            <p>Nothing has been sent, and nothing you wrote has been changed. You can {go} it as it is, or go back and read it over yourself.</p>
          </>
        )}
        confirmLabel={`${goCapital} anyway`}
        cancelLabel="Back to editing"
        initialFocus="[data-uin-cancel]"
        other={phase.canRetry ? { label: 'Try again', onClick: onRetry } : undefined}
        onConfirm={onSkip}
        onCancel={onBack}
      />
    )
  }

  const count = phase.suggestions.length
  const chosen = ticked.size
  const warnings = (
    <>
      {phase.warnings.map((warning) => (
        <div key={warning.kind} className="alert alert-warning uin-proof-warning" role="alert">
          {warning.message}
        </div>
      ))}
    </>
  )

  // Only warnings: nothing to tick, so the two answers are the only two.
  if (count === 0) {
    return (
      <ConfirmDialog
        open
        title="Before it goes"
        body={(
          <>
            {warnings}
            <p>Nothing has been sent. You can {go} it as it is, or go back and sort it out first.</p>
          </>
        )}
        confirmLabel={`${goCapital} anyway`}
        cancelLabel="Back to editing"
        initialFocus="[data-uin-cancel]"
        onConfirm={onAsWritten}
        onCancel={onBack}
      />
    )
  }

  return (
    <ConfirmDialog
      open
      title={count === 1 ? 'One thing to look at' : `${count} things to look at`}
      body={(
        <>
          {warnings}
          <p>Nothing has been sent. Untick anything you want left exactly as you wrote it.</p>
          <ul className="uin-proof-list">
            {phase.suggestions.map((one, index) => (
              <li key={`${index}-${one.original}`}>
                <label className="uin-proof-item">
                  <input
                    type="checkbox"
                    checked={ticked.has(index)}
                    onChange={() => onToggle(index)}
                  />
                  <span className="uin-proof-change">
                    <span className="uin-proof-words">
                      {one.field === 'subject' && <span className="uin-proof-field">Subject</span>}
                      <del className="uin-proof-old">{one.original}</del>
                      {' '}
                      <ins className="uin-proof-new">{one.replacement === '' ? '(remove)' : one.replacement}</ins>
                    </span>
                    {one.reason && <span className="uin-proof-reason">{one.reason}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {chosen > 0 && preview !== '' && (
            <details className="uin-proof-preview">
              <summary>How it would read</summary>
              <p>{preview}</p>
            </details>
          )}
        </>
      )}
      confirmLabel={chosen === 0 ? `${goCapital} as written` : `Apply and ${go}`}
      cancelLabel="Back to editing"
      // The same place it started in the other two states. A different start
      // would make the dialog hand the keyboard back to Send and take it again
      // the moment the answer arrived.
      initialFocus="[data-uin-cancel]"
      other={chosen === 0 ? undefined : { label: `${goCapital} as written`, onClick: onAsWritten }}
      onConfirm={chosen === 0 ? onAsWritten : onApply}
      onCancel={onBack}
    />
  )
}
