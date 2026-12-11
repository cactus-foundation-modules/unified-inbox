// What kind of thing somebody typed into the inbox search box, decided without
// the database so the rules can be tested without one. The SQL each answer
// leads to is in db.ts (searchClause and the helpers round it).

/**
 * Whether what was typed looks like an address or a piece of one: a single
 * word with an @ in it ("sam@", "@acme.co.uk", "sam@acme.co.uk"), or a bare
 * domain ("acme.com", "acme.co.uk"). Those are matched as text against the
 * From, To and Cc lines, because the full-text index holds a whole address as
 * one word and cannot find part of it.
 *
 * A plain word is not an address search (see isNameWord for what happens to
 * it), and nor is a number with a point in it: "3.5" is a measurement, not a
 * domain.
 */
export function isAddressSearch(q: string): boolean {
  const value = q.trim()
  if (!value || /\s/.test(value)) return false
  if (value.includes('@')) return true
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}$/u.test(value)
}

/**
 * Whether one word of a search is worth matching against the START of a name
 * or a piece of an address, as well as against the text of the mail - so
 * "acme" finds everybody @acme.co.uk, and "garnett" finds the conversation
 * with K Garnett even when nobody ever wrote her name in a message.
 *
 * Letters and digits only (the word goes into a regular expression, and this
 * is what keeps it from being read as one), at least three characters (two
 * letters is the start of half the names in the address book), and at least
 * one letter: references and order numbers are never guessed at, and "1076"
 * should not turn up every address with those digits in it.
 */
export function isNameWord(word: string): boolean {
  return /^[\p{L}\p{N}]{3,40}$/u.test(word) && /\p{L}/u.test(word)
}

/**
 * The digits of a phone number typed into the search box, in the one form
 * every stored number is compared in, or null when what was typed is not a
 * phone number.
 *
 * Numbers are stored however they arrived: "+447700900123" off a text,
 * "07700900123" off a call or a contact card. Both come down to the national
 * number - "7700900123" - by dropping the punctuation, then an international
 * 00 or +, then the UK's 44 or the trunk 0 in front. The SQL side does exactly
 * the same to every stored number (phoneKeySql in db.ts), so the two always
 * meet. A number from abroad keeps its country code and still matches itself.
 *
 * At least six digits, so a year or a quantity is not taken for a number; part
 * of a number still finds it, since people remember the end of one.
 */
export function searchPhoneDigits(q: string): string | null {
  const value = q.trim()
  if (!/^\+?[\d\s().-]+$/.test(value)) return null
  const digits = value.replace(/\D/g, '')
  if (digits.length < 6) return null
  const key = digits.replace(/^(00)?(44|0)/, '')
  return key.length >= 6 ? key : null
}
