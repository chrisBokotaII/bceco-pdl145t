-- Operational messaging: urgent, field-report refs, acknowledgements, audit, attachment captions.

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "is_urgent" boolean NOT NULL DEFAULT false;

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "field_report_id" text REFERENCES "field_reports"("id") ON DELETE SET NULL;

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "requires_acknowledgement" boolean NOT NULL DEFAULT false;

ALTER TABLE "message_attachments"
  ADD COLUMN IF NOT EXISTS "caption" text;

CREATE INDEX IF NOT EXISTS "messages_urgent_idx"
  ON "messages" ("conversation_id") WHERE "is_urgent" = true;

CREATE INDEX IF NOT EXISTS "messages_field_report_idx"
  ON "messages" ("field_report_id");

CREATE INDEX IF NOT EXISTS "messages_content_search_idx"
  ON "messages" ("conversation_id", "created_at");

CREATE TABLE IF NOT EXISTS "message_acknowledgements" (
  "id" text PRIMARY KEY NOT NULL,
  "message_id" text NOT NULL REFERENCES "messages"("id") ON DELETE CASCADE,
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "requested_by" text NOT NULL REFERENCES "users"("id"),
  "required_from" text NOT NULL REFERENCES "users"("id"),
  "acknowledged_at" timestamp with time zone,
  "acknowledged_by" text REFERENCES "users"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "message_acknowledgements_msg_uidx"
  ON "message_acknowledgements" ("message_id");
CREATE INDEX IF NOT EXISTS "message_acknowledgements_required_idx"
  ON "message_acknowledgements" ("required_from", "acknowledged_at");

CREATE TABLE IF NOT EXISTS "messaging_audit_log" (
  "id" text PRIMARY KEY NOT NULL,
  "conversation_id" text NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "message_id" text REFERENCES "messages"("id") ON DELETE SET NULL,
  "actor_id" text NOT NULL REFERENCES "users"("id"),
  "action" text NOT NULL,
  "metadata_json" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "messaging_audit_conversation_idx"
  ON "messaging_audit_log" ("conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "messaging_audit_actor_idx"
  ON "messaging_audit_log" ("actor_id", "created_at");
