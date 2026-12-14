import { NextResponse } from 'next/server'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { findColleagueDraft } from '@/modules/unified-inbox/lib/colleague-drafts'
import { getDraft } from '@/modules/unified-inbox/lib/db'
import { addDraftNote, notifyDraftNote } from '@/modules/unified-inbox/lib/draft-notes'
import { DraftNoteBody } from '@/modules/unified-inbox/lib/validation'

// Leaving a note on a draft - see lib/draft-notes.ts for what one is and where
// it ends up.
//
// WHO MAY. Whoever may read the draft, and nobody else:
//
//   Its author, on their own draft. getDraft is scoped to them in the query.
//
//   A colleague reading it from the Drafts folder under the author's name. The
//   request names that folder, and findColleagueDraft settles the rest exactly
//   as the send-it-for-them route does: the folder is somebody's own address
//   this reader was let into, the draft is that person's, and it is filed
//   somewhere this reader may open.
//
// Reading is the bar, not sending: a note goes to nobody outside, so it needs
// the hub's view permission and no more - the same as a note on a conversation.
// A draft this reader may not see finds nothing at all rather than a refusal.

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.view')) return errorResponse('Forbidden', 403)

  const parsed = DraftNoteBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return errorResponse('That note does not look right.', 400)
  const { text, inboxId } = parsed.data

  const { id } = await params
  const own = await getDraft(id, user.id)
  const draft = own ?? (inboxId ? (await findColleagueDraft(user, inboxId, id))?.draft ?? null : null)
  if (!draft) return errorResponse('That draft is not here any more.', 404)

  const note = await addDraftNote(draft.id, user.id, text)
  await notifyDraftNote({
    draftId: draft.id,
    draftAuthorId: draft.authorUserId,
    writerId: user.id,
    noteId: note.id,
  })

  return NextResponse.json({ ok: true, id: note.id })
}
