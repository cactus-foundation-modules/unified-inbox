import { describe, it, expect } from 'vitest'
import { identifyingTokens, MAX_RELATED_TOKENS } from './related-terms'

// The words the conversation picker looks for in every other conversation. The
// test that matters most is the one the feature was asked for: a request for a
// quote sent to a supplier has to propose the customer's postcode, their name
// and the product, and none of the ordinary words round them.

describe('identifyingTokens', () => {
  it('proposes the postcode, name and product of a supplier quote request', () => {
    const tokens = identifyingTokens([
      'Quote request for Patricia Enderby',
      'Hi Faye,\n\nPlease could you quote for two Orbit chairs (ORBIT01) delivered to '
        + 'our customer Patricia Enderby at Broadstairs, CT10 2XZ.\n\nThanks,\nChris',
    ])
    for (const wanted of ['CT10', '2XZ', 'ORBIT01', 'Patricia', 'Enderby', 'Broadstairs', 'Orbit', 'Faye']) {
      expect(tokens).toContain(wanted)
    }
    for (const unwanted of ['quote', 'customer', 'delivered', 'Please', 'Thanks', 'Quote', 'Hi']) {
      expect(tokens).not.toContain(unwanted)
    }
  })

  it('puts the letters-and-digits identifiers first', () => {
    const tokens = identifyingTokens(['Delivery to Mr Smith at Bloxwich, WS3 2XN on order DW000199'])
    expect(tokens.slice(0, 3)).toEqual(['WS3', '2XN', 'DW000199'])
  })

  it('leaves out the start of a sentence but keeps a name after Mr.', () => {
    const tokens = identifyingTokens(['Delivery is booked. Driver will call Mr. Hunt first.'])
    expect(tokens).not.toContain('Delivery')
    expect(tokens).not.toContain('Driver')
    expect(tokens).toContain('Hunt')
  })

  it('keeps the Capitalised words of an address block and a signature', () => {
    const tokens = identifyingTokens(['Kind regards,\nSteve Hunt\n12 Market Street\nGosfield\nHalstead\nCO9 1PE'])
    for (const wanted of ['Steve', 'Hunt', 'Market', 'Street', 'Gosfield', 'Halstead', 'CO9', '1PE']) {
      expect(tokens).toContain(wanted)
    }
  })

  it('ignores times, ordinals, days, months and short numbers', () => {
    const tokens = identifyingTokens([
      'Booked for Friday the 28th of September between 11am and 1pm, 2 boxes, 2026, £450',
    ])
    expect(tokens).toEqual([])
  })

  it('keeps long numbers such as phone and tracking numbers', () => {
    const tokens = identifyingTokens(['Call me on 07700 900123 about parcel 0000969745'])
    expect(tokens).toEqual(['07700', '900123', '0000969745'])
  })

  it('reads an address written in the text but not the people on the conversation', () => {
    const tokens = identifyingTokens(
      ['Forwarding from philo.marsh2005@gmail.com - please reply to Faye@DynamicOS.co.uk'],
      new Set(['faye@dynamicos.co.uk']),
    )
    expect(tokens).toContain('philo.marsh2005@gmail.com')
    expect(tokens).not.toContain('faye@dynamicos.co.uk')
    // Nor the halves of either address as words of their own.
    expect(tokens).not.toContain('marsh2005')
    expect(tokens).not.toContain('DynamicOS')
  })

  it('skips links, whose tracking codes look like identifiers', () => {
    const tokens = identifyingTokens(['Track it at https://track.example.com/a8f9c0d1e2?ref=X9Y8Z7 today'])
    expect(tokens).toEqual([])
  })

  it('treats a hyphenated name as one name rather than a new sentence', () => {
    expect(identifyingTokens(['our contact Anne Smith-Jones'])).toContain('Jones')
  })

  it('does not propose a word twice in two spellings', () => {
    expect(identifyingTokens(['ACME order', 'for Acme today'])).toEqual(['ACME'])
  })

  it('stops at the ceiling', () => {
    const many = Array.from({ length: MAX_RELATED_TOKENS + 50 }, (_, i) => `AB${i}`).join(' ')
    expect(identifyingTokens([many])).toHaveLength(MAX_RELATED_TOKENS)
  })
})
