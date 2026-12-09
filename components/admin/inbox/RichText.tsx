'use client'

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react'
import { BLOCK_ACT_CLASS, BLOCK_CLASS, BLOCK_OFF_CLASS, keepOutOfBlocks, openUpAround } from '@/modules/unified-inbox/lib/richtext-blocks'
import {
  anchorAtCaret, linkifyEditable, openableHref, type LinkifyMode,
} from '@/modules/unified-inbox/lib/richtext-links'
import { isSingleAddress } from '@/modules/unified-inbox/lib/products/address'
import {
  PICTURE_DEFAULT_WIDTH, PICTURE_MAX_BYTES, PICTURE_TYPES, clampPictureWidth, isPictureType,
  pictureHtml, preparePicture, settlePictures,
} from '@/modules/unified-inbox/lib/richtext-pictures'
import { MAX_SERVER_UPLOAD_BYTES, describeBytes } from '@/modules/unified-inbox/lib/uploads'
import { LinkIcon, ListIcon, NumberedListIcon, PaletteIcon, PictureIcon } from './icons'
import { PictureControls, usePicturePick } from './RichTextPictures'
import { useBlockSeams } from './useBlockSeams'

// The writing box, with enough formatting to write an email in and no more.
//
// Bold, italic, a colour, a link and the two kinds of list. That is the whole
// list, and it is short on purpose: everything past it - typefaces, sizes,
// alignment, tables - is a way to make an email look like it was assembled
// rather than written, and half of it is rendered differently by every inbox it
// lands in anyway.
//
// It is a contentEditable box driven by document.execCommand. That API is
// deprecated and every browser still implements it, which is the entire reason:
// the alternative is a third-party editor, and a page builder's worth of
// dependency for six buttons is not a trade worth making. What it produces is
// the markup email has always been made of - <b>, <i>, <a>, <ul>, <ol>, and a
// span with a colour on it - and every one of those survives core's email
// sanitiser, which is what the message is put through on the way out.
//
// THE BOX AND ITS BUTTONS ARE TWO COMPONENTS, in one provider. They used to be
// one, with the buttons stuck above the words - which is where a mail program
// put them in 1998 and is not where this composer wants them: everything you
// can do to a message now lives on the one strip along the bottom, beside the
// paperclip. So the provider holds the box and the commands, RichTextBox draws
// the words, and RichTextTools draws the buttons wherever the composer puts
// them. Nothing about the commands changed in the move.
//
// Three decisions worth writing down:
//
//   The box is uncontrolled. Writing `value` back into it on every keystroke
//   would put the caret at the start of the line on every keystroke, which is
//   the classic way to make a contentEditable box unusable. It is written into
//   only when what it is holding is not what it was handed - opening a draft,
//   or being emptied after a send.
//
//   The buttons refuse the mouse-down rather than the click. A press anywhere
//   else on the page takes the selection with it, and a Bold button that has
//   just destroyed the selection it was meant to embolden does nothing at all.
//
//   Paste arrives as text. What comes off the clipboard is arbitrary markup
//   from arbitrary places, and pasting a web page into a reply brings its
//   layout, its fonts and its tracking pixels with it. The words are what
//   somebody meant to paste.
//
//   ...unless what is on the clipboard is a PHOTO and nothing else - a
//   screenshot, a picture copied out of another program. That goes up to the
//   site's storage and in where the caret is, the same as one chosen with the
//   picture button. Photos are the one thing past the original six buttons,
//   and they earned it: "here is what it looks like" is half of what gets
//   written to a customer. See lib/richtext-pictures.ts for how one is built
//   so that it survives the inboxes it lands in.

/** What a colour swatch actually writes into the message.
 *
 *  Real colours rather than the admin's own tokens, and deliberately: this is
 *  the CONTENT of an email, read in somebody else's inbox, where a CSS variable
 *  from this site's stylesheet means nothing at all. The admin chrome around
 *  the box is tokens as usual. */
const INK = [
  { id: 'black', label: 'Black', value: '#000000' },
  { id: 'grey', label: 'Grey', value: '#5b6472' },
  { id: 'red', label: 'Red', value: '#b3261e' },
  { id: 'amber', label: 'Amber', value: '#a15c00' },
  { id: 'green', label: 'Green', value: '#1b6b3a' },
  { id: 'blue', label: 'Blue', value: '#1a4fbf' },
  { id: 'purple', label: 'Purple', value: '#6b3fa0' },
]

