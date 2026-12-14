import { NextResponse } from 'next/server'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { canOpenThread } from '@/modules/unified-inbox/lib/access'
import { deleteLink, getLink, getThreadDetail, recordEvent } from '@/modules/unified-inbox/lib/db'
import { rememberRemovedAutoLink } from '@/modules/unified-inbox/lib/message-handlers-db'
import { isThreadLink, reverseThreadLinkId } from '@/modules/unified-inbox/lib/related-threads'

// Removing a link, which is the half of automatic linking that makes the other
// half acceptable. Every automatic link says it was automatic and comes off in
// one click; a guess nobody can undo is not a guess anybody should be making on
// somebody else's behalf.

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.reply')) return errorResponse('Forbidden', 403)

  const { id } = await params
  const link = await getLink(id)
  if (!link) return NextResponse.json({ ok: true })

  // A link hangs off a conversation, and a conversation lives in an inbox with
  // its own guest list. Somebody who cannot open it must not be able to change
  // what its context is either.
  if (link.threadId) {
    const thread = await getThreadDetail(link.threadId)
    const allowed = thread ? await canOpenThread(user, thread) : false
    if (!allowed) return errorResponse('Forbidden', 403)
    await recordEvent(link.threadId, user.id, 'unlinked', {
      moduleName: link.moduleName,
      recordType: link.recordType,
      label: link.label,
    })
    // An automatic link taken off stays off: noted, so offering the message to
    // the listening modules again does not put it back.
    if (link.linkedBy === 'auto') {
      await rememberRemovedAutoLink({
        threadId: link.threadId,
        moduleName: link.moduleName,
        recordType: link.recordType,
        recordId: link.recordId,
        removedBy: user.id,
      })
    }
  }

  await deleteLink(id)

  // A link between two conversations was put on both of them at once (see
  // linkThread in threads/[id]/links), so it comes off both at once. Only where
  // this person may open the other one too: somebody who has since lost sight
  // of it takes it off their side and leaves the other side to whoever can.
  if (link.threadId && isThreadLink(link)) {
    const reverseId = await reverseThreadLinkId(link.threadId, link.recordId)
    const reverse = reverseId ? await getLink(reverseId) : null
    const other = reverse?.threadId ? await getThreadDetail(reverse.threadId) : null
    if (reverse && other && await canOpenThread(user, other)) {
      await recordEvent(other.id, user.id, 'unlinked', {
        moduleName: reverse.moduleName,
        recordType: reverse.recordType,
        label: reverse.label,
      })
      await deleteLink(reverse.id)
    }
  }

  return NextResponse.json({ ok: true })
}
