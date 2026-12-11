import { describe, it, expect } from 'vitest'
import { isAddressSearch, isNameWord, searchPhoneDigits } from './search-shape'

describe('isAddressSearch', () => {
  it('takes a domain or any piece of an address as an address', () => {
    for (const q of ['acme.com', 'acme.co.uk', 'mail.acme.com', '@acme.co.uk', 'sales@', 'sales@acme', 'sales@acme.co.uk', '  acme.com  ']) {
      expect(isAddressSearch(q), q).toBe(true)
    }
  })

  it('leaves plain words, numbers and sentences to the word search', () => {
    for (const q of ['', 'acme', 'accounts', '3.5', 'PO-00025', 'acme.com invoice', 'v1.2', 'deskwell.']) {
      expect(isAddressSearch(q), q).toBe(false)
    }
  })
})

describe('isNameWord', () => {
  it('takes words of three or more letters and digits with a letter in them', () => {
    for (const w of ['acme', 'Garnett', 'abc', 'b2b', 'Zoë']) expect(isNameWord(w), w).toBe(true)
  })

  it('never takes a number, a short fragment or anything a regular expression could read', () => {
    for (const w of ['1076', 'jo', 'a', 'PO-00025', 'a.b', 'acme*', '(acme)', 'x|y', '']) {
      expect(isNameWord(w), w).toBe(false)
    }
  })
})

describe('searchPhoneDigits', () => {
  it('brings every way of writing a UK number to the same national digits', () => {
    for (const q of ['07700900123', '07700 900123', '+447700900123', '+44 7700 900123', '0044 7700 900123', '(07700) 900-123']) {
      expect(searchPhoneDigits(q), q).toBe('7700900123')
    }
  })

  it('keeps a foreign number whole and takes part of a number', () => {
    expect(searchPhoneDigits('+12025550123')).toBe('12025550123')
    expect(searchPhoneDigits('900123')).toBe('900123')
  })

  it('is not fooled by words, short numbers or a reference', () => {
    for (const q of ['acme', '2026', '12345', 'PO-00025', 'call 07700900123', '']) {
      expect(searchPhoneDigits(q), q).toBeNull()
    }
  })
})
