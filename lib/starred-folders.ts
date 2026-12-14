import { prisma } from '@/lib/db/prisma'
import { MAX_STARRED_FOLDERS } from './list'

// The folders under colleagues' names that one person has starred
// (migrations/083_starred_folders.sql). Theirs alone, like the order of the top
// of their rail, and kept on the same row.

/** The keys this person has starred, oldest first. */
export async function starredFoldersFor(userId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ starred_folders: string[] }[]>`
    SELECT "starred_folders" FROM "uin_user_rail_order" WHERE "user_id" = ${userId}
  `
  return rows[0]?.starred_folders ?? []
}

/**
 * Star or unstar one folder, and say what is starred afterwards.
 *
 * One statement either way, so two tabs pressing two stars at once both land:
 * the list is changed where it is stored rather than read, edited and written
 * back over the other tab's press. Starring something already starred, or
 * unstarring something that is not, changes nothing. Past the ceiling a new star
 * is not added - the list is a handful of places, not a second rail.
 */
export async function setFolderStarred(userId: string, key: string, starred: boolean): Promise<string[]> {
  const rows = starred
    ? await prisma.$queryRaw<{ starred_folders: string[] }[]>`
        INSERT INTO "uin_user_rail_order" ("user_id", "keys", "starred_folders")
        VALUES (${userId}, ARRAY[]::text[], ARRAY[${key}]::text[])
        ON CONFLICT ("user_id") DO UPDATE
           SET "starred_folders" = CASE
                 WHEN ${key} = ANY ("uin_user_rail_order"."starred_folders")
                   OR cardinality("uin_user_rail_order"."starred_folders") >= ${MAX_STARRED_FOLDERS}
                 THEN "uin_user_rail_order"."starred_folders"
                 ELSE array_append("uin_user_rail_order"."starred_folders", ${key})
               END,
               "updated_at" = now()
        RETURNING "starred_folders"
      `
    : await prisma.$queryRaw<{ starred_folders: string[] }[]>`
        UPDATE "uin_user_rail_order"
           SET "starred_folders" = array_remove("starred_folders", ${key}), "updated_at" = now()
         WHERE "user_id" = ${userId}
        RETURNING "starred_folders"
      `
  return rows[0]?.starred_folders ?? []
}
