-- Private Agent ↔ Coordinator messaging (one conversation per agent–coordinator pair).

CREATE TABLE IF NOT EXISTS "conversations" (
  "id" text PRIMARY KEY NOT NULL,
  "agent_id" text NOT NULL REFERENCES "users"("id"),
  "coordinator_id" text NOT NULL REFERENCES "users"("id"),
  "project_id" text REFERENCES "projects"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_message_at" timestamp with time zone
);

CREATE UNIQUE INDEX IF NOT EXISTS "conversations_agent_coord_uidx"
  ON "conversations" ("agent_id", "coordinator_id");
CREATE INDEX IF NOT EXISTS "conversations_agent_idx" ON "conversations" ("agent_id");
CREATE INDEX IF NOT EXISTS "conversations_coord_idx" ON "conversations" ("coordinator_id");
CREATE INDEX IF NOT EXISTS "conversations_last_msg_idx" ON "conversations" ("last_message_at");

CREATE TABLE IF NOT EXISTS "messages" (
  "id" text PRIMARY KEY NOT NULL,
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "sender_id" text NOT NULL REFERENCES "users"("id"),
  "sender_role" text NOT NULL,
  "message_type" text NOT NULL DEFAULT 'TEXT',
  "content" text NOT NULL DEFAULT '',
  "client_message_id" text NOT NULL,
  "project_id" text REFERENCES "projects"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_at" timestamp with time zone DEFAULT now() NOT NULL,
  "read_at" timestamp with time zone,
  "delivery_status" text NOT NULL DEFAULT 'SENT'
);

CREATE UNIQUE INDEX IF NOT EXISTS "messages_client_msg_uidx"
  ON "messages" ("sender_id", "client_message_id");
CREATE INDEX IF NOT EXISTS "messages_conversation_created_idx"
  ON "messages" ("conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "messages_unread_idx"
  ON "messages" ("conversation_id", "read_at");

CREATE TABLE IF NOT EXISTS "message_attachments" (
  "id" text PRIMARY KEY NOT NULL,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "file_name" text NOT NULL,
  "mime_type" text NOT NULL,
  "file_size" integer NOT NULL DEFAULT 0,
  "storage_key" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "message_attachments_message_idx"
  ON "message_attachments" ("message_id");
