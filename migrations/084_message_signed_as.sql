-- ---------------------------------------------------------------------------
-- Whose message it is, when that is not whoever pressed Send.
--
-- "author_user_id" on an outgoing message has always been the person who
-- pressed the button. When a colleague sends Sarah's draft out for her, the
-- email is signed as Sarah and the conversation said somebody else had written
-- it. This is the other half: whose name the message went out in. Who pressed
-- Send stays exactly where it was, so both can be said.
--
-- Null on everything nobody can answer it for - post collected off a mail
-- server, a module's own mail - and null reads as "the same as the author".
--
-- TEXT, which the backup serialiser already knows. Idempotent.
-- ---------------------------------------------------------------------------

ALTER TABLE "uin_messages"
    ADD COLUMN IF NOT EXISTS "signed_as_user_id" TEXT;

-- DROP then ADD: ADD CONSTRAINT has no IF NOT EXISTS.
ALTER TABLE "uin_messages" DROP CONSTRAINT IF EXISTS "uin_messages_signed_as_user_fk";
ALTER TABLE "uin_messages" ADD CONSTRAINT "uin_messages_signed_as_user_fk"
    FOREIGN KEY ("signed_as_user_id") REFERENCES "User" ("id") ON DELETE SET NULL;

-- What has already gone, where the answer is certain: an address that is one
-- person's own signs as them whoever presses Send. Mail sent for somebody from
-- a SHARED address is left null, because the draft that said whose it was went
-- when the email did - the screen says a colleague's rather than guessing.
UPDATE "uin_messages" m
   SET "signed_as_user_id" = i."owner_user_id"
  FROM "uin_inboxes" i, "User" u
 WHERE i."id" = m."inbox_id"
   AND u."id" = i."owner_user_id"
   AND i."kind" = 'individual'
   AND m."direction" = 'out'
   AND m."author_user_id" IS NOT NULL
   AND m."author_user_id" <> i."owner_user_id"
   AND m."signed_as_user_id" IS NULL;
