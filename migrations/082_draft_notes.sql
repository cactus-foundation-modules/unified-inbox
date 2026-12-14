-- ---------------------------------------------------------------------------
-- Notes on a draft.
--
-- A colleague covering somebody's post can read their unfinished messages, and
-- the thing they most often want to do with one they are not going to send is
-- say something about it: "the price on the second desk is last year's". A
-- reply has a conversation to say that on; a message that starts one has
-- nowhere at all until it is sent. So a note can be left on the draft itself,
-- for its author to find when they open it.
--
-- When the draft goes out, its notes are moved onto the conversation it went
-- out on as ordinary internal notes (lib/draft-notes.ts, carryDraftNotes), and
-- these rows go with the draft. Thrown away with the draft too: a note about a
-- message nobody is going to send is about nothing.
--
-- Plain words only, the same as the note box on a conversation reads back. The
-- author is kept as SET NULL rather than cascaded, as on uin_messages: a note
-- outlives the account of whoever wrote it.
--
-- Two plain types (TEXT, TIMESTAMP(3)), both already known to the backup
-- serialiser. Idempotent.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "uin_draft_notes" (
    "id"             TEXT         NOT NULL DEFAULT gen_random_uuid()::text,
    "draft_id"       TEXT         NOT NULL,
    "author_user_id" TEXT,
    "body_text"      TEXT         NOT NULL,
    "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uin_draft_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "uin_draft_notes_draft_fk"
        FOREIGN KEY ("draft_id") REFERENCES "uin_drafts" ("id") ON DELETE CASCADE,
    CONSTRAINT "uin_draft_notes_author_fk"
        FOREIGN KEY ("author_user_id") REFERENCES "User" ("id") ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS "uin_draft_notes_draft_idx"
    ON "uin_draft_notes" ("draft_id", "created_at");
