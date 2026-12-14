-- ---------------------------------------------------------------------------
-- Finding a conversation by when it began.
--
-- A conversation's address in the inbox is its subject and the moment it was
-- started, to the millisecond, rather than its id (lib/list.ts, threadUrlKey).
-- Opening one looks the time up (lib/thread-url.ts), and without an index on
-- it that is a pass over every conversation the site has ever had, on every
-- conversation anybody opens.
--
-- An index and nothing else: no new column, no new type, nothing for the
-- backup serialiser to learn. Idempotent.
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS "uin_threads_created_at_idx"
    ON "uin_threads" ("created_at");
