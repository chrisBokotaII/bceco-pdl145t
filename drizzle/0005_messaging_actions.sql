-- Message actions: reply, react, pin, star, edit, delete, forward metadata.

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "reply_to_message_id" text REFERENCES "messages"("id") ON DELETE SET NULL;

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "forwarded_from_message_id" text REFERENCES "messages"("id") ON DELETE SET NULL;

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "forwarded_from_sender_name" text;

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "edited_at" timestamp with time zone;

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "deleted_for_everyone_at" timestamp with time zone;

CREATE INDEX IF NOT EXISTS "messages_reply_to_idx" ON "messages" ("reply_to_message_id");

CREATE TABLE IF NOT EXISTS "message_reactions" (
  "id" text PRIMARY KEY NOT NULL,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "emoji" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "message_reactions_user_msg_uidx"
  ON "message_reactions" ("message_id", "user_id");
CREATE INDEX IF NOT EXISTS "message_reactions_message_idx"
  ON "message_reactions" ("message_id");

CREATE TABLE IF NOT EXISTS "message_pins" (
  "id" text PRIMARY KEY NOT NULL,
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "pinned_by" text NOT NULL REFERENCES "users"("id"),
  "pinned_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "message_pins_conv_msg_uidx"
  ON "message_pins" ("conversation_id", "message_id");
CREATE INDEX IF NOT EXISTS "message_pins_conversation_idx"
  ON "message_pins" ("conversation_id");

CREATE TABLE IF NOT EXISTS "message_stars" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "starred_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "message_stars_user_msg_uidx"
  ON "message_stars" ("user_id", "message_id");
CREATE INDEX IF NOT EXISTS "message_stars_user_idx"
  ON "message_stars" ("user_id");

CREATE TABLE IF NOT EXISTS "message_edit_history" (
  "id" text PRIMARY KEY NOT NULL,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "previous_content" text NOT NULL,
  "edited_by" text NOT NULL REFERENCES "users"("id"),
  "edited_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "message_edit_history_message_idx"
  ON "message_edit_history" ("message_id");

CREATE TABLE IF NOT EXISTS "message_deletes_for_me" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "deleted_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "message_id")
);
