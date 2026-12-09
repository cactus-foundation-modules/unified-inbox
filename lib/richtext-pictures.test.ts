import { describe, it, expect } from 'vitest'
import { sanitizeEmailHtml } from '@/lib/sanitize'
import { BLOCK_CLASS } from './richtext-blocks'
import {
  PICTURE_CLASS,
  PICTURE_DEFAULT_WIDTH,
  PICTURE_MAX_WIDTH,
  PICTURE_MIN_WIDTH,
  clampPictureWidth,
  isPictureType,
  pictureHtml,
  pictureSources,
} from './richtext-pictures'

describe('pictureHtml', () => {
  it('builds a block the box treats as one object', () => {
    const html = pictureHtml({ url: 'https://media.example.com/a.jpg', alt: 'Chair', width: 320 })
    expect(html).toContain(PICTURE_CLASS)
    expect(html).toContain(BLOCK_CLASS)
    expect(html).toContain('contenteditable="false"')
  })

  it('carries the width as an attribute AND a style, for Outlook and for everybody else', () => {
    const html = pictureHtml({ url: 'https://media.example.com/a.jpg', alt: 'Chair', width: 320 })
    expect(html).toContain('width="320"')
    expect(html).toContain('width:320px')
    expect(html).toContain('max-width:100%')
  })

  it('aligns with text-align on the wrapper, left unless told otherwise', () => {
    expect(pictureHtml({ url: 'u', alt: '', width: 100 })).toContain('text-align:left')
    expect(pictureHtml({ url: 'u', alt: '', width: 100, align: 'center' })).toContain('text-align:center')
    expect(pictureHtml({ url: 'u', alt: '', width: 100, align: 'right' })).toContain('text-align:right')
  })

  it('escapes the address and the words', () => {
    const html = pictureHtml({ url: 'https://x.test/a.jpg?"><script>', alt: '"a" <b>', width: 100 })
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&quot;')
  })

  it('survives the email sanitiser with its size and alignment, and loses only the editing marker', () => {
    // This is the gate every draft and every sent message goes through. If the
    // allow-list ever stopped keeping style or width, the photo would arrive at
    // whatever size it was taken at - so it is asserted here, not assumed.
    const html = pictureHtml({ url: 'https://media.example.com/a.jpg', alt: 'Chair', width: 320, align: 'center' })
    const clean = sanitizeEmailHtml(html)
    expect(clean).toContain('src="https://media.example.com/a.jpg"')
    expect(clean).toContain('width="320"')
    expect(clean).toContain('width:320px')
    expect(clean).toContain('text-align:center')
    expect(clean).toContain(PICTURE_CLASS)
    expect(clean).not.toContain('contenteditable')
  })
})

describe('clampPictureWidth', () => {
  it('keeps a width inside the limits', () => {
    expect(clampPictureWidth(10)).toBe(PICTURE_MIN_WIDTH)
    expect(clampPictureWidth(99999)).toBe(PICTURE_MAX_WIDTH)
    expect(clampPictureWidth(321.6)).toBe(322)
  })

  it('never stretches a photo past its own width', () => {
    expect(clampPictureWidth(PICTURE_DEFAULT_WIDTH, 200)).toBe(200)
    expect(clampPictureWidth(900, 640)).toBe(640)
  })

  it('lets a tiny photo stay tiny rather than forcing the minimum on it', () => {
    expect(clampPictureWidth(10, 30)).toBe(30)
  })

  it('falls back to the default for nonsense', () => {
    expect(clampPictureWidth(Number.NaN)).toBe(PICTURE_DEFAULT_WIDTH)
  })
})

describe('pictureSources', () => {
  it('lists every picture address, decoded, in order', () => {
    const html = '<div><img src="https://a.test/1.jpg?x=1&amp;y=2"></div><p>hi</p><img alt="" src=\'https://a.test/2.png\'>'
    expect(pictureSources(html)).toEqual(['https://a.test/1.jpg?x=1&y=2', 'https://a.test/2.png'])
  })

  it('is empty for nothing', () => {
    expect(pictureSources(null)).toEqual([])
    expect(pictureSources('<p>No pictures</p>')).toEqual([])
  })
})

describe('isPictureType', () => {
  it('takes the four kinds every inbox can draw', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'IMAGE/PNG']) {
      expect(isPictureType(type)).toBe(true)
    }
  })

  it('refuses SVG, HEIC and anything that is not a picture', () => {
    for (const type of ['image/svg+xml', 'image/heic', 'application/pdf', '', null]) {
      expect(isPictureType(type)).toBe(false)
    }
  })
})
