import { describe, expect, it } from 'vitest'
import {
  applySuggestionsToHtml,
  applySuggestionsToSubject,
  applySuggestionsToText,
  applyToSegments,
  decodeEntities,
  htmlToProofreadText,
} from './proofread-text'

const fix = (original: string, replacement: string) => ({ original, replacement, reason: 'Spelling', field: 'body' as const })

describe('htmlToProofreadText', () => {
  it('turns paragraphs and breaks into lines', () => {
    expect(htmlToProofreadText('<p>Hello</p><p>there<br>friend</p>')).toBe('Hello\nthere\nfriend')
  })

  it('leaves no gap where an inline tag sits in the middle of a word', () => {
    expect(htmlToProofreadText('<p>a mis<strong>spelt</strong> word</p>')).toBe('a misspelt word')
  })

  it('reads entities as the characters they stand for', () => {
    expect(htmlToProofreadText('<p>Fish &amp; chips&nbsp;&lt;3 &#39;ok&#39;</p>')).toBe("Fish & chips <3 'ok'")
  })

  it('leaves a product block out', () => {
    const slot = '<div class="uin-product-slot uin-block ref-1" contenteditable="false"><span class="uin-ps-words"><strong>Teh Chair</strong></span><span class="uin-block-off">&#10005;</span></div>'
    expect(htmlToProofreadText(`<p>Before</p>${slot}<p>After</p>`)).toBe('Before\nAfter')
  })

  it('collapses runs of blank lines and trims', () => {
    expect(htmlToProofreadText('<p>a</p><p></p><p></p><p></p><p>b</p>')).toBe('a\n\nb')
    expect(htmlToProofreadText('<p></p>')).toBe('')
  })
})

describe('decodeEntities', () => {
  it('leaves an unknown entity alone', () => {
    expect(decodeEntities('&bogus; &#x41;')).toBe('&bogus; A')
  })
})

describe('applySuggestionsToText', () => {
  it('applies one', () => {
    const out = applySuggestionsToText('I recieved it', [fix('recieved', 'received')])
    expect(out).toEqual({ text: 'I received it', applied: [true] })
  })

  it('applies several in document order whatever order they are given in', () => {
    const out = applySuggestionsToText('teh cat and teh dog', [fix('dog', 'dogs'), fix('cat', 'cats')])
    expect(out.text).toBe('teh cats and teh dogs')
  })

  it('gives two suggestions for the same words the first two places', () => {
    const out = applySuggestionsToText('teh one and teh two and teh three', [fix('teh', 'the'), fix('teh', 'the')])
    expect(out.text).toBe('the one and the two and teh three')
    expect(out.applied).toEqual([true, true])
  })

  it('does not let one suggestion overwrite words another has taken', () => {
    const out = applySuggestionsToText('see you tomorow morning', [fix('tomorow morning', 'tomorrow morning'), fix('tomorow', 'tomorrow')])
    expect(out.text).toBe('see you tomorrow morning')
    expect(out.applied).toEqual([true, false])
  })

  it('handles overlapping suggestions by keeping the earlier one', () => {
    const out = applySuggestionsToText('abcdef', [fix('abcd', 'WXYZ'), fix('cdef', 'QQQQ')])
    expect(out.text).toBe('WXYZef')
    expect(out.applied).toEqual([true, false])
  })

  it('skips a suggestion whose words are no longer there', () => {
    const out = applySuggestionsToText('All fine now', [fix('recieved', 'received')])
    expect(out).toEqual({ text: 'All fine now', applied: [false] })
  })

  it('prefers a whole word to a hit inside another word', () => {
    const out = applySuggestionsToText('more information form you', [fix('form', 'from')])
    expect(out.text).toBe('more information from you')
  })

  it('still takes a hit inside a word when it is the only one', () => {
    const out = applySuggestionsToText('goodbye', [fix('bye', 'by')])
    expect(out.text).toBe('goodby')
  })

  it('can delete and can insert', () => {
    expect(applySuggestionsToText('the the cat', [fix('the the', 'the')]).text).toBe('the cat')
    expect(applySuggestionsToText('a cat', [fix('a cat', 'a black cat')]).text).toBe('a black cat')
  })

  it('treats a replacement as literal text, not a pattern', () => {
    expect(applySuggestionsToText('cost x', [fix('x', '$&$1')]).text).toBe('cost $&$1')
  })

  it('ignores empty and no-op suggestions', () => {
    const out = applySuggestionsToText('same', [fix('', 'x'), fix('same', 'same')])
    expect(out).toEqual({ text: 'same', applied: [false, false] })
  })

  it('does nothing with nothing ticked', () => {
    expect(applySuggestionsToText('text', []).text).toBe('text')
  })
})

