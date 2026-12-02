// A deterministic second opinion on "did they say they attached something?".
//
// The AI is asked the same question, but it may be an older version that does
// not know to, or it may simply not notice. This one is plain code, so an email
// that promises a file and carries none is caught every time, with or without
// a checker installed.
//
// It would rather miss one than cry wolf: a warning on every email that says
// "attached to the wall" teaches people to click through it.

const WORDS = [
  // attach-ed / ing / ment(s), enclos-ed / ing / ure, and the usual typos.
  'attach(?:ed|ing|ment|ments)',
  'att?atch?(?:ed|ing|ment|ments)',
  'attacment[s]?',
  'atach(?:ed|ing|ment|ments)',
  'enclos(?:ed|ing|ure|ures)',
].join('|')

const MENTION = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${WORDS})(?![\\p{L}\\p{N}_])`, 'giu')
const PLEASE_FIND = /\bplease\s+find\b(?!\s+(?:below|the\s+following|my\s+(?:reply|answer|response)|out|enclosed|attached))/i
const INCLUDED_A_FILE =
  /\b(?:i|we)(?:'ve|’ve|\s+have|'m|’m|\s+am|'re|’re|\s+are)\s+(?:also\s+)?(?:includ(?:ed|ing)|add(?:ed|ing))\s+(?:you\s+)?(?:a|an|the|my|our|some|your)?\s*(?:[\w-]+\s+){0,2}(?:files?|pdfs?|documents?|spreadsheets?|photos?|pictures?|images?|brochures?|invoices?|quotes?|quotations?|forms?|screenshots?|copy|copies)\b/i
const SEE_THE_FILE =
  /\bsee\s+(?:the\s+)?(?:pdf|file|document|spreadsheet|photo|photos|brochure|invoice|quote|quotation|screenshot)\b/i

/** The words a person wrote, without anything quoted from an earlier message. */
function ownWords(text: string): string {
  const cut = text.search(/^\s*(?:-{2,}\s*original message\s*-{2,}|on .{5,200} wrote:|from:\s.+\n\s*sent:\s)/im)
  const head = cut === -1 ? text : text.slice(0, cut)
  return head.split('\n').filter((line) => !/^\s*>/.test(line)).join('\n')
}

/** The words right before a match that turn it round: "no attachment", "not attached". */
function negatedBefore(before: string): boolean {
  return /(?:\bno|\bnot|\bwithout|\bnothing|\bnever|\bany|n't|n’t|\bunless)\s*$/i.test(before)
}

/** "attached to the wall" is not a file; "attached to this email" is. */
function otherSenseAfter(after: string): boolean {
  if (/^\s+to\s+(?:this|my|our|the|your)\s+(?:e-?mail|message|reply|enquiry|inquiry)\b/i.test(after)) return false
  return /^\s+(?:to|by|with|on)\b/i.test(after)
}

/**
 * Whether the text says a file is attached, enclosed or on its way with it.
 * Case-insensitive; British and American writing alike (the words are the same
 * in both). Quoted earlier messages are ignored.
 */
export function mentionsAttachment(text: string): boolean {
  const mine = ownWords(text)
  if (PLEASE_FIND.test(mine) || INCLUDED_A_FILE.test(mine) || SEE_THE_FILE.test(mine)) return true
  for (const match of mine.matchAll(MENTION)) {
    const at = match.index ?? 0
    const word = match[0].toLowerCase()
    if (negatedBefore(mine.slice(Math.max(0, at - 14), at))) continue
    if (/^(?:attached|att?atch?ed|atached)$/.test(word) && otherSenseAfter(mine.slice(at + word.length, at + word.length + 40))) continue
    return true
  }
  return false
}
