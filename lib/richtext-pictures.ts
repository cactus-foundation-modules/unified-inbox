import { BLOCK_CLASS } from './richtext-blocks'

// Photos in the writing itself, rather than clipped on as attachments.
//
// A picture is put in as a small wrapper round one <img>, and the wrapper is a
// BLOCK (see lib/richtext-blocks.ts) - one object, so Backspace takes the whole
// thing, the caret steps over it, and the box's existing care about lines above
// and below blocks applies to pictures without being written twice.
//
// WHAT LEAVES IS EMAIL MARKUP, not admin markup, and every choice below is made
// for the inbox it lands in rather than for this screen:
//
//   Alignment is `text-align` on the wrapper. A float wraps text in some inboxes
//   and in others drops the picture at the foot of the message; `margin: auto`
//   is ignored by the desktop Outlook that half of the trade still reads post
//   in. A paragraph aligned left, centre or right is understood everywhere.
//
//   Size is a `width` attribute in pixels, with the same figure in the style.
//   Outlook reads the attribute and nothing else; everybody else reads the
//   style; `max-width: 100%` lets a phone shrink a wide one to fit instead of
//   making the reader scroll sideways to see a chair.
//
//   The picture is HOSTED, not embedded: it lives in this site's own storage and
//   the message points at it, exactly as the product photos and the signature
//   logo already do. Some inboxes ask before showing pictures from anywhere; the
//   same inboxes ask about the logo, so nothing new is being asked of anybody.
//
// No React and no DOM until a function that takes an element is called, so the
// server may read the names and build the markup as happily as the browser.

/** On the wrapper. Whatever wears this is a picture somebody put in. */
export const PICTURE_CLASS = 'uin-pic'

export type PictureAlign = 'left' | 'center' | 'right'

/** The narrowest a picture may be dragged to: below this it stops being a
 *  picture and becomes a smudge. */
export const PICTURE_MIN_WIDTH = 48

/** The widest. Past this an email is wider than any reading pane it lands in,
 *  and it is only the max-width that stops it - better not to ask. */
export const PICTURE_MAX_WIDTH = 1000

/** How wide a picture goes in. Wide enough to see, narrow enough to leave the
 *  words around it the main event. Never wider than the picture itself. */
export const PICTURE_DEFAULT_WIDTH = 480

/** The four sizes offered by name. Pixels, because that is what Outlook reads. */
export const PICTURE_SIZES = [
  { id: 'small', label: 'Small', width: 160 },
  { id: 'medium', label: 'Medium', width: 320 },
  { id: 'large', label: 'Large', width: 480 },
  { id: 'wide', label: 'Wide', width: 640 },
] as const

/** What may go in as a picture. A list rather than `image/*`: an SVG is markup
 *  with script in it, and HEIC is a picture most inboxes cannot draw. */
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const

/** The largest photo that may be CHOSEN. It is shrunk before it goes anywhere
 *  (see preparePicture), so this is only the point past which a file is too
 *  big to be worth a browser decoding at all. */
export const PICTURE_MAX_BYTES = 20 * 1024 * 1024

/** The widest a photo is STORED at: twice the widest it may be shown, so it is
 *  still sharp on a high-density screen and no bigger than that. A photo
 *  straight off a phone is four thousand pixels and several megabytes, and
 *  every recipient fetches it every time they open the message. */
export const PICTURE_STORED_MAX_WIDTH = 2000

export function isPictureType(type: string | null | undefined): boolean {
  return !!type && (PICTURE_TYPES as readonly string[]).includes(type.toLowerCase())
}

