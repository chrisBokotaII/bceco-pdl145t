/**
 * Ephemeral conversation presence (typing / recording).
 * Never persisted as chat messages.
 *
 * - Memory adapter: process-local Map (demo / single-process).
 * - Postgres: shared Neon table so Vercel serverless instances agree.
 */

import { and, eq, gt, ne, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { messagingPresence } from '../db/schema.ts';

export type MessagingPresenceState = 'idle' | 'typing' | 'recording';

export interface PresenceSnapshot {
  userId: string;
  state: MessagingPresenceState;
  updatedAt: number;
}

export const PRESENCE_TTL_MS = 8_000;

const memoryStore = new Map<string, Map<string, PresenceSnapshot>>();

function pruneMemory(conversationId: string): void {
  const byUser = memoryStore.get(conversationId);
  if (!byUser) return;
  const now = Date.now();
  for (const [uid, snap] of byUser) {
    if (snap.state === 'idle' || now - snap.updatedAt > PRESENCE_TTL_MS) {
      byUser.delete(uid);
    }
  }
  if (byUser.size === 0) memoryStore.delete(conversationId);
}

/** Demo / memory-demo adapter — not shared across processes. */
export function setMessagingPresence(
  conversationId: string,
  userId: string,
  state: MessagingPresenceState
): void {
  if (!conversationId || !userId) return;
  if (state === 'idle') {
    const byUser = memoryStore.get(conversationId);
    byUser?.delete(userId);
    if (byUser && byUser.size === 0) memoryStore.delete(conversationId);
    return;
  }
  let byUser = memoryStore.get(conversationId);
  if (!byUser) {
    byUser = new Map();
    memoryStore.set(conversationId, byUser);
  }
  byUser.set(userId, { userId, state, updatedAt: Date.now() });
}

export function getPeerPresence(
  conversationId: string,
  viewerId: string
): { state: MessagingPresenceState; updatedAt: number | null } {
  pruneMemory(conversationId);
  const byUser = memoryStore.get(conversationId);
  if (!byUser) return { state: 'idle', updatedAt: null };
  for (const snap of byUser.values()) {
    if (snap.userId === viewerId) continue;
    if (Date.now() - snap.updatedAt > PRESENCE_TTL_MS) continue;
    return { state: snap.state, updatedAt: snap.updatedAt };
  }
  return { state: 'idle', updatedAt: null };
}

/** Shared Neon-backed presence for Postgres API / Vercel. */
export async function setMessagingPresenceDb(
  conversationId: string,
  userId: string,
  state: MessagingPresenceState
): Promise<void> {
  if (!conversationId || !userId) return;
  const db = getDb();
  if (state === 'idle') {
    await db
      .delete(messagingPresence)
      .where(
        and(
          eq(messagingPresence.conversationId, conversationId),
          eq(messagingPresence.userId, userId)
        )
      );
    return;
  }
  const now = new Date();
  await db
    .insert(messagingPresence)
    .values({
      conversationId,
      userId,
      state,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [messagingPresence.conversationId, messagingPresence.userId],
      set: { state, updatedAt: now },
    });
}

export async function getPeerPresenceDb(
  conversationId: string,
  viewerId: string
): Promise<{ state: MessagingPresenceState; updatedAt: number | null }> {
  const db = getDb();
  const cutoff = new Date(Date.now() - PRESENCE_TTL_MS);
  // Opportunistic cleanup of expired rows for this conversation.
  await db
    .delete(messagingPresence)
    .where(
      and(
        eq(messagingPresence.conversationId, conversationId),
        sql`${messagingPresence.updatedAt} < ${cutoff}`
      )
    );

  const rows = await db
    .select()
    .from(messagingPresence)
    .where(
      and(
        eq(messagingPresence.conversationId, conversationId),
        ne(messagingPresence.userId, viewerId),
        gt(messagingPresence.updatedAt, cutoff),
        ne(messagingPresence.state, 'idle')
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return { state: 'idle', updatedAt: null };
  const state =
    row.state === 'typing' || row.state === 'recording' ? row.state : 'idle';
  return {
    state,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.getTime() : Date.parse(String(row.updatedAt)),
  };
}

/** Test helper — clear all in-memory presence. */
export function __resetMessagingPresenceForTests(): void {
  memoryStore.clear();
}
