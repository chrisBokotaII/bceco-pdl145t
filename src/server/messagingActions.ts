/**
 * Message actions: react / pin / star / edit / delete / forward.
 * Mounted under the same auth + participant rules as messagingApi.
 */
import { and, asc, desc, eq, gt, ilike, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Express, NextFunction, Request, Response } from 'express';
import { generateUniqueId } from '../domain/formatters.ts';
import { toChatMessage, toMessageAttachment, toUserProfile } from '../db/mappers.ts';
import { getDb } from '../db/client.ts';
import {
  conversations,
  fieldReports,
  messageAcknowledgements,
  messageDeletesForMe,
  messageEditHistory,
  messagePins,
  messageReactions,
  messages,
  messageStars,
  messageAttachments,
  messagingAuditLog,
  users,
} from '../db/schema.ts';
import type { UserProfile } from '../types/domain.ts';
import { recordMessagingAudit } from './messagingAudit.ts';
import {
  ALLOWED_MESSAGE_REACTIONS,
  MESSAGE_DELETE_EVERYONE_WINDOW_MS,
  MESSAGE_EDIT_WINDOW_MS,
} from './messagingActionConstants.ts';

interface AuthedRequest extends Request {
  user?: UserProfile;
}

type AuthMiddleware = (req: AuthedRequest, res: Response, next: NextFunction) => void;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

async function assertParticipant(conversationId: string, user: UserProfile) {
  const db = getDb();
  const rows = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  const row = rows[0];
  if (!row) throw httpError(404, 'Conversation introuvable.');
  const ok =
    (user.role === 'AGENT_TERRAIN' && row.agentId === user.id) ||
    (user.role === 'COORDINATEUR' && row.coordinatorId === user.id);
  if (!ok) throw httpError(404, 'Conversation introuvable.');
  return row;
}

async function loadMessageOr404(messageId: string) {
  const db = getDb();
  const rows = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!rows[0]) throw httpError(404, 'Message introuvable.');
  return rows[0];
}

