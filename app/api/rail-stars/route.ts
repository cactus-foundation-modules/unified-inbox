import { NextRequest, NextResponse } from 'next/server'
import { getSessionFromCookie } from '@/lib/auth/session'
import { hasPermission } from '@/lib/permissions/check'
import { errorResponse } from '@/lib/utils'
import { parseStarredFolder } from '@/modules/unified-inbox/lib/list'
import { setFolderStarred } from '@/modules/unified-inbox/lib/starred-folders'
import { FolderStarBody } from '@/modules/unified-inbox/lib/validation'

// Starring a folder under a colleague's name, for the person who pressed the
// star - see migrations/083_starred_folders.sql.
//
// Asks for nothing beyond being let into the hub, on the same terms as the
// order of the top of the rail (app/api/rail-order): it is one person's own
// arrangement and nobody else's screen changes. Nothing is checked against the
// addresses either. A star is a key, not access: every folder it points at is
// still asked who may read it when it is opened, and a star on an address the
// person is later taken off simply never matches anything on their rail.
export async function POST(request: NextRequest) {
  const user = await getSessionFromCookie()
  if (!user) return errorResponse('Not authenticated', 401)
  const allowed = await hasPermission(user, 'unifiedinbox.view')
    || await hasPermission(user, 'unifiedinbox.manage')
  if (!allowed) return errorResponse('Forbidden', 403)

  const parsed = FolderStarBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !parseStarredFolder(parsed.data.key)) {
    return errorResponse('That is not a folder that can be starred.')
  }

  const starred = await setFolderStarred(user.id, parsed.data.key, parsed.data.starred)
  return NextResponse.json({ ok: true, starred })
}
