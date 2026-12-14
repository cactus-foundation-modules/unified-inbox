import { NextRequest, NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { getSessionFromCookie } from '@/lib/auth/session'
import { getSiteUrlOrNull } from '@/lib/config/env'
import { hasPermission } from '@/lib/permissions/check'
import { publicOrigin } from '@/lib/security/public-origin'
import { errorResponse } from '@/lib/utils'
import { canOpenThread } from '@/modules/unified-inbox/lib/access'
import { findColleagueDraft } from '@/modules/unified-inbox/lib/colleague-drafts'
import { draftsOnThreadByOthers, getDraft, getThread } from '@/modules/unified-inbox/lib/db'
import { draftPreviewHtml } from '@/modules/unified-inbox/lib/draft-preview'
import { buildMessageDocument, messageDocumentCsp, originOf } from '@/modules/unified-inbox/lib/message-document'
import type { Draft } from '@/modules/unified-inbox/lib/types'

// A draft's writing as the email it would become, as a whole document, for the
// same sealed frame every message is shown in (E16 - see the message body route
// beside this one, which this follows line for line). It is how a colleague's
// draft shows a quoted product as the card the customer would get rather than
// as a line of run-together words. See lib/draft-preview.ts.
//
// WHO MAY. Whoever may already read the draft, asked here on this request:
//
//   Its author.
//
//   A colleague reading it from the Drafts folder under its author's name -
//   ?inbox= names that folder, and findColleagueDraft settles it exactly as the
//   send-it-for-them route does.
//
//   Anybody who can open the conversation a reply draft answers - ?thread=
//   names it. The conversation already shows that reader whose reply is half
//   written and what it says (draftsOnThreadByOthers); this is the same words,
//   drawn properly.
//
// Anything else finds nothing.

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.view')) return errorResponse('Forbidden', 403)

  const { id } = await params
  const folderId = request.nextUrl.searchParams.get('inbox')
  const threadId = request.nextUrl.searchParams.get('thread')

  let draft: Draft | null = await getDraft(id, user.id)
  if (!draft && folderId) {
    draft = (await findColleagueDraft(user, folderId, id))?.draft ?? null
  }
  if (!draft && threadId) {
    const thread = await getThread(threadId)
    if (thread && await canOpenThread(user, thread)) {
      draft = (await draftsOnThreadByOthers(thread.id, user.id)).find((d) => d.id === id) ?? null
    }
  }
  if (!draft) return errorResponse('That draft is not here any more.', 404)

  const nonce = nanoid(16)
  const document = buildMessageDocument({
    html: await draftPreviewHtml(draft),
    nonce,
    collapseQuoted: true,
    centred: false,
  })
  const origins = [publicOrigin(request), originOf(getSiteUrlOrNull())]

  return new NextResponse(document, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': messageDocumentCsp(nonce, origins),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  })
}
