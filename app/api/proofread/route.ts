import { NextResponse } from 'next/server'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { ProofreadError, proofreadEmail, proofreadingAvailable } from '@/modules/unified-inbox/lib/proofread'
import { ProofreadBody } from '@/modules/unified-inbox/lib/proofread-schema'

// The spelling and grammar check on an email about to go out.
//
// GET says whether there is one to ask, with no AI call behind it, so the
// composer can find out once as it opens and then skip the whole business on a
// site that has none. POST does the check.
//
// Neither is on the road a message takes to leave: the composer asks, shows the
// answer, and only then calls the ordinary send route. Nothing in here can stop
// a send, and the composer treats every failure as "send anyway if you like".
//
// Same right as sending, because a check is part of sending. The text is not
// stored and not tied to a conversation.
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET() {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.reply')) return errorResponse('Forbidden', 403)
  return NextResponse.json({ available: await proofreadingAvailable() }, { headers: NO_STORE })
}

export async function POST(request: Request) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.reply')) return errorResponse('Forbidden', 403)

  const parsed = ProofreadBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? 'That could not be read.', 400)
  }

  try {
    const { suggestions, warnings } = await proofreadEmail(parsed.data)
    return NextResponse.json({ suggestions, warnings }, { headers: NO_STORE })
  } catch (err) {
    if (err instanceof ProofreadError) return errorResponse(err.message, err.status)
    console.error('[unified-inbox] proofread route failed', err)
    return errorResponse('The check could not be done just now.', 502)
  }
}