describe('applyToSegments', () => {
  it('searches the runs first to last', () => {
    const out = applyToSegments(['teh one', 'teh two'], [fix('teh', 'the')])
    expect(out.segments).toEqual(['the one', 'teh two'])
  })
})

describe('applySuggestionsToHtml', () => {
  it('changes the words and nothing else', () => {
    const html = '<p>I <em>recieved</em> it</p><p>Thanks</p>'
    const out = applySuggestionsToHtml(html, [fix('recieved', 'received')])
    expect(out.html).toBe('<p>I <em>received</em> it</p><p>Thanks</p>')
    expect(out.applied).toEqual([true])
  })

  it('returns untouched runs byte for byte, entities and all', () => {
    const html = '<p>Fish &amp; chips&nbsp;here</p><p>teh end</p>'
    const out = applySuggestionsToHtml(html, [fix('teh', 'the')])
    expect(out.html).toBe('<p>Fish &amp; chips&nbsp;here</p><p>the end</p>')
  })

  it('encodes a replacement that contains markup characters', () => {
    const out = applySuggestionsToHtml('<p>a and b</p>', [fix('and', '&')])
    expect(out.html).toBe('<p>a &amp; b</p>')
    const lt = applySuggestionsToHtml('<p>x y</p>', [fix('y', '<b>')])
    expect(lt.html).toBe('<p>x &lt;b&gt;</p>')
  })

  it('matches against the decoded text', () => {
    const out = applySuggestionsToHtml('<p>Tom &amp; Jerry hav fun</p>', [fix('Tom & Jerry hav', 'Tom & Jerry have')])
    expect(out.html).toBe('<p>Tom &amp; Jerry have fun</p>')
  })

  it('never touches a product block', () => {
    const slot = '<div class="uin-product-slot uin-block" contenteditable="false"><strong>Teh Chair</strong><span>&#10005;</span></div>'
    const html = `<p>teh chair</p>${slot}`
    const out = applySuggestionsToHtml(html, [fix('Teh', 'The'), fix('teh', 'the')])
    expect(out.html).toBe(`<p>the chair</p>${slot}`)
    expect(out.applied).toEqual([false, true])
  })

  it('does not apply a suggestion that straddles a tag', () => {
    const html = '<p>mis<strong>spelt</strong></p>'
    const out = applySuggestionsToHtml(html, [fix('misspelt', 'misspelled')])
    expect(out.html).toBe(html)
    expect(out.applied).toEqual([false])
  })

  it('never reaches into an attribute', () => {
    const html = '<p><a href="http://teh.example/teh">teh link</a></p>'
    const out = applySuggestionsToHtml(html, [fix('teh', 'the')])
    expect(out.html).toBe('<p><a href="http://teh.example/teh">the link</a></p>')
  })
})

describe('subject suggestions', () => {
  const sub = (original: string, replacement: string) => ({ original, replacement, reason: 'Spelling', field: 'subject' as const })

  it('applies only the subject ones to the subject', () => {
    const result = applySuggestionsToSubject('Your ordr is redy', [sub('ordr', 'order'), fix('redy', 'ready'), sub('redy', 'ready')])
    expect(result.subject).toBe('Your order is ready')
    expect(result.applied).toEqual([true, false, true])
  })

  it('leaves the subject alone when nothing is ticked for it', () => {
    expect(applySuggestionsToSubject('Hello', [fix('Hello', 'Hi')]).subject).toBe('Hello')
  })

  it('never lets a subject suggestion touch the writing', () => {
    const html = '<p>Your ordr</p>'
    expect(applySuggestionsToHtml(html, [sub('ordr', 'order')])).toEqual({ html, applied: [false] })
    expect(applySuggestionsToText('Your ordr', [sub('ordr', 'order')]).text).toBe('Your ordr')
  })
})