export function registerMessagingActionRoutes(
  app: Express,
  opts: { apiPrefix: string; requireAuth: AuthMiddleware }
): void {
  const { apiPrefix, requireAuth } = opts;

  const wrap =
    (fn: (req: AuthedRequest, res: Response) => Promise<void>) =>
    (req: Request, res: Response) => {
      void fn(req as AuthedRequest, res).catch((err) => {
        const status = typeof err?.status === 'number' ? err.status : 500;
        if (status >= 500) console.error(err);
        res.status(status).json({ error: err instanceof Error ? err.message : 'Erreur messagerie.' });
      });
    };

  const react = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const emoji = String(req.body?.emoji ?? '').trim();
    if (!ALLOWED_MESSAGE_REACTIONS.includes(emoji as (typeof ALLOWED_MESSAGE_REACTIONS)[number])) {
      throw httpError(400, 'Réaction non autorisée.');
    }
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');

    const db = getDb();
    const existing = await db
      .select()
      .from(messageReactions)
      .where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.userId, user.id)))
      .limit(1);

    if (existing[0] && existing[0].emoji === emoji) {
      await db.delete(messageReactions).where(eq(messageReactions.id, existing[0].id));
      res.json({ ok: true, removed: true, emoji });
      return;
    }

    const now = new Date();
    if (existing[0]) {
      await db
        .update(messageReactions)
        .set({ emoji, updatedAt: now })
        .where(eq(messageReactions.id, existing[0].id));
    } else {
      await db.insert(messageReactions).values({
        id: generateUniqueId('RXN'),
        messageId,
        userId: user.id,
        emoji,
        createdAt: now,
        updatedAt: now,
      });
    }
    res.json({ ok: true, removed: false, emoji });
  };

  const pin = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');
    const db = getDb();
    const existing = await db
      .select()
      .from(messagePins)
      .where(
        and(eq(messagePins.conversationId, msg.conversationId), eq(messagePins.messageId, messageId))
      )
      .limit(1);
    if (existing[0]) {
      res.json({ ok: true, pinned: true, already: true });
      return;
    }
    await db.insert(messagePins).values({
      id: generateUniqueId('PIN'),
      conversationId: msg.conversationId,
      messageId,
      pinnedBy: user.id,
      pinnedAt: new Date(),
    });
    await recordMessagingAudit({
      conversationId: msg.conversationId,
      messageId,
      actorId: user.id,
      action: 'message.pin',
    });
    res.json({ ok: true, pinned: true });
  };

  const unpin = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    const db = getDb();
    await db
      .delete(messagePins)
      .where(
        and(eq(messagePins.conversationId, msg.conversationId), eq(messagePins.messageId, messageId))
      );
    await recordMessagingAudit({
      conversationId: msg.conversationId,
      messageId,
      actorId: user.id,
      action: 'message.unpin',
    });
    res.json({ ok: true, pinned: false });
  };

  const star = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    const db = getDb();
    const existing = await db
      .select()
      .from(messageStars)
      .where(and(eq(messageStars.messageId, messageId), eq(messageStars.userId, user.id)))
      .limit(1);
    if (existing[0]) {
      await db.delete(messageStars).where(eq(messageStars.id, existing[0].id));
      res.json({ ok: true, starred: false });
      return;
    }
    await db.insert(messageStars).values({
      id: generateUniqueId('STR'),
      userId: user.id,
      messageId,
      conversationId: msg.conversationId,
      starredAt: new Date(),
    });
    res.json({ ok: true, starred: true });
  };

  const edit = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const content = String(req.body?.content ?? '').trim();
    if (!content || content.length > 12000) throw httpError(400, 'Contenu invalide.');
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    if (msg.senderId !== user.id) throw httpError(403, 'Vous ne pouvez modifier que vos messages.');
    if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');
    if (msg.messageType !== 'TEXT') throw httpError(400, 'Seuls les messages texte peuvent être modifiés.');
    const age = Date.now() - new Date(msg.createdAt).getTime();
    if (age > MESSAGE_EDIT_WINDOW_MS) {
      throw httpError(400, 'Délai de modification dépassé (15 minutes).');
    }
    const db = getDb();
    const now = new Date();
    await db.insert(messageEditHistory).values({
      id: generateUniqueId('EDH'),
      messageId,
      previousContent: msg.content,
      editedBy: user.id,
      editedAt: now,
    });
    await db
      .update(messages)
      .set({ content, editedAt: now, updatedAt: now })
      .where(eq(messages.id, messageId));
    await recordMessagingAudit({
      conversationId: msg.conversationId,
      messageId,
      actorId: user.id,
      action: 'message.edit',
    });
    const refreshed = (await db.select().from(messages).where(eq(messages.id, messageId)).limit(1))[0]!;
    res.json({ message: toChatMessage(refreshed, [], { senderName: user.fullName }) });
  };

  const deleteMsg = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const scope = String(req.body?.scope ?? 'me').toLowerCase();
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    const db = getDb();
    const now = new Date();

    if (scope === 'everyone') {
      if (msg.senderId !== user.id) {
        throw httpError(403, 'Vous ne pouvez supprimer pour tous que vos propres messages.');
      }
      const age = Date.now() - new Date(msg.createdAt).getTime();
      if (age > MESSAGE_DELETE_EVERYONE_WINDOW_MS) {
        throw httpError(400, 'Délai de suppression pour tous dépassé (15 minutes).');
      }
      await db
        .update(messages)
        .set({
          content: '',
          deletedForEveryoneAt: now,
          updatedAt: now,
        })
        .where(eq(messages.id, messageId));
      await recordMessagingAudit({
        conversationId: msg.conversationId,
        messageId,
        actorId: user.id,
        action: 'message.delete_everyone',
      });
      res.json({ ok: true, scope: 'everyone' });
      return;
    }

    await db
      .insert(messageDeletesForMe)
      .values({ userId: user.id, messageId, deletedAt: now })
      .onConflictDoNothing();
    await recordMessagingAudit({
      conversationId: msg.conversationId,
      messageId,
      actorId: user.id,
      action: 'message.delete_me',
    });
    res.json({ ok: true, scope: 'me' });
  };

  const forward = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const targetConversationId = String(req.body?.targetConversationId ?? '').trim();
    const clientMessageId = String(req.body?.clientMessageId ?? '').trim();
    if (!targetConversationId || !clientMessageId) {
      throw httpError(400, 'targetConversationId et clientMessageId requis.');
    }
    const msg = await loadMessageOr404(messageId);
    const sourceConv = await assertParticipant(msg.conversationId, user);
    if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');

    // Privacy: Agents never forward. Coordinators only forward own messages.
    if (user.role !== 'COORDINATEUR') {
      throw httpError(403, 'Les agents ne peuvent pas transférer de messages.');
    }
    if (msg.senderId !== user.id) {
      throw httpError(
        403,
        'Seuls les messages que vous avez rédigés peuvent être transférés vers une autre conversation.'
      );
    }
    if (msg.senderRole === 'AGENT_TERRAIN') {
      throw httpError(403, 'Un message d’agent ne peut pas être transféré à un autre agent.');
    }

    const target = await assertParticipant(targetConversationId, user);
    if (target.id === sourceConv.id) {
      throw httpError(400, 'Choisissez une autre conversation.');
    }

    const db = getDb();
    const dup = await db
      .select()
      .from(messages)
      .where(and(eq(messages.senderId, user.id), eq(messages.clientMessageId, clientMessageId)))
      .limit(1);
    if (dup[0]) {
      res.json({ message: toChatMessage(dup[0], [], { senderName: user.fullName }), idempotentReplay: true });
      return;
    }

    if (msg.content.startsWith('BCECO-E2E:v1:')) {
      throw httpError(
        400,
        'Message chiffré : transférez depuis l’application (re-chiffrement E2E côté client).'
      );
    }

    const now = new Date();
    const newId = generateUniqueId('PMG');
    const sender = await db.select().from(users).where(eq(users.id, msg.senderId)).limit(1);
    await db.insert(messages).values({
      id: newId,
      conversationId: targetConversationId,
      senderId: user.id,
      senderRole: user.role,
      messageType: msg.messageType === 'VOICE' ? 'TEXT' : msg.messageType,
      content:
        msg.messageType === 'VOICE'
          ? '[Note vocale — transfert de contenu audio non inclus; renvoyez le fichier si nécessaire]'
          : msg.content,
      clientMessageId,
      projectId: null,
      createdAt: now,
      updatedAt: now,
      sentAt: now,
      deliveredAt: null,
      readAt: null,
      deliveryStatus: 'SENT',
      replyToMessageId: null,
      forwardedFromMessageId: msg.id,
      forwardedFromSenderName: sender[0]?.fullName || user.fullName,
      editedAt: null,
      deletedForEveryoneAt: null,
    });

    // Copy image/file attachments by reusing storage keys only when coordinator authored them.
    if (msg.messageType === 'IMAGE' || msg.messageType === 'FILE') {
      const atts = await db.select().from(messageAttachments).where(eq(messageAttachments.messageId, msg.id));
      for (const att of atts) {
        await db.insert(messageAttachments).values({
          id: generateUniqueId('MAT'),
          messageId: newId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          fileSize: att.fileSize,
          storageKey: att.storageKey,
          durationMs: att.durationMs,
          createdAt: now,
        });
      }
    }

    await db
      .update(conversations)
      .set({ updatedAt: now, lastMessageAt: now })
      .where(eq(conversations.id, targetConversationId));

    const row = (await db.select().from(messages).where(eq(messages.id, newId)).limit(1))[0]!;
    const atts = await db.select().from(messageAttachments).where(eq(messageAttachments.messageId, newId));
    const mapped = atts.map((a) =>
      toMessageAttachment(a, `${apiPrefix}/messages/attachments/${encodeURIComponent(a.id)}/content`)
    );
    res.status(201).json({
      message: toChatMessage(row, mapped, { senderName: user.fullName }),
    });
  };

  const listPins = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const db = getDb();
    const pins = await db
      .select()
      .from(messagePins)
      .where(eq(messagePins.conversationId, conversationId))
      .orderBy(asc(messagePins.pinnedAt));
    res.json({
      pins: pins.map((p) => ({
        id: p.id,
        messageId: p.messageId,
        pinnedBy: p.pinnedBy,
        pinnedAt: p.pinnedAt.toISOString(),
      })),
    });
  };

  const listStars = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const stars = await db
      .select()
      .from(messageStars)
      .where(eq(messageStars.userId, user.id))
      .orderBy(asc(messageStars.starredAt));
    res.json({
      stars: stars.map((s) => ({
        id: s.id,
        messageId: s.messageId,
        conversationId: s.conversationId,
        starredAt: s.starredAt.toISOString(),
      })),
    });
  };

  const reactionUsers = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    const db = getDb();
    const rows = await db.select().from(messageReactions).where(eq(messageReactions.messageId, messageId));
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const profiles =
      userIds.length === 0
        ? []
        : await db.select().from(users).where(inArray(users.id, userIds));
    const map = new Map(profiles.map((p) => [p.id, toUserProfile(p)]));
    res.json({
      reactions: rows.map((r) => ({
        emoji: r.emoji,
        userId: r.userId,
        userName: map.get(r.userId)?.fullName || r.userId,
      })),
    });
  };

  const acknowledge = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const messageId = String(req.params.messageId ?? '').trim();
    const msg = await loadMessageOr404(messageId);
    await assertParticipant(msg.conversationId, user);
    const db = getDb();
    const rows = await db
      .select()
      .from(messageAcknowledgements)
      .where(eq(messageAcknowledgements.messageId, messageId))
      .limit(1);
    const ack = rows[0];
    if (!ack) throw httpError(404, 'Aucune demande d’accusé de réception.');
    if (ack.requiredFrom !== user.id) {
      throw httpError(403, 'Vous n’êtes pas le destinataire de cette confirmation.');
    }
    if (ack.acknowledgedAt) {
      res.json({ ok: true, already: true, acknowledgedAt: ack.acknowledgedAt.toISOString() });
      return;
    }
    const now = new Date();
    await db
      .update(messageAcknowledgements)
      .set({ acknowledgedAt: now, acknowledgedBy: user.id })
      .where(eq(messageAcknowledgements.id, ack.id));
    await recordMessagingAudit({
      conversationId: msg.conversationId,
      messageId,
      actorId: user.id,
      action: 'message.acknowledge',
    });
    res.json({ ok: true, acknowledgedAt: now.toISOString() });
  };

  const search = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const q = String(req.query.q ?? '').trim().slice(0, 120);
    const messageType = String(req.query.messageType ?? '').trim().toUpperCase();
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    const before = String(req.query.before ?? '').trim();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
    const db = getDb();
    const filters = [eq(messages.conversationId, conversationId), isNull(messages.deletedForEveryoneAt)];
    if (q) filters.push(ilike(messages.content, `%${q.replace(/[%_]/g, '\\$1')}%`));
    if (messageType === 'VOICE' || messageType === 'IMAGE' || messageType === 'FILE' || messageType === 'TEXT') {
      filters.push(eq(messages.messageType, messageType));
    }
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) filters.push(gt(messages.createdAt, d));
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) filters.push(lt(messages.createdAt, d));
    }
    if (before) {
      const d = new Date(before);
      if (!Number.isNaN(d.getTime())) filters.push(lt(messages.createdAt, d));
    }
    const rows = await db
      .select()
      .from(messages)
      .where(and(...filters))
      .orderBy(desc(messages.createdAt))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const enriched = await enrichMessagesForViewer(page.reverse(), user, apiPrefix);
    res.json({
      messages: enriched,
      nextBefore: rows.length > limit ? rows[limit - 1]?.createdAt.toISOString() : null,
    });
  };

  const listAudit = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    if (user.role !== 'COORDINATEUR') throw httpError(403, 'Audit réservé au Coordonnateur.');
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const db = getDb();
    const rows = await db
      .select()
      .from(messagingAuditLog)
      .where(eq(messagingAuditLog.conversationId, conversationId))
      .orderBy(desc(messagingAuditLog.createdAt))
      .limit(100);
    res.json({
      audit: rows.map((r) => ({
        id: r.id,
        conversationId: r.conversationId,
        messageId: r.messageId,
        actorId: r.actorId,
        action: r.action,
        metadata: r.metadataJson ? JSON.parse(r.metadataJson) : null,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  };

  const markUnread = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const db = getDb();
    // Re-open unread badge: clear readAt on the latest peer message(s).
    const peerMsgs = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), ne(messages.senderId, user.id)))
      .orderBy(desc(messages.createdAt))
      .limit(5);
    for (const m of peerMsgs) {
      if (m.readAt) {
        await db
          .update(messages)
          .set({
            readAt: null,
            deliveryStatus: m.deliveredAt ? 'DELIVERED' : 'SENT',
            updatedAt: new Date(),
          })
          .where(eq(messages.id, m.id));
      }
    }
    await recordMessagingAudit({
      conversationId,
      actorId: user.id,
      action: 'conversation.mark_unread',
    });
    res.json({ ok: true });
  };

  const clearForMe = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const db = getDb();
    const rows = await db.select().from(messages).where(eq(messages.conversationId, conversationId));
    const now = new Date();
    for (const m of rows) {
      await db
        .insert(messageDeletesForMe)
        .values({ userId: user.id, messageId: m.id, deletedAt: now })
        .onConflictDoNothing();
    }
    await recordMessagingAudit({
      conversationId,
      actorId: user.id,
      action: 'conversation.clear_for_me',
      metadata: { count: rows.length },
    });
    res.json({ ok: true, cleared: rows.length });
  };

  app.post(`${apiPrefix}/messages/:messageId/react`, requireAuth, wrap(react));
  app.post(`${apiPrefix}/messages/:messageId/pin`, requireAuth, wrap(pin));
  app.delete(`${apiPrefix}/messages/:messageId/pin`, requireAuth, wrap(unpin));
  app.post(`${apiPrefix}/messages/:messageId/star`, requireAuth, wrap(star));
  app.patch(`${apiPrefix}/messages/:messageId`, requireAuth, wrap(edit));
  app.post(`${apiPrefix}/messages/:messageId/delete`, requireAuth, wrap(deleteMsg));
  app.post(`${apiPrefix}/messages/:messageId/forward`, requireAuth, wrap(forward));
  app.post(`${apiPrefix}/messages/:messageId/acknowledge`, requireAuth, wrap(acknowledge));
  app.get(`${apiPrefix}/messages/conversations/:id/pins`, requireAuth, wrap(listPins));
  app.get(`${apiPrefix}/messages/conversations/:id/search`, requireAuth, wrap(search));
  app.get(`${apiPrefix}/messages/conversations/:id/audit`, requireAuth, wrap(listAudit));
  app.post(`${apiPrefix}/messages/conversations/:id/unread`, requireAuth, wrap(markUnread));
  app.post(`${apiPrefix}/messages/conversations/:id/clear`, requireAuth, wrap(clearForMe));
  app.get(`${apiPrefix}/messages/stars`, requireAuth, wrap(listStars));
  app.get(`${apiPrefix}/messages/:messageId/reactions`, requireAuth, wrap(reactionUsers));
}

