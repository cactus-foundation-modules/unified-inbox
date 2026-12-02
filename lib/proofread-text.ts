import type { ProofreadSuggestion } from './proofread-schema'

// Putting a spelling and grammar check's answer back into what somebody typed.
//
// Pure, and in its own file, because this is the half worth testing: the check
// itself is a fetch, but "apply the ticked ones to the draft" is where a draft
// gets damaged if it is wrong. Two rules decide everything here.
//
//   1. The words that were CHECKED are the words that get CHANGED. The draft is
//      markup, and the check is handed only what a person would read in it - no
//      tags, and none of the product blocks the catalogue put in. A suggestion
//      is applied inside one run of text between two tags, so a correction can
//      never reach across a tag, eat a bit of markup or land inside a product
//      block. One that straddles a tag (half a word in bold) is simply not
//      applied, and says so.
//   2. Nothing is guessed. A suggestion whose `original` is no longer there -
//      the draft changed, or an earlier suggestion already took those very
//      words - is skipped rather than forced in somewhere else.

/** The class core's product block carries - see lib/products/slots.ts. */
const SLOT_CLASS = 'uin-product-slot'

const BLOCK_END = /^<\/(p|div|li|h[1-6]|blockquote|tr)\s*>$/i
const LINE_BREAK = /^<br\s*\/?>$/i

type Piece =
  | { kind: 'markup'; raw: string; skipped: boolean }
  | { kind: 'text'; raw: string; text: string; editable: boolean }

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Entities a rich text box writes, read back as the characters they stand for. */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole
      // A non-breaking space is a space to a proofreader, and to anything
      // written back it is one too.
      return code === 160 ? ' ' : String.fromCodePoint(code)
    }
    return NAMED[body.toLowerCase()] ?? whole
  })
}

/** Only the three characters that would be read as markup. Everything else a
 *  person typed is safe as itself. */
export function encodeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Splits markup into tags and the text between them, marking which text is
 *  somebody's writing and which is inside a product block or a style/script. */
function pieces(html: string): Piece[] {
  const out: Piece[] = []
  let skipDepth = 0
  let skipTag: string | null = null
  for (const part of html.split(/(<[^>]*>)/)) {
    if (part === '') continue
    if (part.startsWith('<') && part.endsWith('>')) {
      // Inside a product block, its own tags say nothing about the writing.
      out.push({ kind: 'markup', raw: part, skipped: skipTag !== null })
      const open = /^<([a-z][a-z0-9]*)\b/i.exec(part)
      const close = /^<\/([a-z][a-z0-9]*)\s*>$/i.exec(part)
      if (skipTag === null && open) {
        const name = open[1]!.toLowerCase()
        const isSlot = name === 'div' && new RegExp(`class\\s*=\\s*["'][^"']*\\b${SLOT_CLASS}\\b`, 'i').test(part)
        if (isSlot || name === 'style' || name === 'script') {
          skipTag = isSlot ? 'div' : name
          skipDepth = 1
        }
      } else if (skipTag !== null) {
        if (open && open[1]!.toLowerCase() === skipTag && !part.endsWith('/>')) skipDepth += 1
        else if (close && close[1]!.toLowerCase() === skipTag) {
          skipDepth -= 1
          if (skipDepth === 0) skipTag = null
        }
      }
      continue
    }
    out.push({ kind: 'text', raw: part, text: decodeEntities(part), editable: skipTag === null })
  }
  return out
}

/**
 * What a person would read in a draft, as plain text - the words that are sent
 * to be checked. Paragraphs and line breaks become new lines; inline tags
 * vanish without leaving a gap, so half a word in bold is still one word.
 * Product blocks are left out: a chair's name is not the writer's spelling.
 */
