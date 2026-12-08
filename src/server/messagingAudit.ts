import { generateUniqueId } from '../domain/formatters.ts';
import { getDb } from '../db/client.ts';
import { messagingAuditLog } from '../db/schema.ts';

export async function recordMessagingAudit(input: {
  conversationId: string;
  messageId?: string | null;
  actorId: string;
  action: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const db = getDb();
    await db.insert(messagingAuditLog).values({
      id: generateUniqueId('MAL'),
      conversationId: input.conversationId,
      messageId: input.messageId ?? null,
      actorId: input.actorId,
      action: input.action,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      createdAt: new Date(),
    });
  } catch (err) {
    console.error('messaging audit write failed', err);
  }
}
