import type { SessionUser } from '@/lib/auth/session'
import { canViewInbox } from './access'
import { getDraft, getInboxAudience } from './db'
import type { Draft, InboxAudience } from './types'

// Finding one of a colleague's drafts from the Drafts folder under their name,
// for the two things a coverer may do with it: send it out as it stands
// (app/api/drafts/[id]/send) and leave a note on it (app/api/drafts/[id]/notes).
//
// The request names the FOLDER - the owner's own address, which is how the
// screen came to be showing their drafts at all - and whose draft it is comes
// from that, never from the request. Then the same two halves the folder listed
// it by (getDraftOfColleague in lib/db.ts): it is the owner's, and it is filed
// somewhere this reader may open. Anything else is nothing, rather than a
// refusal that says which half failed.

/** One of the folder owner's drafts, if this reader may see it through that
 *  folder, together with the folder it was found through. */
export async function findColleagueDraft(
  user: SessionUser,
  folderInboxId: string,
  draftId: string,
): Promise<{ draft: Draft & { inboxId: string }; folder: InboxAudience } | null> {
  if (!await canViewInbox(user, folderInboxId)) return null
  const folder = await getInboxAudience(folderInboxId)
  if (!folder || folder.kind !== 'individual' || !folder.ownerUserId) return null
  const draft = await getDraft(draftId, folder.ownerUserId)
  const inboxId = draft?.inboxId
  if (!draft || !inboxId || !await canViewInbox(user, inboxId)) return null
  return { draft: { ...draft, inboxId }, folder }
}
