'use client'

import {
  useCallback, useEffect, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  PICTURE_CLASS, PICTURE_SIZES, pictureAlign, pictureImage, pictureWidth, setPictureAlign,
  setPictureWidth, type PictureAlign,
} from '@/modules/unified-inbox/lib/richtext-pictures'
import { openUpAround } from '@/modules/unified-inbox/lib/richtext-blocks'
import { AlignCentreIcon, AlignLeftIcon, AlignRightIcon, BinIcon } from './icons'

// A photo in the writing box, once somebody has pressed it.
//
// Pressing one draws a frame round it, a strip above it - four sizes by name,
// the three alignments and a bin - and a handle on its corner to drag it to any
// size in between. None of that is IN the writing: it is drawn over the box, in
// the same frame the link bubble uses, so the markup that is saved and sent is
// only ever the picture itself. A class added to the picture to show it was
// picked would be a class sent to the customer.
//
// The handle sits on the corner the picture grows away from. A picture on the
// left grows rightwards, so its handle is bottom right; one on the right grows
// leftwards, so bottom left; one in the middle grows both ways at once, so its
// handle moves twice as far as the pointer would suggest and it is dragged by
// half as much - which is what makes the corner stay under the pointer.

/** How far the strip sits above the picture, and the room it needs to fit
 *  there at all before it is tucked inside the top of the picture instead. */
const STRIP_GAP = 6
const STRIP_HEIGHT = 34

type Place = {
  top: number
  left: number
  width: number
  height: number
  /** Where the strip goes, in the same frame. */
  stripTop: number
  stripLeft: number
}

export type PicturePick = {
  picked: HTMLElement | null
  place: Place | null
  align: PictureAlign
  width: number
  natural: number
  /** True while the corner is being dragged, for the readout. */
  dragging: boolean
  /** A press in the box: picks the photo it landed on, or puts the last one
   *  down. True when it was a photo, so the box stops there. */
  onBoxClick: (target: Element | null) => boolean
  /** True when the key was the picked photo's to answer. */
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => boolean
  clear: () => void
  resize: (width: number) => void
  realign: (align: PictureAlign) => void
  remove: () => void
  startDrag: (event: ReactPointerEvent<HTMLElement>) => void
}

export function usePicturePick(box: HTMLDivElement | null, emit: () => void): PicturePick {
  const [picked, setPicked] = useState<HTMLElement | null>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const [align, setAlign] = useState<PictureAlign>('left')
  const [width, setWidth] = useState(0)
  const [natural, setNatural] = useState(0)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; start: number; align: PictureAlign; ceiling: number } | null>(null)

  const clear = useCallback(() => {
    if (drag.current) return
    setPicked(null)
    setPlace(null)
  }, [])

  /** Where the picture is drawn now, against the wrapper the controls are
   *  positioned in. Hidden rather than pinned when it has scrolled out of the
   *  box: a strip of buttons floating over somebody's words, for a picture
   *  they cannot see, is a strip in the way. */
  const measureFor = useCallback((wrapper: HTMLElement | null) => {
    const frame = box?.parentElement
    const img = wrapper ? pictureImage(wrapper) : null
    if (!box || !frame || !wrapper || !img || !box.contains(wrapper)) {
      setPicked(null)
      setPlace(null)
      return
    }
    const at = img.getBoundingClientRect()
    const home = frame.getBoundingClientRect()
    const view = box.getBoundingClientRect()
    if (at.bottom < view.top || at.top > view.bottom) { setPlace(null); return }
    const top = at.top - home.top
    const left = at.left - home.left
    const roomAbove = at.top - view.top >= STRIP_HEIGHT + STRIP_GAP
    setPlace({
      top,
      left,
      width: at.width,
      height: at.height,
      stripTop: roomAbove ? top - STRIP_HEIGHT - STRIP_GAP : top + STRIP_GAP,
      stripLeft: Math.max(0, Math.min(left, home.width - 320)),
    })
    setAlign(pictureAlign(wrapper))
    setWidth(pictureWidth(wrapper))
    setNatural(img.naturalWidth || 0)
  }, [box])

  /** Measured where something moved it - a press, a drag, a listener below -
   *  rather than in an effect after every render. */
  const measure = useCallback(() => measureFor(picked), [measureFor, picked])

  // The picture moves when the words above it change, when the box scrolls,
  // when the window does, and when it finishes loading - and the frame has to
  // move with it every time.
  useEffect(() => {
    if (!box || !picked) return
    const img = pictureImage(picked)
    const again = () => measure()
    box.addEventListener('scroll', again)
    box.addEventListener('input', again)
    window.addEventListener('resize', again)
    img?.addEventListener('load', again)
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(again) : null
    watch?.observe(box)
    if (img) watch?.observe(img)
    return () => {
      box.removeEventListener('scroll', again)
      box.removeEventListener('input', again)
      window.removeEventListener('resize', again)
      img?.removeEventListener('load', again)
      watch?.disconnect()
    }
  }, [box, picked, measure])

  const onBoxClick = useCallback((target: Element | null) => {
    const wrapper = target?.closest?.(`.${PICTURE_CLASS}`)
    if (wrapper instanceof HTMLElement && box?.contains(wrapper)) {
      setPicked(wrapper)
      measureFor(wrapper)
      return true
    }
    clear()
    return false
  }, [box, clear, measureFor])

  const remove = useCallback(() => {
    if (!picked || !box) return
    picked.remove()
    // Taking a picture from between two other blocks puts them together, and
    // they need their line between them as much as they ever did.
    openUpAround(box)
    setPicked(null)
    setPlace(null)
    emit()
  }, [box, emit, picked])

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!picked) return false
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault()
      remove()
      return true
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      clear()
      return true
    }
    // Anything else is somebody carrying on writing, which is where the caret
    // already is. The frame goes; the key goes through.
    clear()
    return false
  }, [clear, picked, remove])

  const resize = useCallback((next: number) => {
    if (!picked) return
    setWidth(setPictureWidth(picked, next))
    measure()
    emit()
  }, [emit, measure, picked])

  const realign = useCallback((next: PictureAlign) => {
    if (!picked) return
    setPictureAlign(picked, next)
    setAlign(next)
    measure()
    emit()
  }, [emit, measure, picked])

  const startDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!picked || !box) return
    const img = pictureImage(picked)
    if (!img) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    // From the width it is DRAWN at, so the corner starts under the pointer
    // even when a narrow box has shrunk a wide picture to fit. Never dragged
    // wider than the box shows: past that the picture stops growing on the
    // screen and the handle wanders off on its own.
    const style = getComputedStyle(box)
    const inner = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    drag.current = {
      x: event.clientX,
      start: img.getBoundingClientRect().width,
      align: pictureAlign(picked),
      ceiling: Math.max(inner, 0),
    }
    setDragging(true)
  }, [box, picked])

  const onMove = useCallback((event: PointerEvent) => {
    const now = drag.current
    if (!now || !picked) return
    const moved = event.clientX - now.x
    const grown = now.align === 'center' ? moved * 2 : now.align === 'right' ? -moved : moved
    const wanted = now.ceiling > 0 ? Math.min(now.start + grown, now.ceiling) : now.start + grown
    setWidth(setPictureWidth(picked, wanted))
    measure()
  }, [measure, picked])

  const onUp = useCallback(() => {
    if (!drag.current) return
    drag.current = null
    setDragging(false)
    emit()
  }, [emit])

  useEffect(() => {
    if (!dragging) return
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [dragging, onMove, onUp])

  return {
    picked, place, align, width, natural, dragging,
    onBoxClick, onKeyDown, clear, resize, realign, remove, startDrag,
  }
}