/** What a browser leaves behind in a box somebody has cleared out. Matched so
 *  an empty box reads as empty everywhere else - the Send button, the draft
 *  guard, the "there is nothing to save yet" refusal. */
function isEmptyMarkup(html: string): boolean {
  return html
    .replace(/<br\s*\/?>/gi, '')
    .replace(/<div>\s*<\/div>/gi, '')
    .replace(/<p>\s*<\/p>/gi, '')
    .replace(/&nbsp;/gi, '')
    .trim().length === 0
}

/** Only what an email may usefully link to. `javascript:` is refused by the
 *  sanitiser on the way out as well; this is so somebody is told rather than
 *  finding a link that quietly did not survive. */
function tidyUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (/^(https?:\/\/|mailto:|tel:)/i.test(value)) return value
  // The commonest thing anybody types: a bare address with no scheme on it.
  if (/^[\w.-]+\.[a-z]{2,}(\/|$|\?|#)/i.test(value)) return `https://${value}`
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`
  return null
}

// Only functions and plain values cross this line. The box and the remembered
// selection are refs, and a ref handed out of a hook is a thing another
// component can quietly write to - so the two that need writing to are wrapped
// in the small operations that do it, and they stay where they were made.
type RichTextValue = {
  id: string
  attach: (el: HTMLDivElement | null) => void
  emit: () => void
  exec: (command: string, argument?: string, withCss?: boolean) => void
  /** Where the caret is now, kept for after the link box has taken the focus
   *  away. A link applied to a selection the browser has since forgotten goes
   *  nowhere. */
  rememberSelection: () => void
  /** Put the caret back where it was, and say whether anything is selected. */
  restoreSelection: () => boolean
  /** Drop a block of markup in where the caret was. */
  insertHtml: (html: string) => void
  /** Turn the bare web addresses in the box into links - see
   *  lib/richtext-links.ts for which ones, and when. */
  linkify: (mode: LinkifyMode) => void
  /** What a pasted web address should become instead of words, or null to keep
   *  it as words - see Props. Absent where nothing is offered. */
  pasteAddress?: (url: string) => Promise<string | null>
  /** Who answers a control inside a block - see Props. */
  blockAction?: (action: BlockAction) => void
  /** Put photos in where the caret was. Absent where photos are not offered -
   *  a note, or a channel that takes words. */
  addPictures?: (files: File[]) => void
  /** What the box has to say about photos going in: how far along, or what
   *  went wrong. */
  pictureNote: PictureNote | null
  clearPictureNote: () => void
  placeholder: string
  label: string
}

/** A line under the box about photos on their way in. */
type PictureNote = { tone: 'busy' | 'problem'; text: string }

/** The words a picture is described with to somebody who cannot see it, made
 *  out of its filename. A pasted screenshot is called "image.png" by every
 *  browser there is, which describes nothing, so that one is just a photo. */
function altFor(filename: string): string {
  const stem = filename.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!stem || /^(image|img|photo|picture|screenshot)\s*\d*$/i.test(stem)) return 'Photo'
  return stem.slice(0, 120)
}

/** What something outside the provider can ask the box to do. Handed out
 *  through a ref rather than context because the composer DRAWS the provider -
 *  it is above it, not inside it, so it cannot read the context it supplies. */
export type RichTextHandle = { insertHtml: (html: string) => void }

const RichTextContext = createContext<RichTextValue | null>(null)

function useRichText(): RichTextValue {
  const value = useContext(RichTextContext)
  if (!value) throw new Error('Used outside a RichText')
  return value
}

type Props = {
  id: string
  /** The markup in the box. Written into it only when it is not already what
   *  the box is holding - see the note above about carets. */
  value: string
  onChange: (html: string) => void
  placeholder: string
  /** Named by something else on the screen, because the label above the box is
   *  the one the rest of the form uses. */
  label: string
  /** Filled in with the box's handle while it is on the screen, for whatever
   *  drew the provider - the catalogue picker, which puts a product where the
   *  caret is. */
  handleRef?: { current: RichTextHandle | null }
  /** Asked about a paste that is one web address and nothing else: markup to
   *  drop in instead - a product block, today - or null for the address as
   *  words, which is what every other paste gets. The box has no idea what a
   *  product is; whatever drew it does. */
  onPasteAddress?: (url: string) => Promise<string | null>
  /** Puts one photo in storage and says where it lives: the address the
   *  picture in the message will point at. Throws with a sentence somebody can
   *  act on when it cannot. Absent where photos are not offered - a note, which
   *  goes nowhere, and a channel that only carries words - which takes the
   *  button off the strip and leaves a pasted photo as nothing at all. */
  onUploadPicture?: (file: File) => Promise<string>
  /** A control inside a block was pressed - one wearing BLOCK_ACT_CLASS, with
   *  its `data-act` as the action. The box has no idea what it means, so it
   *  hands over the block and the control; whoever answers may rewrite the
   *  block in place and must call `changed` when it has, so the edit is kept. */
  onBlockAction?: (action: BlockAction) => void
  /** The box and the buttons, in whatever order the composer wants them. */
  children: ReactNode
}

/** What a press on a control inside a block hands to whoever drew the box. */
export type BlockAction = {
  /** The control's `data-act`. */
  act: string
  /** The block it sits in. */
  block: HTMLElement
  /** The control itself, for drawing something beside it. */
  control: HTMLElement
  /** Call after rewriting the block, so the box reports the new markup. */
  changed: () => void
}

/** Holds the writing box and the commands that act on it. Draw a RichTextBox
 *  inside it for the words, and a RichTextTools wherever the buttons belong. */
export function RichText({
  id, value, onChange, placeholder, label, handleRef, onPasteAddress, onBlockAction, onUploadPicture,
  children,
}: Props) {
  const box = useRef<HTMLDivElement | null>(null)
  /** Where the caret was when the link box was opened. */
  const savedRange = useRef<Range | null>(null)

  const attach = useCallback((el: HTMLDivElement | null) => { box.current = el }, [])

  const emit = useCallback(() => {
    const el = box.current
    if (!el) return
    const html = el.innerHTML
    onChange(isEmptyMarkup(html) ? '' : html)
  }, [onChange])

  /** One formatting command, applied to whatever is selected.
   *
   *  `styleWithCSS` is set per command rather than once: off, bold and italic
   *  are <b> and <i>, which is what an email is made of and what every inbox
   *  renders; on, a colour is a span with a style on it rather than a <font>
   *  tag from 1997. Both survive the sanitiser; the pair of them is what an
   *  email client would have produced. */
  const exec = useCallback((command: string, argument?: string, withCss = false) => {
    const el = box.current
    if (!el) return
    el.focus()
    try {
      document.execCommand('styleWithCSS', false, withCss ? 'true' : 'false')
      document.execCommand(command, false, argument)
    } catch {
      // A browser that has finally taken execCommand away leaves the writing
      // untouched and the button doing nothing, which is the right way for a
      // formatting button to fail: nothing is lost and the words are still
      // there. Everything this module sends works as plain text.
    }
    emit()
  }, [emit])

  const rememberSelection = useCallback(() => {
    const selection = window.getSelection()
    savedRange.current = selection && selection.rangeCount > 0
      ? selection.getRangeAt(0).cloneRange()
      : null
  }, [])

  const restoreSelection = useCallback(() => {
    const el = box.current
    const range = savedRange.current
    if (el && range) {
      el.focus()
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    const selection = window.getSelection()
    return !!selection && !selection.isCollapsed
  }, [])

  /**
   * A block of markup, dropped in where the caret was.
   *
   * "Where the caret was" is the whole difficulty: whatever asked for this took
   * the focus off the box to ask - a dialog, a menu - so the browser's own idea
   * of the selection is somewhere else by now. The remembered range is used when
   * it is genuinely inside this box, and the end of the writing otherwise, which
   * is where somebody who has not put a caret anywhere means.
   *
   * openUpAround gives a block at the very end of the box a line to type on, and
   * nothing is added between blocks: a spacer after every product is the gap
   * that used to sit between them.
   */
  const insertHtml = useCallback((html: string) => {
    const el = box.current
    if (!el) return
    el.focus()
    const selection = window.getSelection()
    const saved = savedRange.current
    if (selection) {
      const range = saved && el.contains(saved.commonAncestorContainer)
        ? saved
        : (() => {
          const end = document.createRange()
          end.selectNodeContents(el)
          end.collapse(false)
          return end
        })()
      // Never into another block: a caret left at the end of the last product
      // would put the next one inside it, side by side instead of underneath.
      keepOutOfBlocks(el, range)
      selection.removeAllRanges()
      selection.addRange(range)
    }
    try {
      document.execCommand('styleWithCSS', false, 'false')
      document.execCommand('insertHTML', false, html)
    } catch {
      // Same failure the formatting buttons are written to survive: nothing is
      // lost, and the block goes on the end rather than nowhere at all.
      el.insertAdjacentHTML('beforeend', html)
    }
    openUpAround(el)
    rememberSelection()
    emit()
  }, [emit, rememberSelection])

  const linkify = useCallback((mode: LinkifyMode) => {
    const el = box.current
    if (el) linkifyEditable(el, mode)
  }, [])

  const [pictureNote, setPictureNote] = useState<PictureNote | null>(null)
  const clearPictureNote = useCallback(() => setPictureNote(null), [])

  /**
   * Photos, up to storage one at a time and into the writing as each arrives.
   *
   * Where they land is the caret as it was when they were asked for - the
   * caller remembers it first - and each one moves that point on past itself,
   * so three pasted at once read top to bottom in the order they were chosen.
   * One at a time rather than all at once so they cannot arrive out of order.
   *
   * Nothing is checked that the uploads route will not check again: the type
   * and size are asked here so the sentence is immediate, not because the
   * browser's word is taken for either.
   */
  const addPictures = useCallback((files: File[]) => {
    if (!onUploadPicture) return
    const pictures = files.filter((file) => isPictureType(file.type))
    const problems: string[] = []
    if (pictures.length < files.length) {
      problems.push('Only photos go in the writing - PNG, JPEG, GIF or WebP. Use the paperclip for anything else.')
    }
    void (async () => {
      for (const [index, file] of pictures.entries()) {
        if (file.size > PICTURE_MAX_BYTES) {
          problems.push(
            `"${file.name}" is ${describeBytes(file.size)}. Photos in the writing can be up to ${describeBytes(PICTURE_MAX_BYTES)} - attach it with the paperclip instead.`,
          )
          continue
        }
        setPictureNote({
          tone: 'busy',
          text: pictures.length > 1 ? `Putting photo ${index + 1} of ${pictures.length} in...` : 'Putting the photo in...',
        })
        const ready = await preparePicture(file, MAX_SERVER_UPLOAD_BYTES)
        if ('problem' in ready) {
          problems.push(ready.problem === 'too-big'
            ? `"${file.name}" is too big to go in the writing even shrunk down. Attach it with the paperclip instead.`
            : `"${file.name}" could not be read as a picture, so it has not gone in.`)
          continue
        }
        try {
          const url = await onUploadPicture(ready.file)
          insertHtml(pictureHtml({
            url,
            alt: altFor(file.name),
            width: clampPictureWidth(PICTURE_DEFAULT_WIDTH, ready.width),
          }))
        } catch (err) {
          problems.push(err instanceof Error && err.message ? err.message : `"${file.name}" could not be put in. Try again in a moment.`)
        }
      }
      setPictureNote(problems.length > 0 ? { tone: 'problem', text: problems.join(' ') } : null)
    })()
  }, [insertHtml, onUploadPicture])

  // Handed out while the box is on the screen and taken back when it goes, so
  // nothing can write into a box that has been unmounted.
  useEffect(() => {
    if (!handleRef) return
    handleRef.current = { insertHtml }
    return () => { handleRef.current = null }
  }, [handleRef, insertHtml])

  // Only when they differ. Every keystroke already put its own markup in the
  // box, and writing it back would move the caret to the front of it. Here
  // rather than in RichTextBox because this is where the box's ref is made -
  // the box is drawn by a child, but nothing outside this component writes to
  // it.
  useEffect(() => {
    const el = box.current
    if (!el) return
    if (el.innerHTML === value) return
    // An empty box is genuinely empty, so the placeholder underneath shows.
    el.innerHTML = value
    // A draft saved before the box linked addresses as they were typed opens
    // with them linked, so what is on the screen is what will be sent. Not
    // emitted, for the same reason as the line breaks below: nobody wrote it,
    // and the send path links the saved copy on its way out regardless.
    linkifyEditable(el, 'all')
    // A reopened draft's photos lost their "one object" marking on the way
    // into the database - see settlePictures. Not emitted, like the rest.
    settlePictures(el)
    // A draft written elsewhere - or migrated, with its products run onto the
    // end - arrives with its blocks shoulder to shoulder. Nothing is emitted
    // for this: the line breaks are somewhere to put a caret, not something
    // anybody wrote, and the first keystroke reports them anyway.
    openUpAround(el)
  }, [value])

  const api = useMemo<RichTextValue>(
    () => ({
      id, attach, emit, exec, rememberSelection, restoreSelection, insertHtml, linkify,
      pasteAddress: onPasteAddress, blockAction: onBlockAction,
      addPictures: onUploadPicture ? addPictures : undefined, pictureNote, clearPictureNote,
      placeholder, label,
    }),
    [
      addPictures, attach, clearPictureNote, emit, exec, id, insertHtml, label, linkify, onBlockAction,
      onPasteAddress, onUploadPicture, pictureNote, placeholder, rememberSelection, restoreSelection,
    ],
  )

  return <RichTextContext.Provider value={api}>{children}</RichTextContext.Provider>
}

/** The link bubble's widest, and the least room it is given before it is
 *  pulled back from the right-hand edge - enough for "Open link" and the start
 *  of an address. Pixels, because they are compared with measured ones. */
const BUBBLE_WIDEST = 416
const BUBBLE_ROOM = 280

/** The words themselves. */
export function RichTextBox() {
  const {
    id, attach, emit, exec, rememberSelection, restoreSelection, insertHtml, linkify, pasteAddress,
    blockAction, addPictures, pictureNote, clearPictureNote, placeholder, label,
  } = useRichText()
  /** The link the caret is in, when it is in one, and where to draw the
   *  bubble for it. A link in an editable box cannot be followed by pressing
   *  it - the press puts the caret there, which is what a writing box is for -
   *  so pressing one opens a bubble just under it that says where it goes and
   *  is the way to go there. The same bubble every mail program's composer
   *  draws. It used to be a line under the whole box, which is somewhere
   *  nobody looks while they are looking at the link they have just pressed. */
  const [here, setHere] = useState<
    { href: string; top: number; left: number; maxWidth: number } | null
  >(null)
  /** The box itself, for the seams between products - see useBlockSeams. State
   *  rather than a ref so the listeners go on once the box is there. */
  const [boxEl, setBoxEl] = useState<HTMLDivElement | null>(null)
  const attachBox = useCallback((el: HTMLDivElement | null) => {
    attach(el)
    setBoxEl(el)
  }, [attach])
  const seam = useBlockSeams(boxEl, emit)
  /** The photo somebody has pressed, with its handles and its strip of sizes. */
  const pick = usePicturePick(boxEl, emit)
  const notice = useCallback((el: HTMLElement) => {
    const anchor = anchorAtCaret(el)
    const href = openableHref(anchor?.getAttribute('href') ?? null)
    const frame = el.parentElement
    if (!anchor || !href || !frame) { setHere(null); return }
    // Measured against the wrapper the bubble is positioned in. The link's
    // first line rather than its whole box, so a long address that wraps gets
    // its bubble under where it starts rather than under its far end.
    const at = anchor.getClientRects()[0] ?? anchor.getBoundingClientRect()
    const home = frame.getBoundingClientRect()
    // Kept inside the box: a link near the right-hand edge gets its bubble
    // pulled back left rather than hanging off the side of the composer.
    const left = Math.max(0, Math.min(at.left - home.left, home.width - BUBBLE_ROOM))
    setHere({
      href,
      top: at.bottom - home.top + 4,
      left,
      maxWidth: Math.min(BUBBLE_WIDEST, home.width - left),
    })
  }, [])

  /** The little cross on a block - a product, today - takes the whole block
   *  out. The box has no idea what it removed, which is the point: a block is
   *  whatever wears the class, and the thing that put it there decides what
   *  goes in it. */
  const onClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element | null
    // Cmd- or ctrl-click follows a link, the way it does in every other
    // editor: the fingers that know it expect it, and the plain click is the
    // caret's.
    const anchor = target?.closest?.('a')
    if (anchor && (event.metaKey || event.ctrlKey) && event.currentTarget.contains(anchor)) {
      event.preventDefault()
      const href = openableHref(anchor.getAttribute('href'))
      if (href) window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    notice(event.currentTarget)
    // A press on a photo picks it: its sizes, its alignment and its corner
    // handle come up round it. A press anywhere else puts them away.
    if (pick.onBoxClick(target)) return
    const act = target?.closest?.(`.${BLOCK_ACT_CLASS}`)
    const actBlock = act?.closest(`.${BLOCK_CLASS}`)
    if (act instanceof HTMLElement && actBlock instanceof HTMLElement && blockAction) {
      event.preventDefault()
      blockAction({ act: act.dataset.act ?? '', block: actBlock, control: act, changed: emit })
      return
    }
    const off = target?.closest?.(`.${BLOCK_OFF_CLASS}`)
    if (!off) return
    event.preventDefault()
    off.closest(`.${BLOCK_CLASS}`)?.remove()
    // Taking the middle one of three out puts the other two together, and they
    // need a line between them as much as they ever did.
    openUpAround(event.currentTarget)
    emit()
  }, [blockAction, emit, notice, pick])

  /** An address is finished when something goes in behind it that cannot be
   *  part of it - a space, a new line - and that is the moment it is linked. */
  const onInput = useCallback((event: React.FormEvent<HTMLDivElement>) => {
    const input = event.nativeEvent instanceof InputEvent ? event.nativeEvent : null
    const kind = input?.inputType ?? ''
    const ended = (kind === 'insertText' && !!input?.data && /\s/.test(input.data))
      || kind === 'insertParagraph' || kind === 'insertLineBreak'
    if (ended) linkify('typing')
    emit()
    notice(event.currentTarget)
  }, [emit, linkify, notice])

  /** The two shortcuts fingers already know. Everything else is a button: a
   *  keystroke nobody was told about is not a feature. */
  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    // A picked photo answers Backspace, Delete and Escape itself.
    if (pick.onKeyDown(event)) return
    if (!(event.metaKey || event.ctrlKey)) return
    const key = event.key.toLowerCase()
    if (key === 'b') { event.preventDefault(); exec('bold') }
    if (key === 'i') { event.preventDefault(); exec('italic') }
  }, [exec, pick])

  return (
    <div className="uin-richtext">
      <div
        id={id}
        ref={attachBox}
        className="uin-richtext-box"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        data-placeholder={placeholder}
        onInput={onInput}
        // Where the caret was, kept on the way out: anything that opens over the
        // box to ask a question - the link box, the catalogue - takes the focus
        // with it, and what it puts back has to land where somebody was writing.
        //
        // Leaving the box is also when the last address gets linked: the one
        // somebody pasted or typed at the very end and never put a space after.
        // Linked BEFORE the caret is remembered, so the remembered caret points
        // into the new markup rather than at words that have just been replaced.
        onBlur={() => { linkify('all'); rememberSelection(); emit(); setHere(null); pick.clear() }}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => {
          if (event.key === 'Escape') setHere(null)
          else notice(event.currentTarget)
        }}
        // A bubble measured before the words moved is pointing at the wrong
        // line, so it goes; pressing the link again brings it back.
        onScroll={() => setHere(null)}
        onClick={onClick}
        // Arbitrary markup off a clipboard brings a web page's layout, its
        // fonts and its tracking pixels with it. The words are what somebody
        // meant to paste.
        onPaste={(event) => {
          event.preventDefault()
          const text = event.clipboardData.getData('text/plain')
          // A photo and no words: a screenshot, or a picture copied out of a
          // web page or another program. Words win when there are both - a
          // paragraph copied out of Word carries a picture OF the paragraph
          // alongside it, and nobody pasting a paragraph wants a photograph of
          // one.
          const photos = Array.from(event.clipboardData.files)
          if (photos.length > 0 && !text.trim()) {
            if (!addPictures) return
            rememberSelection()
            addPictures(photos)
            return
          }
          if (!text) return
          // One address on its own may be the page of something the site
          // sells, in which case it goes in as the same block the catalogue
          // would have put there. Asked first and answered in a moment; where
          // the caret was is kept for the answer, and anything that is not a
          // product goes in as the words it always did.
          if (pasteAddress && isSingleAddress(text)) {
            const url = text.trim()
            rememberSelection()
            void pasteAddress(url).catch(() => null).then((html) => {
              if (html) { insertHtml(html); return }
              restoreSelection()
              exec('insertText', url)
              linkify('typing')
              emit()
            })
            return
          }
          exec('insertText', text)
          linkify('typing')
          emit()
        }}
      />
      {seam && (
        // Drawn, not pressed: the box itself answers the click or the tap, so
        // this never takes the pointer from it.
        <div
          className="uin-rt-seam"
          style={{ top: seam.top, left: seam.left, width: seam.width }}
          aria-hidden="true"
        >
          <span className="uin-rt-seam-tip">
            {seam.touch ? 'Tap again to add new line' : 'Click to add new line'}
          </span>
        </div>
      )}
      <PictureControls pick={pick} />
      {pictureNote && (
        <div
          className={`uin-rt-picnote${pictureNote.tone === 'problem' ? ' is-problem' : ''}`}
          role={pictureNote.tone === 'problem' ? 'alert' : 'status'}
        >
          <span>{pictureNote.text}</span>
          {pictureNote.tone === 'problem' && (
            <button type="button" className="uin-chip" onClick={clearPictureNote}>Fine</button>
          )}
        </div>
      )}
      {here && (
        <div
          className="uin-rt-linkbubble"
          style={{ top: here.top, left: here.left, maxWidth: here.maxWidth }}
          // Refusing the mouse-down keeps the focus in the box: the bubble is
          // taken away when the box loses the focus, and a link taken away
          // between the press and the release is a click that goes nowhere.
          onMouseDown={(event) => event.preventDefault()}
        >
          <a href={here.href} target="_blank" rel="noopener noreferrer">
            Open link
          </a>
          <span className="uin-rt-linkbubble-url" title={here.href}>{here.href}</span>
        </div>
      )}
    </div>
  )
}

/**
 * The buttons. Drawn wherever the composer puts them - which is now on the
 * strip along the bottom, between the paperclip and the ways the message
 * leaves.
 *
 * The colours are behind the palette rather than laid out beside it. Seven
 * swatches in a row was fine when the strip held two icons; on a strip that
 * also carries the attachments, the catalogue, the clock and three ways to send
 * it was seven of the widest things on the line. One press opens them, one
 * press picks one, and picking one puts them away again - which is what a
 * colour menu does everywhere else.
 */
/** One of the inline styles a channel may declare. Same names as core's
 *  `ConversationTextStyles`, because that is where the list comes from. */
export type TextStyleName = 'bold' | 'italic' | 'strikethrough' | 'monospace'

type ToolsProps = {
  /** Which styles to offer, when the message is going somewhere that carries
   *  only some of them. Absent means an email, which carries the lot: the six
   *  buttons the strip has always had.
   *
   *  A channel that takes plain words never gets here at all - the composer
   *  leaves the whole strip out - so an empty list is not the same thing as an
   *  absent one, and is a channel whose declared styles are all ones no button
   *  here can produce. */
  styles?: readonly TextStyleName[]
}

export function RichTextTools({ styles }: ToolsProps = {}) {
  const { id, exec, rememberSelection, restoreSelection, addPictures } = useRichText()
  const pictureInput = useRef<HTMLInputElement | null>(null)
  /** The whole strip, or the handful a channel asked for. Computed rather than
   *  branched at every button so the two paths cannot drift apart. */
  const offers = (name: TextStyleName) => !styles || styles.includes(name)
  /** Colour, links and lists are email's alone: WhatsApp has no colour and no
   *  link with words of its own, and a bullet list is only ever a line that
   *  starts with a dash. Offering them over a channel would be offering
   *  buttons whose work is thrown away between here and the customer. */
  const emailOnly = !styles
  const [linking, setLinking] = useState(false)
  const [url, setUrl] = useState('')
  const [urlProblem, setUrlProblem] = useState('')
  const [inking, setInking] = useState(false)

  const openLink = useCallback(() => {
    rememberSelection()
    setUrlProblem('')
    setLinking(true)
  }, [rememberSelection])

  const applyLink = useCallback(() => {
    const tidy = tidyUrl(url)
    if (!tidy) {
      setUrlProblem('That does not look like an address. Try something like example.com/prices.')
      return
    }
    // Nothing selected: the address itself is the words, which is what every
    // mail program does with a link inserted into the middle of a sentence.
    if (restoreSelection()) {
      exec('createLink', tidy)
    } else {
      exec('insertHTML', `<a href="${tidy.replace(/"/g, '&quot;')}">${tidy.replace(/</g, '&lt;')}</a>`)
    }
    setLinking(false)
    setUrl('')
    setUrlProblem('')
  }, [exec, restoreSelection, url])

  return (
    <>
      <span className="uin-richtext-bar" role="toolbar" aria-label="Formatting" aria-controls={id}>
        {offers('bold') && (
          <button
            type="button"
            className="uin-icon-btn uin-rt-btn"
            title="Bold"
            aria-label="Bold"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('bold')}
          >
            <strong aria-hidden="true">B</strong>
          </button>
        )}
        {offers('italic') && (
          <button
            type="button"
            className="uin-icon-btn uin-rt-btn"
            title="Italic"
            aria-label="Italic"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('italic')}
          >
            <em aria-hidden="true">I</em>
          </button>
        )}
        {/* On an email, and on a channel that declares it - WhatsApp writes it
            as ~like this~. `<strike>` is what a contentEditable box produces
            for this, which is why it had to be added to core's email
            allow-list beside `<b>` and `<i>`; without that a struck-out line
            was un-struck the first time the draft was saved. */}
        {offers('strikethrough') && (
          <button
            type="button"
            className="uin-icon-btn uin-rt-btn"
            title="Strikethrough"
            aria-label="Strikethrough"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('strikeThrough')}
          >
            <s aria-hidden="true">S</s>
          </button>
        )}

        {/* The palette on its own, with no frame round it: it is one more icon
            on a strip of icons, and a box drawn round one of them says it is a
            different kind of thing when it is not. */}
        {emailOnly && (
        <>
        <button
          type="button"
          className="uin-icon-btn uin-rt-btn"
          title="Colour"
          aria-label="Colour"
          aria-expanded={inking}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setInking((was) => !was)}
        >
          {PaletteIcon}
        </button>
        {inking && (
          <span className="uin-rt-ink" role="group" aria-label="Colour">
            {INK.map((ink) => (
              <button
                key={ink.id}
                type="button"
                className="uin-rt-swatch"
                style={{ background: ink.value }}
                title={ink.label}
                aria-label={ink.label}
                onMouseDown={(e) => e.preventDefault()}
                // Shut on the way: a colour is one answer, and a row of
                // swatches left open across the strip is in the way of the
                // buttons beside it.
                onClick={() => { exec('foreColor', ink.value, true); setInking(false) }}
              />
            ))}
          </span>
        )}

        <button
          type="button"
          className="uin-icon-btn uin-rt-btn"
          title="Add a link"
          aria-label="Add a link"
          onMouseDown={(e) => e.preventDefault()}
          onClick={openLink}
        >
          {LinkIcon}
        </button>
        {addPictures && (
          <>
            <button
              type="button"
              className="uin-icon-btn uin-rt-btn"
              title="Put a photo in the message"
              aria-label="Put a photo in the message"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { rememberSelection(); pictureInput.current?.click() }}
            >
              {PictureIcon}
            </button>
            {/* The chooser itself, never seen: the button above is the way in.
                Emptied after every pick so choosing the same photo twice in a
                row is still a change the browser reports. */}
            <input
              ref={pictureInput}
              type="file"
              accept={PICTURE_TYPES.join(',')}
              multiple
              hidden
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (files.length > 0) addPictures(files)
              }}
            />
          </>
        )}
        <button
          type="button"
          className="uin-icon-btn uin-rt-btn"
          title="Bullet list"
          aria-label="Bullet list"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertUnorderedList')}
        >
          {ListIcon}
        </button>
        <button
          type="button"
          className="uin-icon-btn uin-rt-btn"
          title="Numbered list"
          aria-label="Numbered list"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertOrderedList')}
        >
          {NumberedListIcon}
        </button>
        </>
        )}
      </span>

      {/* Its own line under the strip, because an address box is wider than
          every button on it. Same box, same words, as when it lived above the
          message. */}
      {linking && (
        <div className="uin-rt-link">
          <label className="sr-only" htmlFor={`${id}-link`}>Where the link goes</label>
          <input
            id={`${id}-link`}
            type="text"
            value={url}
            autoFocus
            placeholder="example.com/prices"
            autoComplete="off"
            onChange={(e) => { setUrl(e.target.value); setUrlProblem('') }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); applyLink() }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLinking(false) }
            }}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={applyLink}>Link it</button>
          <button
            type="button"
            className="uin-chip"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('unlink')}
          >
            Take the link off
          </button>
          <button type="button" className="uin-chip" onClick={() => { setLinking(false); setUrlProblem('') }}>
            Never mind
          </button>
          {urlProblem && <span className="uin-rt-link-problem" role="alert">{urlProblem}</span>}
        </div>
      )}
    </>
  )
}
