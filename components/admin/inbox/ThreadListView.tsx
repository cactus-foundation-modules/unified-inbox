'use client'

import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ThreadListRow } from '@/modules/unified-inbox/lib/db'
import { normaliseAddress } from '@/modules/unified-inbox/lib/addresses'
import {
  discussionFrom,
  discussionTo,
  formatFull,
  formatWhen,
  inboxHref,
  MAX_SHOWN,
  participantLabel,
  PER_PAGE,
  threadUrlKey,
} from '@/modules/unified-inbox/lib/list'
import {
  mergeContactKey, mergeContacts, pickWinner, widenedAccessWarning,
} from '@/modules/unified-inbox/lib/thread-merge'
import {
  AlarmIcon, BinIcon, ChevronDownIcon, CloseIcon, MailOpenIcon,
  MailSealedIcon, MergeIcon, PaperclipIcon, ReplyIcon, RestoreIcon,
  SpamIcon, SquareIcon, SquareTickIcon, TickIcon,
} from './icons'
import { AdminTooltip } from '@/components/admin/Tooltip'
import { ConfirmDialog } from './ConfirmDialog'
import { Dropdown } from './Dropdown'
import { BULK_SLOT_ID } from './BulkSlot'
import { useRegisterRows, useSelection, type PickedRow } from './Selection'
import { isPhone } from './swipe'
import { beginThreadDrag, draggedIds, endThreadDrag } from './thread-drag'
import { SnoozePanel } from './SnoozePanel'
import { SwipeRow, type SwipeSide } from './SwipeRow'
import { useOfferUndo } from './UndoProvider'

// The list of conversations. Every state it can be in - filtered to nothing,
// searched for something that is not there, an inbox that has never collected
// anything - says which one it is, because "no conversations" in front of
// somebody who has just set the whole thing up is a bug report waiting to
// happen rather than an answer.
//
// A row lays itself out by how much room the list has been given rather than by
// how wide the window is (see the container query in inbox.css): across in one
// line when the list is the whole screen, stacked when it is a column beside an
// open conversation. Same markup either way.
//
// A client component for one reason: picking several conversations at once.
// Working through a morning's post one at a time - open it, mark it done, open
// the next - is four presses per message when three of them say the same thing.
// Picking six and pressing Mark as done once is the whole point of a list.
//
// There is no tick box in front of each row to do it with. A column of them is
// a column of clutter on every row on every screen, for something that happens
// twice a week. Rows are picked the way a mail program has picked them for
// thirty years:
//
//   - a plain click opens the conversation, as it always did, and marks that
//     row as where a run would start from;
//   - shift-click picks everything between that row and this one, which is the
//     three-in-a-row case: click the top one, shift-click the third, done;
//   - cmd-click (ctrl on Windows) adds or removes one on its own;
//   - space does the same as cmd-click, for anybody on the keyboard, and
//     shift-space extends the run - the tick box's job, without the tick box.
//
// A plain click also drops whatever was picked, exactly as it does in Finder
// and in Mail: a set of rows nobody can see any more, still armed behind a
// button that says Mark as done, is a worse thing to leave lying about than a
// selection somebody has to make twice.

type Props = {
  base: string
  params: Record<string, string>
  rows: ThreadListRow[]
  total: number
  page: number
  openThreadId: string | null
  staffById: Record<string, string>
  /** Who is reading. A row's own end of a conversation is said as "Me" rather
   *  than by name: a column of rows all ending in the reader's own name tells
   *  them nothing they did not already know, and "WorldFirst > Me" is how a
   *  mail program has put it for thirty years. */
  meId: string
  /** What each inbox is called, so a row can say which of your addresses it
   *  came in on when nobody has been handed it yet. */
  inboxNames: Record<string, string>
  /** True when nothing has ever been collected AND this list is one that mail
   *  collection would fill, which is a different problem from a filter that
   *  matches nothing. */
  neverSynced: boolean
  /** Whether this is the Spam folder. Only the empty state reads it, and it
   *  needs to: an empty spam folder is the good outcome, and both of the
   *  sentences below tell somebody looking at one that something is wrong. */
  spam: boolean
  /** Whose bin it is, when it is not the reader's own. Only the empty state
   *  reads it, and it needs to: "only you can see this" is a plain untruth over
   *  a colleague's folder. */
  spamOwnerName: string | null
  /** Whether this is the Bin folder. Read by the empty state, which has its own
   *  sentence to say, and by the bar - a Delete button over a list of things
   *  already deleted is an offer to do nothing, and a junk button there is an
   *  offer to move something between two folders it would stay hidden in
   *  either way. */
  bin: boolean
  /** Whose bin, when it is not the reader's own. Same job as `spamOwnerName`
   *  above and the same reason. */
  binOwnerName: string | null
  /** Whether this reader may open the settings the empty state would otherwise
   *  send them to. Being told where a button is on a screen you are not allowed
   *  to open is worse than not being told. */
  canManage: boolean
  /** Whether this reader may shut the site's front door. Marking a pile of
   *  conversations as junk is a thing anybody who can read them may do to their
   *  own screen; turning their senders away changes what everybody receives, so
   *  it takes the same grant as answering one - see the block dialog below and
   *  the single-conversation SpamButton, which draws the same line. */
  canBlock: boolean
  searching: boolean
  now: Date
  /** The site's timezone, handed down by the server-rendered panel so this
   *  list and the thread beside it never disagree about what time it is. */
  timezone: string
}

/** Everybody a set of rows could be blocked on - see `blockable` in the list,
 *  which says why discussions and anything without an `@` are left out. */
function blockableOf(rows: ThreadListRow[]): string[] {
  const found = new Set<string>()
  for (const row of rows) {
    const address = blockAddressOf(row)
    if (address) found.add(address)
  }
  return [...found]
}

/** The one address a block on this row would refuse, or null. */
function blockAddressOf(row: ThreadListRow): string | null {
  if (row.startedByUserId) return null
  const address = normaliseAddress(row.participantAddress ?? '')
  return address.includes('@') ? address : null
}

// The bulk slot is a fixed element in the panel and is never swapped, so there is
// nothing to subscribe to: the snapshot is read on the client and the server draws
// the bar in place, which is also what a folder without tabs keeps doing.
const noSubscription = () => () => {}
const findBulkSlot = () => document.getElementById(BULK_SLOT_ID)
const noSlot = () => null

