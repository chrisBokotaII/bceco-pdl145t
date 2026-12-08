-- Shared ephemeral typing/recording presence (cross-instance safe on Vercel/Neon).
-- Rows expire by updated_at TTL; never treated as chat messages.

CREATE TABLE IF NOT EXISTS "messaging_presence" (
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "state" text NOT NULL DEFAULT 'idle',
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("conversation_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "messaging_presence_updated_idx"
  ON "messaging_presence" ("updated_at");
