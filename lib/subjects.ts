// The subject a reply or forward goes out under. Nothing here touches the
// network or the page, so the send (lib/send.ts) and the Drafts and Scheduled
// lists (lib/drafts.ts) can share it and never disagree about what an email is
// called.

/** Re: on a reply, but only once however many times the conversation has
 *  turned around. */
export function replySubject(subject: string | null | undefined): string {
  const base = (subject ?? '').trim()
  if (!base) return 'Re: (no subject)'
  // Already an answer to an answer: leave it alone. Stacking "Re: Re: Re:" is
  // what clients that get this wrong look like.
  return /^re\s*:/i.test(base) ? base : `Re: ${base}`
}

export function forwardSubject(subject: string | null | undefined): string {
  const base = (subject ?? '').trim()
  if (!base) return 'Fwd: (no subject)'
  return /^fwd?\s*:/i.test(base) ? base : `Fwd: ${base}`
}