const ALIGNS: Array<{ id: PictureAlign; label: string; icon: React.ReactNode }> = [
  { id: 'left', label: 'On the left', icon: AlignLeftIcon },
  { id: 'center', label: 'In the middle', icon: AlignCentreIcon },
  { id: 'right', label: 'On the right', icon: AlignRightIcon },
]

/** The frame, the strip and the handle, drawn over the picked photo. Every
 *  press refuses the mouse-down so the caret - and the box's focus - stay where
 *  they were: the box puts the frame away when it loses the focus. */
export function PictureControls({ pick }: { pick: PicturePick }) {
  const { place, picked } = pick
  if (!picked || !place) return null
  const keep = (event: React.MouseEvent) => event.preventDefault()
  const handleOnLeft = pick.align === 'right'

  return (
    <>
      <div
        className="uin-rt-picframe"
        style={{ top: place.top, left: place.left, width: place.width, height: place.height }}
        aria-hidden="true"
      >
        <span
          className={`uin-rt-pichandle${handleOnLeft ? ' is-left' : ''}`}
          onPointerDown={pick.startDrag}
          onMouseDown={keep}
          title="Drag to resize"
        />
        {pick.dragging && <span className="uin-rt-picsize">{pick.width}px</span>}
      </div>
      <div
        className="uin-rt-picbar"
        style={{ top: place.stripTop, left: place.stripLeft }}
        role="toolbar"
        aria-label="Photo"
        onMouseDown={keep}
      >
        {PICTURE_SIZES.map((size) => {
          // A size wider than the photo is a size it can only reach by being
          // stretched, which blurs it; offered as its own full width instead.
          const tooWide = pick.natural > 0 && size.width > pick.natural
          return (
            <button
              key={size.id}
              type="button"
              className="uin-rt-picbtn"
              aria-pressed={pick.width === size.width}
              disabled={tooWide}
              title={tooWide ? `This photo is only ${pick.natural}px wide` : `${size.label}, ${size.width}px wide`}
              onClick={() => pick.resize(size.width)}
            >
              {size.label}
            </button>
          )
        })}
        {pick.natural > 0 && pick.natural < PICTURE_SIZES[PICTURE_SIZES.length - 1]!.width && (
          <button
            type="button"
            className="uin-rt-picbtn"
            aria-pressed={pick.width === pick.natural}
            title={`Its own size, ${pick.natural}px wide`}
            onClick={() => pick.resize(pick.natural)}
          >
            Actual
          </button>
        )}
        <span className="uin-rt-picsep" aria-hidden="true" />
        {ALIGNS.map((one) => (
          <button
            key={one.id}
            type="button"
            className="uin-icon-btn uin-rt-btn"
            aria-pressed={pick.align === one.id}
            title={one.label}
            aria-label={one.label}
            onClick={() => pick.realign(one.id)}
          >
            {one.icon}
          </button>
        ))}
        <span className="uin-rt-picsep" aria-hidden="true" />
        <button
          type="button"
          className="uin-icon-btn uin-rt-btn"
          title="Take the photo out"
          aria-label="Take the photo out"
          onClick={pick.remove}
        >
          {BinIcon}
        </button>
      </div>
    </>
  )
}