export function htmlToProofreadText(html: string): string {
  let text = ''
  for (const piece of pieces(html)) {
    if (piece.kind === 'text') {
      if (piece.editable) text += piece.text
    } else if (!piece.skipped && (LINE_BREAK.test(piece.raw) || BLOCK_END.test(piece.raw))) {
      text += '\n'
    }
  }
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

type Claim = { start: number; end: number; replacement: string }

function isWordChar(char: string | undefined): boolean {
  return !!char && /[\p{L}\p{N}_]/u.test(char)
}

/** The first place `needle` sits in `haystack` that no earlier suggestion has
 *  already claimed. A whole-word hit is preferred, so "form" -> "from" lands on
 *  the word and not inside "information" - but a hit inside a word is still
 *  better than leaving a ticked suggestion undone when it is the only one. */
function findFree(haystack: string, needle: string, claims: Claim[]): number {
  const free = (at: number) => !claims.some((c) => at < c.end && at + needle.length > c.start)
  let fallback = -1
  let from = 0
  for (;;) {
    const at = haystack.indexOf(needle, from)
    if (at === -1) return fallback
    if (free(at)) {
      const edgeOk =
        (!isWordChar(needle[0]) || !isWordChar(haystack[at - 1])) &&
        (!isWordChar(needle[needle.length - 1]) || !isWordChar(haystack[at + needle.length]))
      if (edgeOk) return at
      if (fallback === -1) fallback = at
    }
    from = at + 1
  }
}

export type Applied = {
  /** The new pieces of text, in the order they were given. */
  segments: string[]
  /** For each suggestion, in the order given: whether it was applied. */
  applied: boolean[]
}

/**
 * Applies suggestions to runs of text. Each suggestion, in order, takes the
 * first occurrence of its `original` that is not already spoken for - first run
 * first, left to right within it - so two suggestions for the same word fix the
 * word's first two appearances, and one suggestion cannot overwrite another's
 * words. A suggestion with nothing left to match is skipped.
 */
export function applyToSegments(segments: string[], suggestions: ProofreadSuggestion[]): Applied {
  const claims: Claim[][] = segments.map(() => [])
  const applied = suggestions.map((one) => {
    if (one.original === '' || one.original === one.replacement) return false
    // A subject correction belongs to the subject line, never to the writing.
    if (one.field === 'subject') return false
    for (let i = 0; i < segments.length; i += 1) {
      const at = findFree(segments[i]!, one.original, claims[i]!)
      if (at === -1) continue
      claims[i]!.push({ start: at, end: at + one.original.length, replacement: one.replacement })
      return true
    }
    return false
  })
  const next = segments.map((segment, i) => {
    let result = segment
    for (const claim of [...claims[i]!].sort((a, b) => b.start - a.start)) {
      result = result.slice(0, claim.start) + claim.replacement + result.slice(claim.end)
    }
    return result
  })
  return { segments: next, applied }
}

/** The same, for a plain piece of text - what the preview shows. */
export function applySuggestionsToText(text: string, suggestions: ProofreadSuggestion[]): { text: string; applied: boolean[] } {
  const result = applyToSegments([text], suggestions)
  return { text: result.segments[0] ?? text, applied: result.applied }
}

/**
 * Applies suggestions to the draft's markup. Only the writer's own text is
 * touched, one run at a time; every tag, every product block and every run
 * nothing changed in comes back byte for byte as it went in.
 */
export function applySuggestionsToHtml(html: string, suggestions: ProofreadSuggestion[]): { html: string; applied: boolean[] } {
  const all = pieces(html)
  const editable = all.filter((p): p is Extract<Piece, { kind: 'text' }> => p.kind === 'text' && p.editable)
  const result = applyToSegments(editable.map((p) => p.text), suggestions)
  let index = 0
  const out = all.map((piece) => {
    if (piece.kind === 'markup' || !piece.editable) return piece.raw
    const before = piece.text
    const after = result.segments[index]!
    index += 1
    return after === before ? piece.raw : encodeText(after)
  })
  return { html: out.join(''), applied: result.applied }
}

/**
 * Applies the suggestions meant for the subject line to the subject, which is
 * plain text rather than markup. Anything meant for the body is left alone.
 */
export function applySuggestionsToSubject(subject: string, suggestions: ProofreadSuggestion[]): { subject: string; applied: boolean[] } {
  const mine = suggestions.filter((one) => one.field === 'subject').map((one) => ({ ...one, field: 'body' as const }))
  const result = applySuggestionsToText(subject, mine)
  let index = 0
  // `applied` lines up with the suggestions as they were given.
  const applied = suggestions.map((one) => (one.field === 'subject' ? result.applied[index++] ?? false : false))
  return { subject: result.text, applied }
}
