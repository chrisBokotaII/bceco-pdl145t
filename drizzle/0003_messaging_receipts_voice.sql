-- Delivery / read receipts + voice-note metadata for Agent ↔ Coordinator messaging.

ALTER TABLE "messages"
  ADD COLUMN IF NOT EXISTS "delivered_at" timestamp with time zone;

-- Existing rows remain SENT until a recipient device acknowledges them.
-- READ is authoritative via read_at + delivery_status='READ'.

ALTER TABLE "message_attachments"
  ADD COLUMN IF NOT EXISTS "duration_ms" integer;