export function ThreadListView({
  base, params, rows, total, page, openThreadId, staffById, meId, inboxNames,
  neverSynced, spam, spamOwnerName, bin, binOwnerName, canManage, canBlock, searching, now, timezone,
}: Props) {
  const router = useRouter()
  const offerUndo = useOfferUndo()
  // What is ticked lives above this component now, so that the buttons in the
  // header of the open conversation act on the same pile these ones do - see
  // Selection. The working out below is unchanged and stays here: this list is
  // the only thing that knows which rows are on the screen at the moment of a
  // press, and it knows it synchronously.
  const { selected, setSelected, clear: dropSelection } = useSelection()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [merging, setMerging] = useState(false)
  /** The subject picked in the merge dialog, where the conversations disagree.
   *  Null until somebody picks one, which means the winner's own. */
  const [mergeSubject, setMergeSubject] = useState<string | null>(null)
  /** Who the merged conversation is with, as picked in the same dialog - by
   *  key, see mergeContactKey. Null until somebody picks, which means the
   *  first on offer: the one the winner already shows. */
  const [mergeContact, setMergeContact] = useState<string | null>(null)
  // Which conversation has been CLICKED but whose pane has not arrived yet, and
  // what the address said at the moment of the press. Both halves, because the
  // second is how this knows when it has stopped being true: once the address
  // no longer says what it said when the row was pressed, the server has
  // answered and the row's own guess can be dropped. Worked out in the render
  // rather than reset by an effect - an effect would redraw the list a second
  // time to say something the render already knew.
  const [opening, setOpening] = useState<{ id: string; from: string | null } | null>(null)
  const openingId = opening && opening.from === openThreadId ? opening.id : null
  // What the list should draw as the open one: the row that was pressed if one
  // was and the server has not answered yet, otherwise what the address says.
  const shownOpenId = openingId ?? openThreadId
  // Who the "block them as well?" question is about, and whether it is up at
  // all. Null when the question is not on the screen. An EMPTY LIST is a question
  // with nothing to block in it - a pile of internal discussions, senders
  // already turned away, or a reader who may not shut the front door - which is
  // still a question worth asking, because it is the only way back from a press
  // nobody meant. So "is it open" and "is there anybody to block" are two
  // different readings of this and cannot share one empty array.
  const [blocking, setBlocking] = useState<string[] | null>(null)
  /** The same thing with the null folded away, for the dialog to read. Whether
   *  this is empty is what decides which of the two questions is on the screen -
   *  the one with a front door in it, or the plain "are you sure". */
  const askedAbout = blocking ?? []
  // Where a shift-clicked run is measured from: the row picked last on its own.
  // A ref rather than state - nothing on the screen draws it, so changing it
  // has no business redrawing forty rows.
  const anchorRef = useRef<number | null>(null)

  // Anything ticked on a page that has since been replaced - by a filter, a
  // search or the next page - is not on the screen any more, and acting on it
  // would be acting on something nobody can see.
  // The same staff names, with the reader's own replaced by "Me". Used for the
  // two ends a row prints and nowhere else: initials and the tooltip on the
  // circle still come off the real name, because "M" in a circle names nobody.
  const endNames = useMemo(
    () => (meId ? { ...staffById, [meId]: 'Me' } : staffById),
    [staffById, meId],
  )

  // The same rows, in the shape the pick keeps them in, handed up so that a
  // button pressed in the open conversation can put the whole pile back the way
  // it stood. Only the list knows this; the pane beside it never sees a row.
  const shape = useMemo<PickedRow[]>(() => rows.map((row) => ({
    id: row.id,
    status: row.status,
    snoozeUntil: row.snoozeUntil ? row.snoozeUntil.toISOString() : null,
    unread: row.unread,
    blockAddress: blockAddressOf(row),
  })), [rows])
  useRegisterRows(shape)

  const onScreen = useMemo(() => new Set(rows.map((r) => r.id)), [rows])
  const picked = useMemo(() => selected.filter((id) => onScreen.has(id)), [selected, onScreen])
  const pickedSet = useMemo(() => new Set(picked), [picked])
  const pickedRows = useMemo(() => rows.filter((row) => pickedSet.has(row.id)), [rows, pickedSet])
  /** Whether the list is in picking mode: every row wears its circle, and on a
   *  phone a tap picks rather than opens. Nothing more to it than something
   *  being picked, so the bar's Cancel - which empties the pick - is also the
   *  way out of the mode. */
  const selecting = picked.length > 0

  /** The strip where the status tabs are, when this folder has tabs. The bar
   *  that acts on the pick is drawn there instead of above the rows, with the
   *  tabs stepping aside while anything is picked (see BulkSlot). Found after
   *  mount because it belongs to the panel, a sibling of this list; folders
   *  with no tabs have no slot and keep the bar above the rows. */
  const bulkSlot = useSyncExternalStore(noSubscription, findBulkSlot, noSlot)
  const placeBar = (bar: ReactNode) => (bulkSlot ? createPortal(bar, bulkSlot) : bar)

  /** Which of the bar's buttons are worth offering.
   *
   *  A button that would change nothing is worse than no button: somebody picks
   *  six conversations they have all read, presses Mark as read because it is
   *  sitting there, and six requests go out to write down what was already
   *  written down. Worse, the bar reads as though there were something left to
   *  do - so the one press that WOULD do something is harder to find among four
   *  that would not.
   *
   *  So each one appears only where at least one picked conversation is not
   *  already in the state it would put them in. "At least one" rather than "all"
   *  on purpose: five read and one unread is exactly when Mark as read is the
   *  button somebody wants, and hiding it until every last one is unread would
   *  be a stricter rule that helps nobody.
   *
   *  The bar can never empty itself. Read and unread are opposites, so one of
   *  those two is always offered whatever is picked. */
  const offer = useMemo(() => ({
    done: pickedRows.some((row) => row.status !== 'done'),
    read: pickedRows.some((row) => row.unread),
    unread: pickedRows.some((row) => !row.unread),
    open: pickedRows.some((row) => row.status !== 'open'),
  }), [pickedRows])

  /** Everybody the picked conversations could be blocked on, once they are in
   *  the bin - distinct, normalised, and only where there is a front door to
   *  shut in the first place.
   *
   *  Discussions are left out: both ends of one are colleagues, and the address
   *  on it is somebody who works here. So is anything without an `@`, which is
   *  every caller and every text message - the junk still moves, and only the
   *  question afterwards is missing, exactly as it is on a single conversation.
   *
   *  Whether any of them is blocked ALREADY is deliberately not asked. The list
   *  of blocked senders is settings-grade reading (it names colleagues, and its
   *  route takes `manage`), and handing a copy to everybody who can open a list
   *  to save one line of a dialog is not a trade worth making. Blocking is
   *  written with ON CONFLICT DO NOTHING, so anybody already turned away simply
   *  stays that way, and the dialog says so. */
  const blockable = useMemo(() => blockableOf(pickedRows), [pickedRows])

  // Which row on a phone has been swiped open to show its buttons, and which
  // side. One at a time, the way every mail program on a phone does it: opening
  // a second shuts the first. See SwipeRow.
  const [swiped, setSwiped] = useState<{ id: string; side: SwipeSide } | null>(null)
  // Which conversations the junk question is about. Null means the picked pile,
  // which is what the bar's button asks about; a swiped row asks about itself
  // alone, and must not sweep up whatever else happens to be ticked.
  const [junkIds, setJunkIds] = useState<string[] | null>(null)
  const junkTargets = junkIds ?? picked

  const clearPicked = useCallback(() => {
    anchorRef.current = null
    dropSelection()
  }, [dropSelection])

  /** The bar's cross: put the pile down. On a desk the open conversation
   *  stays open where it was in the pile; where it was not, the conversation on
   *  top of the pile is the one the reader was looking at, so that is the one
   *  left open - never something they did not pick. */
  const letGo = useCallback(() => {
    const top = picked.at(-1)
    if (isPhone() || !top || (openThreadId && picked.includes(openThreadId))) {
      clearPicked()
      return
    }
    anchorRef.current = rows.findIndex((r) => r.id === top)
    dropSelection()
    setOpening({ id: top, from: openThreadId })
    const row = rows.find((r) => r.id === top)
    router.push(inboxHref(base, params, {
      id: row ? threadUrlKey(row, timezone) : top,
      message: row?.matchedMessageId ?? null,
    }))
  }, [base, clearPicked, dropSelection, openThreadId, params, picked, router, rows, timezone])

  /** Back to the list with nothing open on it. */
  const closePane = useCallback(
    () => router.push(inboxHref(base, params, { id: null })),
    [base, params, router],
  )

  /** Open one conversation the ordinary way and let go of any pick: the row
   *  says so at once, the address follows. */
  const openRow = useCallback((id: string, index: number) => {
    anchorRef.current = index
    setSelected([])
    if (id === shownOpenId) return
    setOpening({ id, from: openThreadId })
    // A search hit opens on the message that was found, the same as its link.
    router.push(inboxHref(base, params, { id, message: rows.find((r) => r.id === id)?.matchedMessageId ?? null }))
  }, [base, openThreadId, params, router, rows, setSelected, shownOpenId])

  /** Settle a new pick. On a desk a pick of exactly one is not a pick at all -
   *  it is the open conversation, so it opens, and the pane, the highlight and
   *  every button agree on which one that is. A pile is two or more, and the
   *  pane shows the pile (see PickStack).
   *
   *  A phone keeps its pick of one: there the list and the conversation are
   *  never on the screen together, and a press and hold that opened the row
   *  instead of picking it would be no way into picking at all. */
  const settle = useCallback((next: string[], index: number) => {
    const here = next.filter((x) => onScreen.has(x))
    const only = here.length === 1 ? here[0] : undefined
    if (only && !isPhone()) {
      const at = rows.findIndex((r) => r.id === only)
      openRow(only, at >= 0 ? at : index)
      return
    }
    setSelected(next)
  }, [onScreen, openRow, rows, setSelected])

  /** One row on or off, and the point any later run is measured from.
   *
   *  The first row picked while a conversation is open beside the list picks
   *  that conversation too. A mail program counts the message in the reading
   *  pane as part of the selection, this list already measures a shift-run from
   *  it, and it is drawn on the same tint a picked row wears - so somebody
   *  reading one conversation and ctrl-clicking a second to merge the two has
   *  every reason to believe they have picked two. They had picked one, and the
   *  Merge button, which wants two, never appeared. */
  const toggle = useCallback((id: string, index: number) => {
    anchorRef.current = index
    if (selected.includes(id)) {
      settle(selected.filter((x) => x !== id), index)
      return
    }
    // Off what is on the screen, not off the whole list: a tick left behind on
    // a page nobody is looking at is not a selection this row is joining. And
    // off the row the reader can SEE as open, which is the one just pressed if
    // the server has not caught up yet - otherwise two quick presses picked one.
    const nothingPicked = !selected.some((x) => onScreen.has(x))
    const alsoOpen = nothingPicked && shownOpenId && shownOpenId !== id && onScreen.has(shownOpenId)
    // The one pressed goes last, which is the top of the pile in the pane.
    settle(alsoOpen ? [...selected, shownOpenId, id] : [...selected, id], index)
  }, [onScreen, selected, settle, shownOpenId])

  /** Everything from the last row picked to this one, added to whatever was
   *  already picked. Added rather than replacing: picking three at the top,
   *  then a run further down, is one job and not two. With nothing picked yet
   *  the run starts where it ends, which picks the one row pressed.
   *
   *  The row pressed goes on top of the pile whichever end of the run it is,
   *  because it is the one the reader was looking at when they pressed. */
  const extendTo = useCallback((index: number) => {
    // Nothing pressed yet this visit, but a conversation is open beside the
    // list: that is the one the reader last chose, so a run measured from it is
    // the run they mean. It survives a reload, which a ref does not.
    const openIndex = shownOpenId ? rows.findIndex((r) => r.id === shownOpenId) : -1
    const from = anchorRef.current ?? (openIndex >= 0 ? openIndex : index)
    const [lo, hi] = from <= index ? [from, index] : [index, from]
    const pressed = rows[index]?.id
    const run = rows.slice(lo, hi + 1).map((r) => r.id).filter((id) => id !== pressed)
    const next = [...new Set([...selected, ...run])].filter((id) => id !== pressed)
    settle(pressed ? [...next, pressed] : next, index)
  }, [rows, selected, settle, shownOpenId])

  const onRowClick = useCallback((e: React.MouseEvent, id: string, index: number) => {
    if (e.shiftKey) {
      e.preventDefault()
      // A shift-press over text also drags a text selection across everything
      // between the two presses, which down a list of forty rows is a page of
      // blue nobody asked for.
      window.getSelection()?.removeAllRanges()
      extendTo(index)
      return
    }
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault()
      toggle(id, index)
      return
    }
    // Picking on a phone, where there is no cmd key to hold: once a press and
    // hold has started a pick (see onLongPress below), every tap adds or takes
    // off one more, exactly as Mail on a phone does, until the bar's Cancel
    // or the last one taken off ends it.
    if (selecting && isPhone()) {
      e.preventDefault()
      toggle(id, index)
      return
    }
    // An ordinary press on an ordinary link: let it open the conversation, and
    // remember the row it opened, because that is where the next shift-click
    // measures its run from.
    anchorRef.current = index
    setSelected([])
    // And say so on the row IMMEDIATELY.
    //
    // Which conversation is open lives in the address, so the highlight moving
    // used to wait on the server drawing the whole hub again - and in the
    // meantime a click on a conversation looked, to the person who made it,
    // exactly like a click that had missed. They clicked again. The row knows
    // perfectly well that it was the one pressed, so it says so at once and the
    // server confirms it a moment later, by which time the highlight is already
    // where the confirmation would have put it.
    setOpening({ id, from: openThreadId })
  }, [extendTo, openThreadId, selecting, setSelected, toggle])

  /** Press and hold on a phone: into picking mode, with the row held as the
   *  first one picked. Ignored once already picking - a second hold is just a
   *  slow tap, and the tap already does the right thing. */
  const onLongPress = useCallback((id: string, index: number) => {
    if (!isPhone() || selecting) return
    setSwiped(null)
    toggle(id, index)
  }, [selecting, toggle])

  const onRowKeyDown = useCallback((e: React.KeyboardEvent, id: string, index: number) => {
    // Space on a link does nothing at all by default, so it is free to mean
    // "pick this one" - the keyboard's way in, now the tick box has gone.
    if (e.key !== ' ') return
    e.preventDefault()
    if (e.shiftKey) extendTo(index)
    else toggle(id, index)
  }, [extendTo, toggle])

  /** One request per conversation rather than a bulk endpoint: the routes
   *  already exist, already check who may touch which inbox, and six of them in
   *  parallel is not the thing that will slow this screen down. Settled rather
   *  than raced, so one refusal does not hide five successes.
   *
   *  Answers whether ANY of them went through, which the junk button needs: a
   *  question about blocking senders, put after a move that was refused
   *  outright, is a question about nothing.
   *
   *  `refresh` is there for the one caller that asks a question afterwards.
   *  Redrawing the page pulls this whole panel through a fresh server render,
   *  and a dialog put up in the same breath goes with it - it flashes on and is
   *  gone before anybody can read it, then turns up again on the next render as
   *  a dialog about something that happened a folder ago. So the junk button
   *  holds the redraw until the question has been answered, exactly as the
   *  single-conversation SpamButton holds its own leaving. */
  const runOnPicked = useCallback(async (
    send: (id: string) => Promise<Response>,
    { refresh = true, closes = false, ids }: { refresh?: boolean; closes?: boolean; ids?: string[] } = {},
  ): Promise<boolean> => {
    // The picked pile, unless one row has been named - a row swiped open on a
    // phone acts on itself, and leaves whatever is ticked exactly as it was.
    const targets = ids ?? picked
    if (targets.length === 0) return false
    const count = targets.length
    // Whether the conversation open beside the list is one of the ones about to
    // change. Asked BEFORE the run, because the answer decides where the reader
    // ends up and `picked` is emptied on the way out.
    const openWasPicked = closes && refresh && !!openThreadId && targets.includes(openThreadId)
    setBusy(true)
    setError('')
    try {
      const results = await Promise.allSettled(targets.map((id) =>
        send(id).then((r) => { if (!r.ok) throw new Error('refused') })
      ))
      const failed = results.filter((r) => r.status === 'rejected').length
      if (failed > 0) {
        setError(failed === count
          ? 'None of those could be changed.'
          : `${failed} of ${count} could not be changed. The rest were.`)
      }
      if (!ids) clearPicked()
      setSwiped(null)
      // A pile that has just been filed, put to sleep or binned has left the
      // list, and the conversation open beside it may have been in the pile - in
      // which case the pane is showing something the list no longer holds. It
      // closes and the list takes the width again, exactly as when the same thing is
      // done to that one conversation from its own header.
      if (openWasPicked) closePane()
      else if (refresh) router.refresh()
      return failed < count
    } finally {
      setBusy(false)
    }
  }, [closePane, picked, openThreadId, router, clearPicked])

  /** Where the picked conversations stand RIGHT NOW, as the changes that would
   *  put each of them back there.
   *
   *  Worked out at the moment of the press rather than when Undo is taken: by
   *  then the list has been redrawn and the rows are in their new state, so
   *  asking then would offer to put six conversations back to done when done is
   *  what the press had just made them. One change per conversation rather than
   *  one for the pile, because a pile picked off an All list is rarely all in
   *  the same state - and a snooze needs the date it was due back or the API
   *  refuses it. */
  const whereTheyStood = useCallback((those: ThreadListRow[] = pickedRows) => those.map((row) => ({
    id: row.id,
    to: row.status === 'snoozed' && row.snoozeUntil
      ? { status: 'snoozed', snoozeUntil: row.snoozeUntil.toISOString() }
      : { status: row.status === 'done' ? 'done' : 'open' },
  })), [pickedRows])

  /** Put them all back, from a bar that has emptied itself and a list that has
   *  been redrawn since. Bare requests, and settled rather than raced: one
   *  conversation that will not go back is no reason to abandon the other five.
   *  The redraw afterwards belongs to the provider - see UndoProvider. */
  const putBack = useCallback((back: Array<{ id: string; to: Record<string, unknown> }>) => async () => {
    await Promise.allSettled(back.map(({ id, to }) => fetch(`/api/m/unified-inbox/threads/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(to),
    })))
  }, [])

  /** The same thing for the bin, which is a different door: junk is one
   *  person's opinion and is written through its own route rather than through
   *  the conversation's status. */
  const takeOutOfSpam = useCallback((ids: string[]) => async () => {
    await Promise.allSettled(ids.map((id) => fetch(`/api/m/unified-inbox/threads/${id}/spam`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spam: false }),
    })))
  }, [])

  /** And the same again for the bin, which is a third door: deleting something
   *  is neither a status nor an opinion about junk, and it has its own route. */
  const takeOutOfBin = useCallback((ids: string[]) => async () => {
    await Promise.allSettled(ids.map((id) => fetch(`/api/m/unified-inbox/threads/${id}/bin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bin: false }),
    })))
  }, [])

  /** "1 conversation", "6 conversations", for the sentence on the toast. */
  const them = useCallback((n: number) => (n === 1 ? 'conversation' : 'conversations'), [])

  const applyToPicked = useCallback((body: Record<string, unknown>) => runOnPicked((id) =>
    fetch(`/api/m/unified-inbox/threads/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  ), [runOnPicked])

  /** The three presses that take the pile OFF the list somebody is looking at:
   *  filing it, waking it, putting it to sleep. All three shut the pane if what
   *  was open was in the pile, and all three offer the five seconds in which
   *  the press was still a mistake.
   *
   *  Marking read and unread are not among them on purpose. Neither one moves a
   *  conversation anywhere, both undo themselves with the button sitting next to
   *  them, and a toast after every press on a bar is a toast people learn to
   *  ignore before they need one. */
  const closePicked = useCallback(async (body: Record<string, unknown>, said: string, ids?: string[]) => {
    const back = whereTheyStood(ids ? rows.filter((row) => ids.includes(row.id)) : undefined)
    if (!(await runOnPicked((id) => fetch(`/api/m/unified-inbox/threads/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }), { closes: true, ids }))) return
    offerUndo({ message: said, undo: putBack(back) })
  }, [offerUndo, putBack, rows, runOnPicked, whereTheyStood])

  /** The whole picked pile into the bin. Sent by three different presses now -
   *  the button itself where there is nothing to ask, and both of the answers
   *  that are not Cancel - so it lives here rather than three times over. */
  const spamPicked = useCallback((opts?: { refresh?: boolean; ids?: string[] }) => runOnPicked((id) =>
    fetch(`/api/m/unified-inbox/threads/${id}/spam`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spam: true }),
    }), { ...opts, closes: true }), [runOnPicked])

  /** The picked pile into the bin, and the five seconds in which that was still
   *  a mistake.
   *
   *  No question first, unlike the junk button beside it, and the difference is
   *  what the press costs. Junking a pile also offers to shut the site's front
   *  door on the senders, which is a decision worth stopping to make; deleting
   *  moves conversations into a folder they can be lifted straight back out of,
   *  destroys nothing, and undoes itself from the toast. A dialog in front of
   *  every one of those is a dialog people learn to dismiss without reading,
   *  which is how the one that matters gets dismissed too. The press that
   *  genuinely throws things away is "Empty bin", in the folder, and it asks. */
  const deletePicked = useCallback(async (only?: string[]) => {
    const ids = [...(only ?? picked)]
    if (!(await runOnPicked((id) => fetch(`/api/m/unified-inbox/threads/${id}/bin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bin: true }),
    }), { closes: true, ids: only }))) return
    offerUndo({
      message: `${ids.length} ${them(ids.length)} moved to the bin.`,
      undo: takeOutOfBin(ids),
    })
  }, [offerUndo, picked, runOnPicked, takeOutOfBin, them])

  /** And back out again, which is the only bulk press the Bin folder offers.
   *  A bin somebody can fill fifty at a time and empty one at a time is a bin
   *  people stop putting things in. */
  const restorePicked = useCallback(async (only?: string[]) => {
    const ids = [...(only ?? picked)]
    if (!(await runOnPicked((id) => fetch(`/api/m/unified-inbox/threads/${id}/bin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bin: false }),
    }), { closes: true, ids: only }))) return
    offerUndo({
      message: `${ids.length} ${them(ids.length)} put back.`,
      undo: async () => {
        await Promise.allSettled(ids.map((id) => fetch(`/api/m/unified-inbox/threads/${id}/bin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bin: true }),
        })))
      },
    })
  }, [offerUndo, picked, runOnPicked, them])

  /** Two decisions, kept apart exactly as they are on a single conversation (see
   *  SpamButton, which explains why at length). Moving the pile is one person's
   *  opinion about their own screen; blocking the senders is a fact about the
   *  site, covers every address it has, and is asked rather than assumed.
   *
   *  NOTHING IS SENT ON THE PRESS. Six conversations into somebody's spam
   *  folder because a finger landed on the wrong button in a toolbar is six
   *  things to go and find again, so the press opens the question and every
   *  answer is still available - including "I did not mean that", which is the
   *  cross in the corner and leaves the pile exactly where it is. The question
   *  is asked even when there is nobody in the pile to block: that case has no
   *  door to offer, but it wants the way out just as much. */
  const markPickedSpam = useCallback(() => {
    setJunkIds(null)
    setBlocking(canBlock ? blockable : [])
  }, [blockable, canBlock])

  /** The same question about one swiped row, and only that row. */
  const markRowSpam = useCallback((row: ThreadListRow) => {
    setJunkIds([row.id])
    setBlocking(canBlock ? blockableOf([row]) : [])
  }, [canBlock])

  /** The middle answer: junk the pile and leave the front door alone. Also the
   *  only answer on a question with nobody to block in it. */
  const movePickedOnly = useCallback(async () => {
    const ids = [...junkTargets]
    setBlocking(null)
    if (!(await spamPicked({ ids: junkIds ?? undefined }))) return
    offerUndo({
      message: `${ids.length} ${them(ids.length)} moved to spam.`,
      undo: takeOutOfSpam(ids),
    })
  }, [junkIds, junkTargets, offerUndo, spamPicked, takeOutOfSpam, them])

  /** The yes: move them, then shut the door on all of them. One request per
   *  address rather than a list, for the same reason as the move, and settled
   *  for the same reason again - the error names how many of them did not take,
   *  and the ones that did are still blocked. */
  const moveAndBlockAll = useCallback(async () => {
    const addresses = blocking ?? []
    if (addresses.length === 0) return
    const ids = [...junkTargets]
    // Where the reader ends up, decided before the run empties the bar.
    const wasOpen = !!openThreadId && ids.includes(openThreadId)
    // No redraw while the dialog is still up: it pulls this whole panel through
    // a fresh server render and takes the dialog with it (see runOnPicked).
    // Which is also why the pane is not shut here - the navigation would do the
    // same thing to the dialog. It happens at the end, with the redraw.
    const moved = await spamPicked({ refresh: false, ids: junkIds ?? undefined })
    // Nothing moved, so there is nothing to shut a door behind. The run has
    // already said so on the screen.
    if (!moved) { setBlocking(null); router.refresh(); return }
    setBusy(true)
    // Whether the door actually shut, so the toast says the true sentence.
    let blocked = false
    try {
      const results = await Promise.allSettled(addresses.map((address) =>
        fetch('/api/m/unified-inbox/blocked-senders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address, blocked: true }),
        }).then((r) => { if (!r.ok) throw new Error('refused') })
      ))
      const failed = results.filter((r) => r.status === 'rejected').length
      if (failed > 0) {
        const message = failed === addresses.length
          ? 'Nobody was blocked. The junk was still moved.'
          : `${failed} of ${addresses.length} could not be blocked. The rest were.`
        // Added to whatever the move had to say rather than replacing it: one
        // press can now go wrong in two different places, and the half that
        // worked is worth knowing about either way.
        setError((previous) => [previous, message].filter(Boolean).join(' '))
      }
      blocked = failed < addresses.length
    } finally {
      setBusy(false)
      setBlocking(null)
      // The five seconds, and then the redraw the move itself was not allowed
      // to do - now that the dialog either would have swept away is going.
      //
      // Undo brings the conversations back out of the bin and stops there. The
      // senders stay turned away, and the toast says so: this list is
      // deliberately never told which of them were blocked ALREADY (see
      // `blockable`), so an undo that reopened every door would quietly let
      // people back in who were turned away weeks ago. Letting somebody back in
      // is done where blocking is done - the Spam folder, and the inbox
      // settings.
      offerUndo({
        message: blocked
          ? `${ids.length} ${them(ids.length)} moved to spam. The senders stay blocked.`
          : `${ids.length} ${them(ids.length)} moved to spam.`,
        undo: takeOutOfSpam(ids),
      })
      if (wasOpen) closePane()
      else router.refresh()
    }
  }, [blocking, closePane, junkIds, junkTargets, offerUndo, openThreadId, router, spamPicked, takeOutOfSpam, them])

  /** What merging the picked rows would do, worked out before anybody is asked
   *  to agree to it: which conversation the rest fold into, and whether doing it
   *  would let more people read something than can read it now. */
  const mergePlan = useMemo(() => {
    if (picked.length < 2) return null
    const chosen = rows.filter((row) => picked.includes(row.id))
    const winner = pickWinner(chosen)
    if (!winner) return null
    const losers = chosen.filter((row) => row.id !== winner.id)
    const names = new Map(Object.entries(inboxNames))
    // Every different subject on the table, the winner's first because it is
    // the one kept unless somebody says otherwise. Compared trimmed and as
    // typed: "Re: Quote" and "Quote" read as different names to a person, and
    // the person is who is choosing.
    const subjects: string[] = []
    for (const row of [winner, ...losers]) {
      const subject = row.subject?.trim()
      if (subject && !subjects.includes(subject)) subjects.push(subject)
    }
    return {
      winner,
      losers,
      subjects,
      // Everybody the halves are with. A conversation put together out of an
      // email, a text and two calls shows whichever of those came in last,
      // which is a phone number as often as a name - so the merge asks.
      contacts: mergeContacts([winner, ...losers]),
      warning: widenedAccessWarning({ winner, losers, inboxNames: names }),
    }
  }, [picked, rows, inboxNames])

  /** One request, not one per conversation: a merge is a single transaction on
   *  the server and half a merge is not a thing anybody wants to be left with. */
  const merge = useCallback(async () => {
    if (!mergePlan) return
    const keep = mergeSubject && mergeSubject !== mergePlan.winner.subject?.trim() ? mergeSubject : undefined
    // Only asked where there was a choice, and then always sent - even when the
    // answer is the one it shows already - because the point of asking is that
    // the next call from a withheld number does not change it back.
    const chosen = mergePlan.contacts.length > 1
      ? mergePlan.contacts.find((c) => mergeContactKey(c) === mergeContact) ?? mergePlan.contacts[0]
      : undefined
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/m/unified-inbox/threads/${mergePlan.winner.id}/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          loserIds: mergePlan.losers.map((row) => row.id),
          subject: keep,
          contact: chosen ? { name: chosen.name, address: chosen.address } : undefined,
        }),
      })
      if (!response.ok) {
        setError((await response.json().catch(() => null))?.error ?? 'They could not be merged.')
        return
      }
      setSelected([])
      router.refresh()
    } catch {
      setError('The site could not be reached, so nothing changed.')
    } finally {
      setBusy(false)
    }
  }, [mergePlan, mergeSubject, mergeContact, router, setSelected])

  if (rows.length === 0) {
    return (
      <div className="uin-empty">
        {bin ? (
          <>
            {/* First, ahead of everything else, for the reason the Spam folder
                gives below: an empty bin is the good outcome, and "nothing has
                been collected yet" over the top of one would send somebody off
                to check a mail account over nothing. */}
            <strong>Nothing in here</strong>
            {binOwnerName ? (
              <>
                Conversations deleted out of {binOwnerName}&rsquo;s post land here rather than in
                your own bin, because it is their post. Nothing is destroyed until somebody
                empties the bin, so anything that ends up in here by mistake can be put straight
                back.
              </>
            ) : (
              <>
                Conversations you delete land in this folder, and only you can see them - deleting
                something changes nothing for your colleagues. Nothing is destroyed until you
                empty the bin, and nothing in your mail account is ever touched.
              </>
            )}
          </>
        ) : spam ? (
          <>
            {/* First, ahead of everything else: an empty spam folder is not a
                problem to explain, and "nothing has been collected yet" over the
                top of one would send somebody off to check their mail account
                over nothing. */}
            <strong>Nothing in here</strong>
            {spamOwnerName ? (
              <>
                Junk thrown away out of {spamOwnerName}&rsquo;s post lands here rather than in your
                own spam folder, because it is their post. Nothing is deleted, so anything that
                ends up in here by mistake can be taken straight back out again.
              </>
            ) : (
              <>
                Junk you throw away lands in this folder, and only you can see it - marking
                something as junk changes nothing for your colleagues. Nothing is deleted, so
                anything you put in here by mistake can be taken straight back out again.
              </>
            )}
          </>
        ) : neverSynced ? (
          <>
            <strong>Nothing has been collected yet</strong>
            The first collection runs on the site&rsquo;s hourly round.
            {canManage && (
              <> There is a &ldquo;Check now&rdquo; button in Settings &rsaquo; Unified Inbox if
              you would rather not wait.</>
            )}
          </>
        ) : searching ? (
          <>
            <strong>Nothing matches that</strong>
            Try fewer words, or clear the search to see everything again.
          </>
        ) : (
          <>
            <strong>Nothing here</strong>
            Everything in this view has been dealt with. Try &ldquo;All&rdquo; above if you
            are looking for something you have already closed.
          </>
        )}
      </div>
    )
  }

  return (
    <>
      {picked.length > 0 && placeBar(
        <div className="uin-bulk">
          <span className="uin-bulk-count">
            {picked.length} selected
          </span>
          {/* The same three capsules the head of one open conversation draws,
              in the same order, so a pick of six and a single conversation are
              one set of controls rather than two to learn: the two that get rid
              of something, then where they stand, then whether they have been
              read. Each capsule only holds the presses that would change
              something about THIS pile - see `offer` - which is why the middle
              one grows a second square when the pile is part done and part
              not, and the last one a second envelope when it is part read. */}
          <div className="uin-action-group" role="group" aria-label="Bin and junk">
            {/* The bin, offered everywhere except the Bin folder itself - where
                the same button turns round and puts the pile back. Neither press
                destroys anything: that is "Empty bin", and it asks. */}
            {bin ? (
              <AdminTooltip body="Put them back">
                <button type="button" className="uin-icon-btn uin-icon-btn-framed" disabled={busy}
                        onClick={() => void restorePicked()}>
                  {RestoreIcon}
                  <span className="sr-only">Take the {picked.length} picked {them(picked.length)} out of the bin</span>
                </button>
              </AdminTooltip>
            ) : (
              <AdminTooltip body="Delete - moves them to the bin">
                <button type="button" className="uin-icon-btn uin-icon-btn-framed" disabled={busy}
                        onClick={() => void deletePicked()}>
                  {BinIcon}
                  <span className="sr-only">
                    Move the {picked.length} picked {them(picked.length)} to the bin. Nothing is
                    destroyed until the bin is emptied.
                  </span>
                </button>
              </AdminTooltip>
            )}
            {/* Not in the Spam folder, where everything is already marked, and
                not in the Bin, where junk would move them between two folders
                they stay hidden in either way. */}
            {!spam && !bin && (
              <AdminTooltip body="Junk - moves them to the spam folder">
                <button type="button" className="uin-icon-btn uin-icon-btn-framed" disabled={busy}
                        onClick={markPickedSpam}>
                  {SpamIcon}
                  <span className="sr-only">Move the {picked.length} picked {them(picked.length)} to the spam folder</span>
                </button>
              </AdminTooltip>
            )}
          </div>

          {/* Where they stand. All still open: the empty square, which files
              them, as it does on one conversation. All done: the ticked one,
              which opens them again. A mixture: both, so either answer is one
              press away - the empty square opens every one of them, the ticked
              one files every one of them. The clock beside them either way:
              choosing a new time for something already asleep is a real change. */}
          <div className="uin-action-group" role="group" aria-label="Done, open and snooze">
            {offer.open && (
              <AdminTooltip body={`Open all ${picked.length} again`}>
                <button type="button" className="uin-icon-btn uin-icon-btn-framed uin-bulk-status"
                        aria-pressed={!offer.done ? true : undefined} disabled={busy}
                        onClick={() => void closePicked(
                          { status: 'open' },
                          `${picked.length} ${them(picked.length)} opened again.`,
                        )}>
                  {offer.done ? SquareIcon : SquareTickIcon}
                  <span className="sr-only">Open the {picked.length} picked {them(picked.length)} again</span>
                </button>
              </AdminTooltip>
            )}
            {offer.done && (
              <AdminTooltip body={`Mark all ${picked.length} as done`}>
                <button type="button" className="uin-icon-btn uin-icon-btn-framed uin-bulk-status"
                        disabled={busy}
                        onClick={() => void closePicked(
                          { status: 'done' },
                          `${picked.length} ${them(picked.length)} marked as done.`,
                        )}>
                  {offer.open ? SquareTickIcon : SquareIcon}
                  <span className="sr-only">Mark the {picked.length} picked {them(picked.length)} as done</span>
                </button>
              </AdminTooltip>
            )}
            {/* The same panel the clock on a single conversation opens - one
                vocabulary for one idea. */}
            <AdminTooltip body="Snooze - set when these come back">
              <Dropdown
                className="uin-icon-btn uin-icon-btn-framed"
                label={AlarmIcon}
                ariaLabel="Set when these come back"
                align="start"
                width={280}
                disabled={busy}
                panelClassName="uin-menu-snooze"
              >
                <SnoozePanel
                  timezone={timezone}
                  busy={busy}
                  title={picked.length === 1 ? 'Snooze this one' : `Snooze these ${picked.length}`}
                  onSnooze={(until) => void closePicked(
                    { status: 'snoozed', snoozeUntil: until.toISOString() },
                    `${picked.length} ${them(picked.length)} snoozed.`,
                  )}
                />
              </Dropdown>
            </AdminTooltip>
          </div>

          <div className="uin-action-group" role="group" aria-label="Read, unread and merge">
            {offer.read && (
              <AdminTooltip body="Mark as read">
                <button type="button" className="uin-icon-btn uin-icon-btn-framed" disabled={busy}
                        onClick={() => void applyToPicked({ unread: false })}>
                  {MailOpenIcon}
                  <span className="sr-only">Mark the {picked.length} picked {them(picked.length)} as read</span>
                </button>
              </AdminTooltip>
            )}
            {offer.unread && (
              <AdminTooltip body="Mark as unread">
                <button type="button" className="uin-icon-btn uin-icon-btn-framed" disabled={busy}
                        onClick={() => void applyToPicked({ unread: true })}>
                  {MailSealedIcon}
                  <span className="sr-only">Mark the {picked.length} picked {them(picked.length)} as unread</span>
                </button>
              </AdminTooltip>
            )}
            {/* Two or more, because merging one conversation into itself is not
                a thing - and only for whoever set the addresses up, since a
                merge across two of them changes who can read what. */}
            {canManage && picked.length > 1 && (
              <AdminTooltip body="Merge them into one conversation">
                <button type="button" className="uin-icon-btn uin-icon-btn-framed" disabled={busy}
                        onClick={() => { setMergeSubject(null); setMergeContact(null); setMerging(true) }}>
                  {MergeIcon}
                  <span className="sr-only">Fold the {picked.length} picked conversations into one</span>
                </button>
              </AdminTooltip>
            )}
          </div>

          {/* Letting go of the pick, at the far end: the one control here that
              acts on the pick rather than on the post. A cross, the way the head
              of a conversation closes it. */}
          <AdminTooltip body="Clear the selection" className="uin-bulk-clear">
            <button type="button" className="uin-icon-btn" disabled={busy} onClick={letGo}>
              {CloseIcon}
              <span className="sr-only">Clear the selection</span>
            </button>
          </AdminTooltip>
        </div>
      )}

      {error && <div className="alert alert-danger" role="alert" style={{ margin: '0.5rem 0.75rem' }}>{error}</div>}

      <ul className="uin-list">
        {rows.map((row, index) => {
          // A discussion is between two colleagues, so both ends of it are
          // people rather than an outsider and one of our addresses. Read off
          // the conversation itself, because every message on one is an
          // internal note and the participant join deliberately looks past
          // those - which is what used to leave "Unknown sender" against a
          // discussion somebody here plainly started.
          const startedBy = discussionFrom(row, endNames)
          const putTo = discussionTo(row, endNames)
          const who = startedBy ?? participantLabel(row)
          // While anything is picked the pick is the only highlight on the
          // list. The open conversation used to keep its own tint beside three
          // ticked rows, wearing an empty circle - which read as picked and was
          // not, and is most of what made a pile so hard to trust.
          const open = !selecting && row.id === shownOpenId
          const assignee = row.assigneeUserId ? endNames[row.assigneeUserId] : null
          // Whose desk it is on. A name once somebody has taken it, and the
          // address it arrived at until then - which on a shared inbox is the
          // more useful of the two anyway. Nothing at all on a conversation
          // that landed in no inbox and belongs to nobody.
          //
          // On a discussion it is who it was put to, ahead of both: a discussion
          // nobody has been handed would otherwise name the address it sits in,
          // which on the ordinary one is the starter's own - so the row read
          // "somebody > the same somebody".
          const otherEnd = putTo ?? assignee ?? (row.inboxId ? inboxNames[row.inboxId] ?? null : null)
          // Never the same name twice. A discussion put to nobody is a note to
          // self, and its address is its starter's own, so the two ends would
          // otherwise read "Emma > Emma" - which is what a discussion read like
          // before it had a To line to go on at all.
          const other = otherEnd === who ? null : otherEnd
          const ticked = pickedSet.has(row.id)
          const only = [row.id]
          return (
            <SwipeRow
              key={row.id}
              className="uin-list-item"
              selected={ticked}
              open={swiped?.id === row.id ? swiped.side : null}
              onOpen={(side) => setSwiped(side ? { id: row.id, side } : null)}
              /* Not while already picking: a hold then is just a slow tap, and
                 the tap already picks or un-picks. */
              onLongPress={selecting ? undefined : () => onLongPress(row.id, index)}
              /* Swiping left: what is done WITH it. The same two words and
                 the same clock the bar above uses, so a phone and a desk say
                 one thing one way. Done turns into Reopen on something already
                 done, as the bar's pair does. */
              end={[
                row.status === 'done' ? (
                  <button key="open" type="button" className="uin-swipe-btn uin-swipe-open" disabled={busy}
                          onClick={() => void closePicked({ status: 'open' }, 'Opened again.', only)}>
                    {RestoreIcon}<span>Reopen</span>
                  </button>
                ) : (
                  <button key="done" type="button" className="uin-swipe-btn uin-swipe-done" disabled={busy}
                          onClick={() => void closePicked({ status: 'done' }, 'Marked as done.', only)}>
                    {TickIcon}<span>Done</span>
                  </button>
                ),
                <Dropdown
                  key="snooze"
                  className="uin-swipe-btn uin-swipe-snooze"
                  label={<>{AlarmIcon}<span>Snooze</span></>}
                  ariaLabel="Snooze - set when this comes back"
                  align="end"
                  width={280}
                  disabled={busy}
                  panelClassName="uin-menu-snooze"
                >
                  <SnoozePanel
                    timezone={timezone}
                    busy={busy}
                    title="Snooze this one"
                    onSnooze={(until) => void closePicked(
                      { status: 'snoozed', snoozeUntil: until.toISOString() },
                      'Snoozed.',
                      only,
                    )}
                  />
                </Dropdown>,
              ]}
              /* Swiping right: getting rid of it. Junk is left off in the two
                 folders where it would mean nothing (see the bar), and in the
                 Bin the basket turns round and puts it back. */
              start={[
                ...(!spam && !bin ? [
                  <button key="junk" type="button" className="uin-swipe-btn uin-swipe-junk" disabled={busy}
                          onClick={() => markRowSpam(row)}>
                    {SpamIcon}<span>Junk</span>
                  </button>,
                ] : []),
                bin ? (
                  <button key="restore" type="button" className="uin-swipe-btn uin-swipe-open" disabled={busy}
                          onClick={() => void restorePicked(only)}>
                    {RestoreIcon}<span>Put back</span>
                  </button>
                ) : (
                  <button key="delete" type="button" className="uin-swipe-btn uin-swipe-delete" disabled={busy}
                          onClick={() => void deletePicked(only)}>
                    {BinIcon}<span>Delete</span>
                  </button>
                ),
              ]}
            >
              <Link
                className={`uin-row${row.unread ? ' uin-row-unread' : ''}`}
                href={inboxHref(base, params, { id: threadUrlKey(row, timezone), message: row.matchedMessageId ?? null })}
                aria-current={open ? 'true' : undefined}
                data-opening={openingId === row.id ? 'true' : undefined}
                onClick={(e) => onRowClick(e, row.id, index)}
                onKeyDown={(e) => onRowKeyDown(e, row.id, index)}
                // Onto a mailbox in the rail, which moves it there - see
                // thread-drag.ts. A discussion stays put: it belongs to the
                // people in it rather than to an address, and the route would
                // refuse it, so it is not offered.
                draggable={row.channel === 'discussion' ? false : true}
                onDragStart={(e) => {
                  if (row.channel === 'discussion') return
                  const ids = draggedIds(row.id, picked)
                  const carried = rows.filter((r) => ids.includes(r.id))
                  beginThreadDrag(e.dataTransfer, {
                    ids,
                    fromInboxIds: [...new Set(carried.map((r) => r.inboxId ?? null))],
                  })
                }}
                onDragEnd={endThreadDrag}
              >
                {/* The circle every row grows while picking, the way Mail on
                    a phone does it: empty on the ones not picked, filled with a
                    tick on the ones that are. Not drawn at all otherwise - the
                    faces that used to sit here are gone, since nobody had a
                    picture to put in one. See .uin-row-check. */}
                {selecting && (
                  <span className={ticked ? 'uin-row-check is-on' : 'uin-row-check'} aria-hidden="true">
                    {ticked && TickIcon}
                  </span>
                )}
                <span className="uin-row-main">
                  <span className="uin-row-who">
                    {row.unread && <span className="uin-row-dot" aria-hidden="true" />}
                    <span className={`uin-row-name${row.unread ? ' uin-row-name-unread' : ''}`}>{who}</span>
                    {/* Who it is with at this end. A mail program shows the two
                        halves of a conversation, and on a shared address "who is
                        this one with" is the question the list is asked most:
                        whoever has been handed it, or the address it came in on
                        while nobody has. */}
                    {other && (
                      <>
                        <span className="uin-row-arrow" aria-hidden="true">&rsaquo;</span>
                        <span className="uin-row-to">{other}</span>
                      </>
                    )}
                    {row.unread && <span className="sr-only">(unread)</span>}
                    {ticked && <span className="sr-only">(selected)</span>}
                  </span>
                  <span className="uin-row-subject">{row.subject || '(no subject)'}</span>
                  {/* Nothing rather than an empty line: a blank preview left a gap
                      under every subject that has none. */}
                  {row.preview && (
                    <span className="uin-row-preview">
                      {/* The turned arrow a mail program puts against a thread
                          whose last word was ours. It answers "am I waiting on
                          them, or are they waiting on me" without opening
                          anything. */}
                      {row.lastDirection === 'out' && (
                        <span className="uin-row-replied">
                          {ReplyIcon}<span className="sr-only">You replied last.</span>
                        </span>
                      )}
                      {row.preview}
                    </span>
                  )}
                </span>
                <span className="uin-row-meta">
                  <span className="uin-row-tags">
                    {row.hasAttachments && (
                      <span className="uin-tag" title="Has an attachment">
                        {PaperclipIcon}<span className="sr-only">Has an attachment</span>
                      </span>
                    )}
                    {row.status === 'done' && (
                      <span className="uin-tag uin-tag-done"><span className="uin-tag-text">Done</span></span>
                    )}
                    {row.status === 'snoozed' && (
                      <span className="uin-tag uin-tag-snoozed"><span className="uin-tag-text">Snoozed</span></span>
                    )}
                    {/* The words go in a span of their own so a long name ends in
                        an ellipsis rather than being cut off mid-letter: the badge
                        itself is a flex box, and text-overflow does nothing to
                        one of those. */}
                    {assignee && <span className="uin-tag"><span className="uin-tag-text">{assignee}</span></span>}
                    {/* How many messages are in it, last so it sits hard against
                        the edge under the date. One is not worth saying. */}
                    {row.messageCount > 1 && (
                      <span className="uin-count" title={`${row.messageCount} messages`}>
                        {row.messageCount > 99 ? '99+' : row.messageCount}
                        <span className="sr-only"> messages</span>
                      </span>
                    )}
                  </span>
                  {/* Short enough to fit the column, with the whole date and
                      time in the little yellow box for anybody working out
                      exactly when. */}
                  <span title={formatFull(row.lastMessageAt, timezone)}>
                    {formatWhen(row.lastMessageAt, now, timezone)}
                  </span>
                </span>
              </Link>
            </SwipeRow>
          )
        })}
      </ul>

      {/* The foot of a list that grows rather than turning pages. Pressing this
          fetches the same list one helping longer, so the rows already read
          stay where they were and anything picked among them stays picked - a
          page turn threw both away halfway through choosing, which is what put
          people back to doing it one at a time.

          The conversation open beside the list is carried through as well.
          Turning a page closed it, because the row it belonged to was about to
          leave the screen; nothing leaves the screen now.

          Nothing at all where everything is already showing, and a sentence
          rather than a button at the ceiling - see MAX_SHOWN. A list that long
          is a list to search rather than to scroll. */}
      {rows.length < total && (
        <div className="uin-pager">
          <span>Showing {rows.length} of {total}</span>
          {rows.length < MAX_SHOWN ? (
            /* scroll={false} because the point of this button is that nothing
               moves: the router's own "go to the top on navigation" would send
               a reader who has just asked for more back to the first row, which
               is the page turn this replaced wearing a different hat. */
            <Link className="btn btn-secondary btn-sm" scroll={false}
                  href={inboxHref(base, params, { page: String(page + 1) })}>
              Show {Math.min(PER_PAGE, total - rows.length)} more
            </Link>
          ) : (
            <span>Search, or narrow it down above, to reach the rest.</span>
          )}
        </div>
      )}

      {/* Not destructive - nothing is thrown away and it can be put back - so
          the keyboard starts on the yes, as it does everywhere else in here
          that a stray Return would do something harmless. */}
      <ConfirmDialog
        open={merging && !!mergePlan}
        title={mergePlan && mergePlan.losers.length > 1
          ? `Merge ${mergePlan.losers.length + 1} conversations into one?`
          : 'Merge these two conversations into one?'}
        body={mergePlan && (
          <>
            <p>
              Everything goes into <strong>{mergePlan.winner.subject?.trim() || 'the oldest of them'}</strong>,
              which is the one that started it. Nothing is thrown away, and you can
              put it back from the conversation itself afterwards.
            </p>
            {/* Only where they disagree. A choice of one is not a choice, and
                most merges are two halves of the same subject line. */}
            {mergePlan.subjects.length > 1 && (
              <fieldset className="uin-merge-subjects">
                <legend>Which subject should it keep?</legend>
                {mergePlan.subjects.map((subject, index) => {
                  const chosen = (mergeSubject ?? mergePlan.subjects[0]) === subject
                  return (
                    <label key={subject} className={chosen ? 'uin-merge-subject is-chosen' : 'uin-merge-subject'}>
                      <input
                        type="radio"
                        name="uin-merge-subject"
                        value={subject}
                        checked={chosen}
                        onChange={() => setMergeSubject(subject)}
                      />
                      <span>
                        {subject}
                        {index === 0 && <span className="uin-merge-subject-note"> - the one it started with</span>}
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}
            {/* Who it is with, where the halves disagree - which is every
                merge of a phone call into an email. The winner's first, and
                chosen unless somebody says otherwise. */}
            {mergePlan.contacts.length > 1 && (
              <fieldset className="uin-merge-subjects">
                <legend>Who is this conversation with?</legend>
                {mergePlan.contacts.map((contact, index) => {
                  const key = mergeContactKey(contact)
                  const chosen = (mergeContact ?? mergeContactKey(mergePlan.contacts[0]!)) === key
                  return (
                    <label key={key} className={chosen ? 'uin-merge-subject is-chosen' : 'uin-merge-subject'}>
                      <input
                        type="radio"
                        name="uin-merge-contact"
                        value={key}
                        checked={chosen}
                        onChange={() => setMergeContact(key)}
                      />
                      <span>
                        {contact.name ?? contact.address}
                        {contact.name && contact.address && (
                          <span className="uin-merge-subject-note"> {contact.address}</span>
                        )}
                        {index === 0 && <span className="uin-merge-subject-note"> - shown now</span>}
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}
            {mergePlan.warning && <p><strong>{mergePlan.warning}</strong></p>}
          </>
        )}
        confirmLabel="Merge them"
        busy={busy}
        onCancel={() => setMerging(false)}
        onConfirm={() => { setMerging(false); void merge() }}
      />

      {/* Both decisions, put together, before either of them has happened. The
          middle answer is the ordinary one - junk them and leave the front door
          where it was - and Cancel means the press was a mistake. */}
      <ConfirmDialog
        open={blocking !== null}
        title={askedAbout.length > 0
          ? (askedAbout.length > 1 ? `Block all ${askedAbout.length} of them as well?` : 'Block them as well?')
          : (junkTargets.length > 1 ? `Move ${junkTargets.length} conversations to spam?` : 'Move it to the spam folder?')}
        body={<>
          {/* Whose bin each one lands in is worked out per conversation on the
              server, and a pile picked off one list can span several addresses -
              so this says which rule is applied rather than naming a folder it
              cannot know. "Moved to your spam" would be a plain untruth over a
              colleague's own post. */}
          <p>
            {junkTargets.length > 1 ? 'They will go' : 'It will go'} into a spam folder: your own, or
            the colleague&rsquo;s where the address is theirs rather than the team&rsquo;s.
            Nothing is deleted, and nobody else&rsquo;s view of
            {junkTargets.length > 1 ? ' them changes.' : ' it changes.'}
          </p>
          {askedAbout.length > 0 ? (
            <p>
              Would you also like to turn {askedAbout.length > 1 ? 'these senders' : <strong>{askedAbout[0]}</strong>} away
              in future? Nothing further from them would reach an inbox on this site - shared or
              personal. It would be dropped straight in here instead, marked as dealt with and left
              unread, so you can still see what they sent. They would come out of your contacts,
              but their conversations already here would not be touched, anybody already turned
              away simply stays that way, and you can let them back in from the Spam folder or
              from the inbox settings.
            </p>
          ) : (
            /* Nobody in this pile to turn away: internal discussions, senders
               already blocked, or a reader who may not shut the front door. The
               question is still worth putting - it is the way back. */
            <p>Open the Spam folder and press the same button to bring anything straight back.</p>
          )}
          {askedAbout.length > 1 && (
            <ul>
              {askedAbout.map((address) => <li key={address}><strong>{address}</strong></li>)}
            </ul>
          )}
        </>}
        confirmLabel={askedAbout.length > 0
          ? (askedAbout.length > 1 ? 'Block them all' : 'Block them')
          : (junkTargets.length > 1 ? 'Move them' : 'Move it')}
        other={askedAbout.length > 0
          ? { label: 'No, just move them', onClick: movePickedOnly }
          : undefined}
        cancelLabel="Cancel"
        // Only where the yes shuts the front door. A move undoes itself with the
        // same button, so the keyboard may start on it.
        destructive={askedAbout.length > 0}
        busy={busy}
        // Nothing has been sent yet, so this really does undo the press.
        onCancel={() => { if (!busy) setBlocking(null) }}
        onConfirm={() => void (askedAbout.length > 0 ? moveAndBlockAll() : movePickedOnly())}
      />
    </>
  )
}
