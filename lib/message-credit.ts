// ---------------------------------------------------------------------------
// What the top of an outgoing message says about who it is from.
//
// Two questions the header used to answer with one name and one word. WHOSE
// message it is - the name it went out in - is not always who pressed Send: a
// colleague may send Sarah's draft out for her. And not everything we send is a
// reply: the first email of a conversation answers nobody.
//
// Pure, so both can be tested without a page.
// ---------------------------------------------------------------------------

const ON_BEHALF = 'on-behalf-'

/** The send token for a colleague's draft posted for them. Stable per draft, so
 *  a double press is one email - and readable afterwards, which is how a
 *  message that went before `signed_as_user_id` existed is still known to have
 *  been somebody else's. */
export function onBehalfKey(draftId: string): string {
  return `${ON_BEHALF}${draftId}`
}

export function isOnBehalfKey(key: string | null): boolean {
  return !!key?.startsWith(ON_BEHALF)
}

type CreditedMessage = {
  authorUserId: string | null
  signedAsUserId: string | null
  /** Sent through the button that posts a colleague's draft for them. */
  sentForColleague: boolean
}

export type MessageCredit = {
  /** Whose message it is, by name. Null when nobody here can be named. */
  from: string | null
  /** The line saying who pressed Send for them, when it was somebody else. */
  onBehalf: string | null
}

export function messageCredit(
  message: CreditedMessage,
  staffById: Record<string, string>,
): MessageCredit {
  const sender = message.authorUserId ? staffById[message.authorUserId] ?? null : null
  const signedId = message.signedAsUserId
  if (signedId && signedId !== message.authorUserId) {
    const from = staffById[signedId] ?? null
    if (from) return { from, onBehalf: sender ? `Sent by ${sender} on ${from}'s behalf` : null }
  }
  // Sent for a colleague before the inbox kept a note of which one, or for one
  // who has since left. Whoever pressed Send did not write it, so it is not
  // put in their name.
  if (message.sentForColleague && signedId !== message.authorUserId) {
    return { from: null, onBehalf: sender ? `Sent by ${sender} on a colleague's behalf` : null }
  }
  return { from: sender, onBehalf: null }
}

type AddressedMessage = {
  id: string
  direction: 'in' | 'out' | 'note'
  fromAddress: string | null
  replyTo: string | null
  toAddresses: string[]
  ccAddresses: string[]
}

/**
 * Which of a conversation's outgoing messages answered somebody.
 *
 * Only ones going to a person who had already written in: a first email, a
 * chaser to somebody who never answered, and a forward to a supplier are all
 * things we sent and none of them is a reply. A chat has no addresses to
 * compare, so there anything after the visitor's first message counts.
 *
 * `messages` oldest first, as listThreadMessages hands them over.
 */
export function repliedMessageIds(messages: readonly AddressedMessage[]): Set<string> {
  const replied = new Set<string>()
  const heardFrom = new Set<string>()
  let anybodyWrote = false
  for (const message of messages) {
    if (message.direction === 'in') {
      anybodyWrote = true
      for (const address of [message.fromAddress, message.replyTo]) {
        if (address) heardFrom.add(address.trim().toLowerCase())
      }
      continue
    }
    if (message.direction !== 'out') continue
    const recipients = [...message.toAddresses, ...message.ccAddresses]
    const answers = recipients.length === 0
      ? anybodyWrote
      : recipients.some((address) => heardFrom.has(address.trim().toLowerCase()))
    if (answers) replied.add(message.id)
  }
  return replied
}