/** Clamped to the limits above and to whole pixels. */
export function clampPictureWidth(width: number, natural?: number | null): number {
  const ceiling = natural && natural > 0 ? Math.min(PICTURE_MAX_WIDTH, natural) : PICTURE_MAX_WIDTH
  const floor = Math.min(PICTURE_MIN_WIDTH, ceiling)
  if (!Number.isFinite(width)) return Math.min(PICTURE_DEFAULT_WIDTH, ceiling)
  return Math.round(Math.max(floor, Math.min(ceiling, width)))
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function wrapperStyle(align: PictureAlign): string {
  return `text-align:${align};margin:8px 0`
}

function pictureStyle(width: number): string {
  return `width:${width}px;max-width:100%;height:auto;border:0;vertical-align:top`
}

/** The markup for one picture, ready to drop in where the caret is. */
export function pictureHtml(input: {
  url: string
  alt: string
  width: number
  align?: PictureAlign
}): string {
  const width = clampPictureWidth(input.width)
  const align = input.align ?? 'left'
  return (
    `<div class="${PICTURE_CLASS} ${BLOCK_CLASS}" contenteditable="false" style="${wrapperStyle(align)}">` +
    `<img src="${escapeAttr(input.url)}" alt="${escapeAttr(input.alt)}" width="${width}" style="${pictureStyle(width)}">` +
    '</div>'
  )
}

/** Every address a picture in this markup points at, in order. Used on the way
 *  out to say which uploads are now part of a sent message and must be kept. */
export function pictureSources(html: string | null | undefined): string[] {
  if (!html) return []
  const out: string[] = []
  for (const match of html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const src = (match[2] ?? match[3] ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim()
    if (src) out.push(src)
  }
  return out
}

// ---------------------------------------------------------------------------
// In the browser, on a picture already in the box
// ---------------------------------------------------------------------------

/** The picture's own <img>, or null for a wrapper somebody has emptied. */
export function pictureImage(wrapper: Element): HTMLImageElement | null {
  const img = wrapper.querySelector('img')
  return img instanceof HTMLImageElement ? img : null
}

export function pictureAlign(wrapper: HTMLElement): PictureAlign {
  const value = wrapper.style.textAlign
  return value === 'center' || value === 'right' ? value : 'left'
}

export function setPictureAlign(wrapper: HTMLElement, align: PictureAlign): void {
  wrapper.setAttribute('style', wrapperStyle(align))
}

/** The width it was given, which is not always the width it is drawn at: a
 *  narrow box shrinks a wide picture to fit, and the email keeps the figure. */
export function pictureWidth(wrapper: Element): number {
  const img = pictureImage(wrapper)
  const set = Number(img?.getAttribute('width'))
  if (Number.isFinite(set) && set > 0) return set
  return img?.naturalWidth || PICTURE_DEFAULT_WIDTH
}

export function setPictureWidth(wrapper: Element, width: number): number {
  const img = pictureImage(wrapper)
  if (!img) return width
  const clamped = clampPictureWidth(width, img.naturalWidth || null)
  img.setAttribute('width', String(clamped))
  img.removeAttribute('height')
  img.setAttribute('style', pictureStyle(clamped))
  return clamped
}

/**
 * Puts back what the draft store took off.
 *
 * A draft is cleaned on its way into the database with the same allow-list an
 * email goes out with, and `contenteditable` is not on it - rightly, since it
 * means nothing in an inbox. So a reopened draft's pictures come back as plain
 * markup the caret can wander into, and this makes them objects again.
 * Idempotent; nothing is reported for it, because nobody wrote it.
 */
export function settlePictures(box: HTMLElement): void {
  for (const wrapper of Array.from(box.querySelectorAll(`.${PICTURE_CLASS}`))) {
    if (wrapper.getAttribute('contenteditable') !== 'false') wrapper.setAttribute('contenteditable', 'false')
    if (!wrapper.classList.contains(BLOCK_CLASS)) wrapper.classList.add(BLOCK_CLASS)
  }
}

function decode(file: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img.naturalWidth > 0 ? img : null) }
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null) }
    img.src = url
  })
}

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/**
 * A chosen photo, made fit to send: no wider than PICTURE_STORED_MAX_WIDTH and
 * no bigger than `maxBytes` - which is the most the site's own upload route
 * takes in one piece. Photos never take the large-file side road attachments
 * use, because that road stores a file under a name no inbox will draw as a
 * picture.
 *
 * Shrunk in the browser, on a canvas, so the full-size original never leaves
 * the machine. A PNG stays a PNG (a screenshot's text would smudge as a JPEG)
 * unless that is still too big; a JPEG or WebP becomes a JPEG. A GIF is left
 * exactly as it is - a canvas keeps only the first frame of an animation - and
 * is refused if it is over the limit rather than quietly stilled.
 *
 * Null when the file cannot be decoded at all, or cannot be got under the
 * limit: a picture that would not have drawn in anybody's inbox either.
 */
export async function preparePicture(
  file: File,
  maxBytes: number,
): Promise<{ file: File; width: number } | { problem: 'unreadable' | 'too-big' }> {
  const img = await decode(file)
  if (!img) return { problem: 'unreadable' }
  const natural = img.naturalWidth
  const type = file.type.toLowerCase()
  if (natural <= PICTURE_STORED_MAX_WIDTH && file.size <= maxBytes) return { file, width: natural }
  if (type === 'image/gif') {
    return file.size <= maxBytes ? { file, width: natural } : { problem: 'too-big' }
  }

  const scale = Math.min(1, PICTURE_STORED_MAX_WIDTH / natural)
  const width = Math.max(1, Math.round(natural * scale))
  const height = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ink = canvas.getContext('2d')
  if (!ink) return { problem: 'unreadable' }
  // White under it, so a transparent picture turned JPEG gets a white ground
  // rather than black - the ground every email is read on.
  ink.fillStyle = '#ffffff'
  ink.fillRect(0, 0, width, height)
  ink.drawImage(img, 0, 0, width, height)

  const stem = file.name.replace(/\.[a-z0-9]+$/i, '') || 'photo'
  const attempts: Array<[string, number | undefined, string]> = type === 'image/png'
    ? [['image/png', undefined, 'png'], ['image/jpeg', 0.85, 'jpg'], ['image/jpeg', 0.7, 'jpg']]
    : [['image/jpeg', 0.85, 'jpg'], ['image/jpeg', 0.7, 'jpg']]
  for (const [outType, quality, extension] of attempts) {
    const blob = await encode(canvas, outType, quality)
    if (blob && blob.size <= maxBytes) {
      return { file: new File([blob], `${stem}.${extension}`, { type: outType }), width }
    }
  }
  return { problem: 'too-big' }
}