export async function enrichMessagesForViewer(
  rows: (typeof messages.$inferSelect)[],
  viewer: UserProfile,
  apiPrefix: string
) {
  if (!rows.length) return [] as ReturnType<typeof toChatMessage>[];
  const db = getDb();
  const ids = rows.map((r) => r.id);

  const hidden = await db
    .select()
    .from(messageDeletesForMe)
    .where(and(eq(messageDeletesForMe.userId, viewer.id), inArray(messageDeletesForMe.messageId, ids)));
  const hiddenSet = new Set(hidden.map((h) => h.messageId));

  const visible = rows.filter((r) => !hiddenSet.has(r.id));
  if (!visible.length) return [];

  const visibleIds = visible.map((v) => v.id);
  const reactionRows = await db
    .select()
    .from(messageReactions)
    .where(inArray(messageReactions.messageId, visibleIds));
  const pinRows = await db
    .select()
    .from(messagePins)
    .where(inArray(messagePins.messageId, visibleIds));
  const starRows = await db
    .select()
    .from(messageStars)
    .where(and(eq(messageStars.userId, viewer.id), inArray(messageStars.messageId, visibleIds)));

  const pinByMsg = new Map(pinRows.map((p) => [p.messageId, p]));
  const starSet = new Set(starRows.map((s) => s.messageId));

  const ackRows = await db
    .select()
    .from(messageAcknowledgements)
    .where(inArray(messageAcknowledgements.messageId, visibleIds));
  const ackByMsg = new Map(ackRows.map((a) => [a.messageId, a]));

  const reportIds = [
    ...new Set(visible.map((v) => v.fieldReportId).filter(Boolean) as string[]),
  ];
  const reportRows =
    reportIds.length === 0
      ? []
      : await db.select().from(fieldReports).where(inArray(fieldReports.id, reportIds));
  const reportMap = new Map(reportRows.map((r) => [r.id, r]));

  const replyIds = [
    ...new Set(visible.map((v) => v.replyToMessageId).filter(Boolean) as string[]),
  ];
  const replyRows =
    replyIds.length === 0
      ? []
      : await db.select().from(messages).where(inArray(messages.id, replyIds));
  const replyMap = new Map(replyRows.map((r) => [r.id, r]));

  const pinActorIds = pinRows.map((p) => p.pinnedBy);
  const senderIds = [
    ...new Set([
      ...visible.map((v) => v.senderId),
      ...replyRows.map((r) => r.senderId),
      ...pinActorIds,
    ]),
  ];
  const senderRows = await db.select().from(users).where(inArray(users.id, senderIds));
  const senderMap = new Map(senderRows.map((s) => [s.id, toUserProfile(s)]));

  const result = [];
  for (const row of visible) {
    const atts = await db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, row.id));
    const mappedAtts = atts.map((a) =>
      toMessageAttachment(a, `${apiPrefix}/messages/attachments/${encodeURIComponent(a.id)}/content`)
    );

    const rx = reactionRows.filter((r) => r.messageId === row.id);
    const byEmoji = new Map<string, { count: number; userIds: string[]; reactedByMe: boolean }>();
    for (const r of rx) {
      const cur = byEmoji.get(r.emoji) || { count: 0, userIds: [], reactedByMe: false };
      cur.count += 1;
      cur.userIds.push(r.userId);
      if (r.userId === viewer.id) cur.reactedByMe = true;
      byEmoji.set(r.emoji, cur);
    }

    const replySrc = row.replyToMessageId ? replyMap.get(row.replyToMessageId) : null;
    const pin = pinByMsg.get(row.id);
    const ack = ackByMsg.get(row.id);
    const report = row.fieldReportId ? reportMap.get(row.fieldReportId) : null;
    result.push(
      toChatMessage(row, mappedAtts, {
        senderName: senderMap.get(row.senderId)?.fullName,
        pinned: Boolean(pin),
        pinInfo: pin
          ? {
              pinnedBy: pin.pinnedBy,
              pinnedByName: senderMap.get(pin.pinnedBy)?.fullName,
              pinnedAt: pin.pinnedAt.toISOString(),
            }
          : null,
        starredByMe: starSet.has(row.id),
        fieldReportLabel: report
          ? `${report.matrixNumber} · ${report.status}`
          : null,
        acknowledgement: ack
          ? {
              id: ack.id,
              requestedBy: ack.requestedBy,
              requiredFrom: ack.requiredFrom,
              acknowledgedAt: ack.acknowledgedAt?.toISOString() ?? null,
              acknowledgedBy: ack.acknowledgedBy ?? null,
              pendingForMe: ack.requiredFrom === viewer.id && !ack.acknowledgedAt,
            }
          : null,
        reactions: [...byEmoji.entries()].map(([emoji, v]) => ({
          emoji,
          count: v.count,
          reactedByMe: v.reactedByMe,
          userIds: v.userIds,
        })),
        replyTo: replySrc
          ? {
              id: replySrc.id,
              senderId: replySrc.senderId,
              senderName: senderMap.get(replySrc.senderId)?.fullName,
              content: replySrc.deletedForEveryoneAt
                ? 'Message supprimé'
                : replySrc.content.slice(0, 160) ||
                  (replySrc.messageType === 'VOICE' ? 'Note vocale' : 'Pièce jointe'),
              messageType: replySrc.messageType as any,
              deleted: Boolean(replySrc.deletedForEveryoneAt),
            }
          : null,
      })
    );
  }
  return result;
}
