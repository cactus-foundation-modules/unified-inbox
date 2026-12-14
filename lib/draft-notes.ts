import { prisma } from '@/lib/db/prisma'
import { upsertAlert } from '@/lib/notifications/alerts'
import { insertNote, recordEvent } from './db'
import { draftNoteRecipients } from './drafts'
import { noteHtml } from './notes'

// Notes on a draft (migrations/082_draft_notes.sql).
//
// Somebody covering a colleague's post can read their unfinished messages, and
// can send one out as it stands (see canSendDraftForOwner in lib/drafts.ts).
// What they could not do was say anything about one - "the second desk is on
// last year's price" - because a note lives on a conversation, and a message
// that starts one has no conversation until it is sent. So a note can be left
// on the draft itself.
//
// WHO SEES THEM. Whoever can read the draft: its author, and a colleague
// reading it from the Drafts folder under the author's name. Nobody outside -
// a draft note is never sent to anybody, exactly like a note on a conversation.
//
// WHERE THEY GO. When the draft is sent, by anybody and by any road (Send, a
// scheduled send, or sent for its author by a colleague), its notes move onto
// the conversation it went out on as ordinary internal notes, with the times
// they were written - carryDraftNotes, called before the draft row is deleted.
// Thrown away with the draft otherwise: a note about a message nobody is going
// to send is about nothing.
//
// The bell is site-wide rather than per person (see lib/mentions.ts), so its
// title names who is wanted and nothing about the message: the subject of a
// draft in purchasing@ has no business on a bell everybody can see.

export type DraftNote = {
  id: string
  draftId: string
  authorUserId: string | null
  /** The writer's name as it is now, or null when their account has gone. */
  authorName: string | null
  text: string
  createdAt: Date
}

/** The longest note accepted. A note is a sentence or two to a colleague; the
 *  cap is there so a paste of a whole catalogue is refused rather than stored. */
export const DRAFT_NOTE_MAX = 5000

function mapNote(r: Record<string, unknown>): DraftNote {
  return {
    id: r.id as string,
    draftId: r.draft_id as string,
    authorUserId: (r.author_user_id as string | null) ?? null,
    authorName: (r.author_name as string | null) ?? null,
    text: r.body_text as string,
    createdAt: r.created_at as Date,
  }
}

/** Every note on one draft, oldest first. The caller has already settled that
 *  this reader may see the draft. */
export async function listDraftNotes(draftId: string): Promise<DraftNote[]> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT n.*, COALESCE(u."displayName", u."username") AS "author_name"
      FROM "uin_draft_notes" n
      LEFT JOIN "User" u ON u."id" = n."author_user_id"
     WHERE n."draft_id" = ${draftId}
     ORDER BY n."created_at", n."id"
  `
  return rows.map(mapNote)
}

/** Leave a note on a draft. The caller has already settled that this person may
 *  read it. */
export async function addDraftNote(draftId: string, authorUserId: string, text: string): Promise<DraftNote> {
  const rows = await prisma.$queryRaw<Record<string, unknown>[]>`
    INSERT INTO "uin_draft_notes" ("draft_id", "author_user_id", "body_text")
    VALUES (${draftId}, ${authorUserId}, ${text})
    RETURNING *, NULL::text AS "author_name"
  `
  return mapNote(rows[0]!)
}

/**
 * Move a sent draft's notes onto the conversation it went out on.
 *
 * Called by every road a draft leaves by, after the message has gone and before
 * the draft row is deleted (which would take the notes with it). Only the
 * named author's draft: the send route hands over whatever draft id the
 * composer was carrying, and somebody else's id must move nothing.
 *
 * The notes are taken off the draft in the same statement that reads them, so
 * a send pressed twice cannot copy them onto the conversation twice. Never
 * throws: the message has gone, and a note left behind is a smaller fault than
 * a send reported as failed.
 */
export async function carryDraftNotes(
  draftId: string | null | undefined,
  authorUserId: string,
  threadId: string,
): Promise<number> {
  if (!draftId) return 0
  try {
    const taken = await prisma.$queryRaw<{ id: string; author_user_id: string | null; body_text: string; created_at: Date }[]>`
      DELETE FROM "uin_draft_notes" n
       USING "uin_drafts" d
       WHERE n."draft_id" = d."id"
         AND d."id" = ${draftId}
         AND d."author_user_id" = ${authorUserId}
      RETURNING n."id", n."author_user_id", n."body_text", n."created_at"
    `
    if (taken.length === 0) return 0
    const thread = await prisma.$queryRaw<{ channel: string }[]>`
      SELECT "channel" FROM "uin_threads" WHERE "id" = ${threadId}
    `
    const channel = thread[0]?.channel
    if (!channel) return 0
    const inOrder = [...taken].sort((a, b) =>
      a.created_at.getTime() - b.created_at.getTime() || a.id.localeCompare(b.id))
    for (const note of inOrder) {
      const messageId = await insertNote({
        threadId,
        channel,
        bodyHtml: noteHtml(note.body_text),
        bodyText: note.body_text,
        authorUserId: note.author_user_id,
        sentAt: note.created_at,
      })
      await recordEvent(threadId, note.author_user_id, 'note', { messageId, fromDraft: draftId })
    }
    return inOrder.length
  } catch (err) {
    console.error('[unified-inbox] could not move the notes on a sent draft onto its conversation', err)
    return 0
  }
}

/** Ring the bell for a new note on a draft. Never throws: the note is saved,
 *  and a bell notice that failed to go up is not a reason to say it was not. */
export async function notifyDraftNote(input: {
  draftId: string
  draftAuthorId: string
  writerId: string
  noteId: string
}): Promise<void> {
  try {
    const notes = await listDraftNotes(input.draftId)
    const wanted = draftNoteRecipients({
      draftAuthorId: input.draftAuthorId,
      writerId: input.writerId,
      earlierWriterIds: notes.filter((n) => n.id !== input.noteId).map((n) => n.authorUserId),
    })
    if (wanted.length === 0) return

    const people = await prisma.user.findMany({
      where: { id: { in: [...wanted, input.writerId] }, suspendedAt: null },
      select: { id: true, displayName: true, username: true },
    })
    const nameOf = (id: string) => {
      const person = people.find((p) => p.id === id)
      return person ? person.displayName || person.username : null
    }
    const writer = nameOf(input.writerId) ?? 'A colleague'
    const draft = encodeURIComponent(input.draftId)

    // The author opens their own draft to write in; anybody else reads it from
    // the Drafts folder under the author's name, which is their own address.
    const folder = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "uin_inboxes"
       WHERE "kind" = 'individual' AND "owner_user_id" = ${input.draftAuthorId}
       ORDER BY "created_at"
       LIMIT 1
    `
    const folderId = folder[0]?.id ?? null

    for (const id of wanted) {
      const name = nameOf(id)
      if (!name) continue
      const isAuthor = id === input.draftAuthorId
      const link = isAuthor
        ? `/inbox?tab=unified-inbox&compose=1&draft=${draft}`
        : folderId
          ? `/inbox?tab=unified-inbox&inbox=${encodeURIComponent(`drafts:${folderId}`)}&draft=${draft}`
          : null
      if (!link) continue
      await upsertAlert({
        type: 'message',
        dedupeKey: `unified-inbox:draft-note:${input.draftId}:${id}`,
        title: isAuthor
          ? `${writer} left ${name} a note on a draft`
          : `${writer} answered ${name}'s note on a draft`,
        link,
        actionLabel: 'Open the draft',
      })
    }
  } catch (err) {
    console.error('[unified-inbox] could not ring the bell for a note on a draft', err)
  }
}
