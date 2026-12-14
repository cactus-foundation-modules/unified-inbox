import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { canOpenThread } from '@/modules/unified-inbox/lib/access'
import { getThreadDetail, recordEvent, recordLink, threadHasLink } from '@/modules/unified-inbox/lib/db'
import { confirmReference, linkRelatedRecords, suggestRecords } from '@/modules/unified-inbox/lib/adapters'
import { buildThreadContextQuery } from '@/modules/unified-inbox/lib/identity'
import type { LinkKind } from '@/modules/unified-inbox/lib/linking'
import {
  ignoreThreadSuggestion, suggestThreads, THREAD_LINK_MODULE, THREAD_LINK_TYPE, threadToLink,
} from '@/modules/unified-inbox/lib/related-threads'

// Adding a record to a conversation as context, by hand.
//
// Somebody types the reference and the owning module is asked whether it holds
// one - the same confirmation the automatic linker uses, so a typo comes back
// as "nothing here has that number" rather than as a link to nothing. A link
// added this way is marked `user`, which is what stops the linker second
// guessing it later.
//
// Another conversation is attached the same way, as kind 'thread' with the
// conversation's id for its reference - see lib/related-threads.ts.

const Body = z.object({
  kind: z.enum(['order', 'po', 'quote', 'thread']),
  reference: z.string().trim().min(1).max(60),
  /** "Not this one", from the bar under the header that offers a conversation
   *  unasked. Only means anything for kind 'thread'. */
  ignore: z.literal(true).optional(),
})

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.reply')) return errorResponse('Forbidden', 403)

  const { id } = await params
  const thread = await getThreadDetail(id)
  if (!thread) return errorResponse('That conversation is no longer here.', 404)
  if (!await canOpenThread(user, thread)) return errorResponse('Forbidden', 403)

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return errorResponse('Type the reference you want to add.')

  if (parsed.data.kind === 'thread') {
    if (parsed.data.ignore) {
      const done = await ignoreThreadSuggestion(user, id, parsed.data.reference)
      return done ? NextResponse.json({ ok: true }) : errorResponse('That conversation is no longer here.', 404)
    }
    return await linkThread(user, id, parsed.data.reference)
  }

  const kind = parsed.data.kind as LinkKind
  const target = await confirmReference(kind, parsed.data.reference)
  if (!target) {
    return errorResponse(`Nothing on this site has the reference ${parsed.data.reference}.`, 404)
  }
  if (await threadHasLink(id, target.moduleName, target.recordType, target.recordId)) {
    return NextResponse.json({ ok: true, message: 'That is already there.' })
  }

  await recordLink({
    threadId: id,
    personId: null,
    moduleName: target.moduleName,
    recordType: target.recordType,
    recordId: target.recordId,
    label: target.label,
    confidence: 100,
    linkedBy: 'user',
  })
  await recordEvent(id, user.id, 'linked', { label: target.label, moduleName: target.moduleName })
  // The order behind a purchase order, or the purchase orders behind an order,
  // come with it - see linkRelatedRecords.
  await linkRelatedRecords(id, target)

  return NextResponse.json({ ok: true, label: target.label })
}

/**
 * The records somebody could mean, for picking one off a list.
 *
 * Typing a number in full is fine when you have the number in front of you and
 * a fair way from fine when the supplier's email says "the desks" and the order
 * is one of six open with them. Nothing typed is a browse rather than an empty
 * answer, and whoever is on the other end of the conversation decides what
 * comes first in it.
 *
 * Gated on the same permission as adding, because a list of the site's
 * orders is a thing worth having to be allowed to see, and each source is
 * gated again on its own module's permission inside `suggestRecords`.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  if (!await hasPermission(user, 'unifiedinbox.reply')) return errorResponse('Forbidden', 403)

  const { id } = await params
  const thread = await getThreadDetail(id)
  if (!thread) return errorResponse('That conversation is no longer here.', 404)
  if (!await canOpenThread(user, thread)) return errorResponse('Forbidden', 403)

  const kind = request.nextUrl.searchParams.get('kind')
  if (kind !== 'order' && kind !== 'po' && kind !== 'quote' && kind !== 'thread') {
    return errorResponse('Say what kind of record you are after.')
  }

  if (kind === 'thread') {
    // Longer than a record number, because what is typed here is a search -
    // an address, a phrase out of somebody's email.
    const term = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 120)
    // `strong=1` is the bar under the header asking whether anything is worth
    // offering unasked - at most one conversation, and only a near-certain one.
    const mode = request.nextUrl.searchParams.get('strong') === '1' ? 'strong' : 'browse'
    try {
      const records = await suggestThreads(user, id, thread.personId, term, mode)
      return NextResponse.json({ records }, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      // A picker that cannot fill is an empty list and a line in the log, not a
      // broken menu over the conversation somebody is answering.
      console.error('[unified-inbox] could not list conversations to attach:', err)
      return NextResponse.json({ records: [] }, { headers: { 'Cache-Control': 'no-store' } })
    }
  }

  const term = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 60)

  // Ranked by whoever is ON the conversation, not only by the one person it was
  // matched to: a supplier answering from a shared address, or a thread nobody
  // was ever matched to, still has an address worth ranking by. See
  // buildThreadContextQuery.
  const query = await buildThreadContextQuery(id, thread.personId)
  const records = await suggestRecords(user, kind, term, query)

  return NextResponse.json(
    {
      records: records.map((r) => ({
        reference: r.reference,
        label: r.label,
        detail: r.detail,
        status: r.status,
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * Attaching another conversation to this one, and this one to it.
 *
 * Both ways round, because the link is a fact about the pair: the supplier's
 * answer belongs beside the customer's email as much as the customer's email
 * belongs beside the supplier's answer. Both halves are the person's own
 * choice, so neither carries the "found automatically" tag. Nobody may attach a
 * conversation they could not open themselves - threadToLink asks.
 */
async function linkThread(
  user: NonNullable<Awaited<ReturnType<typeof getSessionFromCookie>>>,
  threadId: string,
  otherId: string,
): Promise<Response> {
  const other = await threadToLink(user, threadId, otherId)
  if (!other) return errorResponse('That conversation cannot be attached here.', 404)
  if (await threadHasLink(threadId, THREAD_LINK_MODULE, THREAD_LINK_TYPE, other.id)) {
    return NextResponse.json({ ok: true, message: 'That is already there.' })
  }
  // This conversation as the other one will name it.
  const self = await threadToLink(user, other.id, threadId)

  await recordLink({
    threadId,
    personId: null,
    moduleName: THREAD_LINK_MODULE,
    recordType: THREAD_LINK_TYPE,
    recordId: other.id,
    label: other.label,
    confidence: 100,
    linkedBy: 'user',
  })
  await recordEvent(threadId, user.id, 'linked', { label: other.label, moduleName: THREAD_LINK_MODULE })

  if (self && !await threadHasLink(other.id, THREAD_LINK_MODULE, THREAD_LINK_TYPE, threadId)) {
    await recordLink({
      threadId: other.id,
      personId: null,
      moduleName: THREAD_LINK_MODULE,
      recordType: THREAD_LINK_TYPE,
      recordId: threadId,
      label: self.label,
      confidence: 100,
      linkedBy: 'user',
    })
    await recordEvent(other.id, user.id, 'linked', { label: self.label, moduleName: THREAD_LINK_MODULE })
  }

  return NextResponse.json({ ok: true, label: other.label })
}
