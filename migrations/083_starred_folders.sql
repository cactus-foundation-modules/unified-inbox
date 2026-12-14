-- ---------------------------------------------------------------------------
-- Folders under a colleague's name that this person has starred.
--
-- A colleague's folders - Sam's Drafts, Sam's Sent - hang under Sam's row on
-- the rail and stay folded away until somebody presses the arrow beside it.
-- Somebody covering Sam's post every day wants one or two of them out all the
-- time, so a folder can be starred: it then shows under Sam's row whether the
-- row is open or not, and a starred Drafts or Scheduled folder's messages are
-- listed at the head of All as well (see app/api/rail-stars).
--
-- One person's own arrangement, like the order of the top of their rail - so it
-- lives on that person's rail row as a second list of keys rather than in a
-- table of its own. Keys are the rail's own: `drafts:<inbox id>`,
-- `sent:<inbox id>` and so on. A key naming an address the person is later taken
-- off simply never matches anything.
--
-- TEXT[], which the backup serialiser already knows from "keys" beside it.
-- Idempotent.
-- ---------------------------------------------------------------------------

ALTER TABLE "uin_user_rail_order"
    ADD COLUMN IF NOT EXISTS "starred_folders" TEXT[] NOT NULL DEFAULT ARRAY[]::text[];
