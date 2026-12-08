-- End-to-end encryption: public identity keys + per-conversation wrapped AES keys.

CREATE TABLE IF NOT EXISTS "messaging_user_keys" (
  "user_id" text PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "public_key_spki" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "conversation_key_wraps" (
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "ephemeral_public_key" text NOT NULL,
  "iv" text NOT NULL,
  "ciphertext" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("conversation_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "conversation_key_wraps_user_idx"
  ON "conversation_key_wraps" ("user_id");
