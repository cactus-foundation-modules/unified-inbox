// The words in a conversation worth looking for in every other one.
//
// The question the attach picker answers for conversations is "which other
// conversation is this one about?" - the customer's first email behind a
// request for a quote sent to a supplier, say. What ties the two together is
// never the ordinary words: "please", "delivery" and "thanks" are in every
// email the site has. It is the identifying ones - the postcode, the customer's
// surname, the product code, the town, a phone number - and those have a shape
// that can be recognised without a dictionary:
//
//   - letters and digits together ("B29", "6BY", "DW000199", "ORBIT01");
//   - a long run of digits (a phone number, a tracking number);
//   - a word in capitals ("ACME");
//   - a Capitalised word in the middle of a sentence, where ordinary words are
//     written in lower case ("... from Patricia at Broadstairs ...");
//   - a Capitalised word on a short line, which is what an address block and a
//     signature are made of ("Broadstairs", "Steve Hunt");
//   - an email address written in the text rather than on the envelope.
//
// Lower-case words are left out altogether, and with them nearly all of the
// noise. A Capitalised word at the start of a sentence is left out too, since
// that is where "Please" and "Thanks" live.
//
// Nothing here decides what is RARE. That is a question about the site's whole
// mail and is answered in lib/related-threads.ts by asking the search index how
// many messages hold each word - "Birmingham" may be common on one site and
// unique on another. This file only proposes; the index disposes, the same
// division of labour lib/linking.ts uses for record references.
//
// No database, no imports, so the rules can be tested on their own.

/** Most words proposed for one conversation. Each costs one look in the search
 *  index, so this is the ceiling on what opening the picker can spend. */
export const MAX_RELATED_TOKENS = 200

/** How much of any one message is read. The identifying part of an email is
 *  near the top: what is further down is quoted history, a disclaimer, or the
 *  same signature again. */
export const MAX_RELATED_SCAN_CHARS = 4000

/** Longer than this and a run of letters and digits is a hash out of a
 *  tracking link rather than anything a person wrote. */
const MAX_TOKEN_LENGTH = 24

/** Capitalised and common in every inbox there is, so never worth a lookup -
 *  the days and months above all, which a busy site's dates are full of. The
 *  search index would throw most of these out as common anyway; the list is for
 *  the small site, where "Monday" may genuinely be in only a handful of
 *  messages and would otherwise tie unrelated conversations together. */
const NEVER = new Set([
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  // The header lines of a quoted reply, which are short lines and Capitalised.
  'from', 'sent', 'subject', 'date', 'fwd', 'cc', 'bcc',
  // Greetings and sign-offs, for the same reason.
  'dear', 'hello', 'thanks', 'thank', 'regards', 'kind', 'best', 'many', 'cheers',
  'sincerely', 'faithfully', 'please', 'morning', 'afternoon', 'evening',
])

/** A time or a date written as a number with letters on it - "1pm", "28th" -
 *  which has the shape of an identifier and identifies nothing. */
const NOT_AN_IDENTIFIER = /^(?:\d{1,2}(?:st|nd|rd|th|am|pm)|\d{1,3}x|x\d{1,3})$/i

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const URL = /\b(?:https?:\/\/|www\.)\S+/giu
const WORD = /[\p{L}\p{N}]+/gu

/** How a proposed word is ranked against the others when there are too many.
 *  Lower goes first. */
function priority(token: string): number {
  if (token.includes('@')) return 0
  if (/\p{N}/u.test(token)) return 1
  if (token === token.toUpperCase()) return 2
  return 3
}

/** Short words that end in a full stop without ending a sentence, so the name
 *  after "Mr." is still in the middle of one. */
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'st', 'no', 'ref', 'tel', 'mob', 'att', 'attn'])

/**
 * Whether the word at `index` in `text` starts a sentence: nothing before it on
 * its line but spaces, a full stop, question or exclamation mark, or colon just
 * before it, or a bullet or quote marker in front of it.
 */
function startsSentence(text: string, index: number): boolean {
  let i = index - 1
  while (i >= 0 && (text[i] === ' ' || text[i] === '\t')) i -= 1
  if (i < 0) return true
  const before = text[i]!
  if (before === '\n' || before === '\r') return true
  if (before === '.') {
    const word = /([\p{L}]+)$/u.exec(text.slice(Math.max(0, i - 8), i))?.[1]
    return !word || !ABBREVIATIONS.has(word.toLowerCase())
  }
  if ('!?:;'.includes(before)) return true
  // A bullet or a quoting mark is the start of a line in all but name - but
  // only with a space after it. "Smith-Jones" is one name, not a list.
  return i < index - 1 && '-*•>"“'.includes(before)
}

/** Whether the line holding `index` is a short one - an address line, a name
 *  under a sign-off - rather than a sentence. Three words at most: a subject
 *  line or a one-line message is a sentence, and starts with "Quote" or
 *  "Track" as often as with anybody's name. */
function onShortLine(text: string, index: number): boolean {
  const start = text.lastIndexOf('\n', index - 1) + 1
  const end = text.indexOf('\n', index)
  const line = text.slice(start, end === -1 ? undefined : end)
  return (line.match(WORD)?.length ?? 0) <= 3
}

/** Whether one word, where it sits, is worth looking for elsewhere. */
function isIdentifying(word: string, text: string, index: number): boolean {
  if (word.length > MAX_TOKEN_LENGTH) return false
  if (NEVER.has(word.toLowerCase())) return false
  const digits = /\p{N}/u.test(word)
  const letters = /\p{L}/u.test(word)
  if (digits && letters) return !NOT_AN_IDENTIFIER.test(word)
  // A year, a quantity, a price: too short to tell one customer from another.
  if (digits) return word.length >= 5
  if (word.length < 3) return false
  const first = word[0]!
  if (first === first.toLowerCase()) return false
  if (word === word.toUpperCase()) return true
  return !startsSentence(text, index) || onShortLine(text, index)
}

/**
 * The identifying words of a conversation, most telling first and at most
 * MAX_RELATED_TOKENS of them, each in the form it was first written.
 *
 * `texts` is the conversation - each message's subject and text, in any order.
 * `ignore` is the addresses of the people ON it, lower case: who a conversation
 * is with is not something it says, and every other conversation with them
 * would otherwise match on it. The site's own addresses need no such care - the
 * search index finds them in too many messages to count.
 */
export function identifyingTokens(texts: readonly string[], ignore: ReadonlySet<string> = new Set()): string[] {
  const seen = new Map<string, { token: string; order: number }>()
  let order = 0
  const keep = (token: string) => {
    const key = token.toLowerCase()
    if (seen.has(key)) return
    seen.set(key, { token, order: order++ })
  }

  for (const raw of texts) {
    let text = raw.slice(0, MAX_RELATED_SCAN_CHARS)
    // Addresses first, and taken out of the text once read, so their halves
    // are not proposed again as words of their own.
    text = text.replace(EMAIL, (address) => {
      const lower = address.toLowerCase()
      if (!ignore.has(lower)) keep(lower)
      return ' '
    })
    // A link is a hash and a tracking code with letters and digits all through
    // it, which is exactly the shape of an identifier and none of the substance.
    text = text.replace(URL, ' ')
    for (const match of text.matchAll(WORD)) {
      if (isIdentifying(match[0], text, match.index)) keep(match[0])
    }
  }

  return [...seen.values()]
    .sort((a, b) => priority(a.token) - priority(b.token) || a.order - b.order)
    .slice(0, MAX_RELATED_TOKENS)
    .map((entry) => entry.token)
}
