/**
 * Private Agent ↔ Coordinator messaging routes.
 * Mounted under /api/v1 and /api/demo with identical authorization rules.
 */
import { and, asc, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { Express, NextFunction, Request, Response } from 'express';
import { generateUniqueId } from '../domain/formatters.ts';
import {
  toChatMessage,
  toConversationSummary,
  toMessageAttachment,
  toUserProfile,
} from '../db/mappers.ts';
import { getDb } from '../db/client.ts';
import {
  assignments,
  conversations,
  fieldReports,
  messageAcknowledgements,
  messageAttachments,
  messages,
  projects,
  users,
} from '../db/schema.ts';
import type {
  ChatMessage,
  ConversationSummary,
  MessageType,
  UserProfile,
  UserRole,
} from '../types/domain.ts';
import { storeImageDataUrl, readPrivateBlob, detectImageKind } from './blobStore.ts';
import { isProduction } from './env.ts';
import { recordMessagingAudit } from './messagingAudit.ts';
import { getPeerPresenceDb, setMessagingPresenceDb } from './messagingPresence.ts';
import { enrichMessagesForViewer, registerMessagingActionRoutes } from './messagingActions.ts';
import { registerMessagingE2eRoutes } from './messagingE2e.ts';
import type { MessagingPresenceState } from '../types/domain.ts';
import { E2E_PREFIX, E2E_PREVIEW_PLACEHOLDER } from '../domain/e2eCrypto.ts';

const MAX_CONTENT_LEN = 12000;
const MAX_ATTACHMENT_BYTES = Math.floor(4.5 * 1024 * 1024);
const MAX_VOICE_BYTES = 5 * 1024 * 1024;
const MAX_VOICE_DURATION_MS = 10 * 60 * 1000;
const ALLOWED_ATTACHMENT_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
  'application/octet-stream',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
]);

function messagePreview(content: string, hasAttachment: boolean): string {
  if (content.startsWith(E2E_PREFIX)) return E2E_PREVIEW_PLACEHOLDER;
  return content.slice(0, 120) || (hasAttachment ? 'Pièce jointe' : '');
}

function detectAudioKind(buffer: Buffer): { mimeType: string; ext: string } | null {
  if (buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { mimeType: 'audio/webm', ext: 'webm' };
  }
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { mimeType: 'audio/ogg', ext: 'ogg' };
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { mimeType: 'audio/mp4', ext: 'm4a' };
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).toString('ascii') === 'ID3') {
    return { mimeType: 'audio/mpeg', ext: 'mp3' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) {
    return { mimeType: 'audio/mpeg', ext: 'mp3' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return { mimeType: 'audio/wav', ext: 'wav' };
  }
  return null;
}

interface AuthedRequest extends Request {
  user?: UserProfile;
}

type AuthMiddleware = (req: AuthedRequest, res: Response, next: NextFunction) => void;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

function attachmentContentPath(attachmentId: string, apiPrefix: string): string {
  return `${apiPrefix}/messages/attachments/${encodeURIComponent(attachmentId)}/content`;
}

async function assertParticipant(
  conversationId: string,
  user: UserProfile
): Promise<typeof conversations.$inferSelect> {
  const db = getDb();
  const rows = await db.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  const row = rows[0];
  // Uniform 404 for missing OR non-participant — avoid authenticated ID enumeration.
  if (!row) throw httpError(404, 'Conversation introuvable.');
  const isParticipant =
    (user.role === 'AGENT_TERRAIN' && row.agentId === user.id) ||
    (user.role === 'COORDINATEUR' && row.coordinatorId === user.id);
  if (!isParticipant) throw httpError(404, 'Conversation introuvable.');
  return row;
}

async function resolveActiveCoordinator(): Promise<UserProfile> {
  const db = getDb();
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.role, 'COORDINATEUR'), eq(users.isActive, true)))
    .orderBy(asc(users.createdAt));
  const live = rows.filter(
    (r) => !(isProduction() && (r.isDemoData || r.email.endsWith('@pd145t.test')))
  );
  // Production: never fall back to demo/test coordinators.
  const pick = isProduction() ? live[0] : live[0] ?? rows[0];
  if (!pick) throw httpError(503, 'Aucun coordonnateur actif disponible.');
  return toUserProfile(pick);
}

async function assertAgentAccessible(agentId: string): Promise<UserProfile> {
  const db = getDb();
  const rows = await db.select().from(users).where(eq(users.id, agentId)).limit(1);
  const row = rows[0];
  if (!row || row.role !== 'AGENT_TERRAIN') throw httpError(404, 'Agent introuvable.');
  if (!row.isActive) throw httpError(400, 'Cet agent est désactivé.');
  if (isProduction() && (row.isDemoData || row.email.endsWith('@pd145t.test'))) {
    throw httpError(404, 'Agent introuvable.');
  }
  return toUserProfile(row);
}

async function assertProjectReadable(user: UserProfile, projectId: string | null | undefined) {
  if (!projectId) return null;
  const db = getDb();
  const rows = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  const project = rows[0];
  if (!project) throw httpError(400, 'Projet introuvable.');
  if (user.role === 'COORDINATEUR') {
    return project;
  }
  const active = await db
    .select()
    .from(assignments)
    .where(
      and(
        eq(assignments.agentId, user.id),
        eq(assignments.projectId, projectId),
        eq(assignments.status, 'ACTIVE')
      )
    )
    .limit(1);
  if (!active[0]) throw httpError(403, 'Projet non autorisé pour cet agent.');
  return project;
}

async function loadAttachments(
  messageId: string,
  apiPrefix: string
): Promise<ReturnType<typeof toMessageAttachment>[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(messageAttachments)
    .where(eq(messageAttachments.messageId, messageId));
  return rows.map((r) => toMessageAttachment(r, attachmentContentPath(r.id, apiPrefix)));
}

async function enrichConversation(
  row: typeof conversations.$inferSelect,
  viewer: UserProfile,
  apiPrefix: string
): Promise<ConversationSummary> {
  const db = getDb();
  const peerId = viewer.role === 'COORDINATEUR' ? row.agentId : row.coordinatorId;
  const peerRows = await db.select().from(users).where(eq(users.id, peerId)).limit(1);
  const peer = peerRows[0] ? toUserProfile(peerRows[0]) : {
    id: peerId,
    email: '',
    fullName: 'Utilisateur',
    role: (viewer.role === 'COORDINATEUR' ? 'AGENT_TERRAIN' : 'COORDINATEUR') as UserRole,
    phone: '',
    functionTitle: '',
    provinceScope: '',
    isActive: true,
    isDemoData: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const unreadRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, row.id),
        ne(messages.senderId, viewer.id),
        isNull(messages.readAt)
      )
    );
  const unreadCount = Number(unreadRows[0]?.count ?? 0);

  const lastMsg = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, row.id))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  const last = lastMsg[0];
  let hasAttachment = false;
  if (last) {
    const att = await db
      .select({ id: messageAttachments.id })
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, last.id))
      .limit(1);
    hasAttachment = Boolean(att[0]);
  }

  let projectLabel: string | null = null;
  const projectId = last?.projectId ?? row.projectId;
  if (projectId) {
    const pRows = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (pRows[0]) {
      projectLabel = `${pRows[0].matrixNumber} — ${pRows[0].projectName}`;
    }
  }

  void apiPrefix;
  const urgentRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, row.id),
        eq(messages.isUrgent, true),
        isNull(messages.deletedForEveryoneAt)
      )
    );
  return toConversationSummary(row, viewer, peer, {
    unreadCount,
    hasUrgent: Number(urgentRows[0]?.count ?? 0) > 0,
    lastMessagePreview: last ? messagePreview(last.content, hasAttachment) : undefined,
    lastMessageSenderId: last?.senderId,
    hasAttachment,
    projectLabel,
  });
}

export function registerMessagingRoutes(
  app: Express,
  opts: {
    apiPrefix: '/api/v1' | '/api/demo';
    requireAuth: AuthMiddleware;
  }
): void {
  const { apiPrefix, requireAuth } = opts;

  const listConversations = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const unreadOnly = String(req.query.unread ?? '') === '1' || String(req.query.unread) === 'true';

    const rows =
      user.role === 'COORDINATEUR'
        ? await db
            .select()
            .from(conversations)
            .where(eq(conversations.coordinatorId, user.id))
            .orderBy(desc(conversations.lastMessageAt), desc(conversations.updatedAt))
        : await db
            .select()
            .from(conversations)
            .where(eq(conversations.agentId, user.id))
            .orderBy(desc(conversations.lastMessageAt), desc(conversations.updatedAt));

    let summaries = await Promise.all(rows.map((r) => enrichConversation(r, user, apiPrefix)));
    if (q) {
      summaries = summaries.filter(
        (s) =>
          s.peerName.toLowerCase().includes(q) ||
          (s.projectLabel ?? '').toLowerCase().includes(q) ||
          (s.lastMessagePreview ?? '').toLowerCase().includes(q)
      );
    }
    if (unreadOnly) {
      summaries = summaries.filter((s) => s.unreadCount > 0);
    }
    res.json({ conversations: summaries });
  };

  const openConversation = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const body = req.body ?? {};
    const projectId =
      body.projectId === null || body.projectId === undefined || body.projectId === ''
        ? null
        : String(body.projectId);

    let agentId: string;
    let coordinatorId: string;

    if (user.role === 'AGENT_TERRAIN') {
      agentId = user.id;
      const coord = await resolveActiveCoordinator();
      coordinatorId = coord.id;
      if (body.agentId && String(body.agentId) !== user.id) {
        throw httpError(403, 'Un agent ne peut ouvrir une conversation que pour lui-même.');
      }
      if (body.coordinatorId && String(body.coordinatorId) !== coordinatorId) {
        // Ignore client-supplied coordinator; always bind to active coordinator.
      }
    } else if (user.role === 'COORDINATEUR') {
      coordinatorId = user.id;
      agentId = String(body.agentId ?? '').trim();
      if (!agentId) throw httpError(400, 'agentId requis.');
      await assertAgentAccessible(agentId);
    } else {
      throw httpError(403, 'Rôle non autorisé.');
    }

    await assertProjectReadable(user, projectId);

    const existing = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.agentId, agentId), eq(conversations.coordinatorId, coordinatorId)))
      .limit(1);

    if (existing[0]) {
      if (projectId && existing[0].projectId !== projectId) {
        await db
          .update(conversations)
          .set({ projectId, updatedAt: new Date() })
          .where(eq(conversations.id, existing[0].id));
        const refreshed = (
          await db.select().from(conversations).where(eq(conversations.id, existing[0].id)).limit(1)
        )[0]!;
        res.json({ conversation: await enrichConversation(refreshed, user, apiPrefix) });
        return;
      }
      res.json({ conversation: await enrichConversation(existing[0], user, apiPrefix) });
      return;
    }

    const now = new Date();
    const id = generateUniqueId('THR');
    await db.insert(conversations).values({
      id,
      agentId,
      coordinatorId,
      projectId,
      createdAt: now,
      updatedAt: now,
      lastMessageAt: null,
    });
    const row = (await db.select().from(conversations).where(eq(conversations.id, id)).limit(1))[0]!;
    res.status(201).json({ conversation: await enrichConversation(row, user, apiPrefix) });
  };

  const listMessages = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const db = getDb();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const before = typeof req.query.before === 'string' ? req.query.before : '';

    const conditions = [eq(messages.conversationId, conversationId)];
    if (before) {
      conditions.push(sql`${messages.createdAt} < ${new Date(before)}`);
    }

    const rows = await db
      .select()
      .from(messages)
      .where(and(...conditions))
      .orderBy(desc(messages.createdAt))
      .limit(limit);

    // Recipient device sync acknowledgement → DELIVERED (never fabricate; only when listed).
    const now = new Date();
    const undelivered = rows.filter(
      (m) => m.senderId !== user.id && !m.deliveredAt && !m.readAt && m.deliveryStatus === 'SENT'
    );
    if (undelivered.length) {
      await db
        .update(messages)
        .set({ deliveredAt: now, deliveryStatus: 'DELIVERED', updatedAt: now })
        .where(
          and(
            eq(messages.conversationId, conversationId),
            ne(messages.senderId, user.id),
            isNull(messages.deliveredAt),
            isNull(messages.readAt),
            eq(messages.deliveryStatus, 'SENT')
          )
        );
      for (const m of undelivered) {
        m.deliveredAt = now;
        m.deliveryStatus = 'DELIVERED';
        m.updatedAt = now;
      }
    }

    const chronological = [...rows].reverse();
    const result = await enrichMessagesForViewer(chronological, user, apiPrefix);
    res.json({ messages: result });
  };

  const sendMessage = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    const conv = await assertParticipant(conversationId, user);
    const db = getDb();
    const body = req.body ?? {};

    const clientMessageId = String(body.clientMessageId ?? '').trim();
    if (!clientMessageId || clientMessageId.length > 128) {
      throw httpError(400, 'clientMessageId requis (max 128 caractères).');
    }

    const existing = await db
      .select()
      .from(messages)
      .where(and(eq(messages.senderId, user.id), eq(messages.clientMessageId, clientMessageId)))
      .limit(1);
    if (existing[0]) {
      if (existing[0].conversationId !== conversationId) {
        throw httpError(409, 'Identifiant de message déjà utilisé pour une autre conversation.');
      }
      const attachments = await loadAttachments(existing[0].id, apiPrefix);
      res.json({
        message: toChatMessage(existing[0], attachments, { senderName: user.fullName }),
        idempotentReplay: true,
      });
      return;
    }

    const content = String(body.content ?? '').trim();
    const messageType = (String(body.messageType ?? 'TEXT').toUpperCase() || 'TEXT') as MessageType;
    if (!['TEXT', 'IMAGE', 'FILE', 'VOICE'].includes(messageType)) {
      throw httpError(400, 'Type de message invalide.');
    }
    if (content.length > MAX_CONTENT_LEN) {
      throw httpError(400, `Message trop long (maximum ${MAX_CONTENT_LEN} caractères).`);
    }

    const projectId =
      body.projectId === null || body.projectId === undefined || body.projectId === ''
        ? null
        : String(body.projectId);
    await assertProjectReadable(user, projectId);

    const attachmentPayloads = Array.isArray(body.attachments) ? body.attachments : [];
    if (attachmentPayloads.length > 3) {
      throw httpError(400, 'Maximum 3 pièces jointes par message.');
    }
    if (!content && attachmentPayloads.length === 0) {
      throw httpError(400, 'Le message doit contenir du texte ou une pièce jointe.');
    }

    const replyToMessageIdRaw = String(body.replyToMessageId ?? '').trim();
    let replyToMessageId: string | null = null;
    if (replyToMessageIdRaw) {
      const replyRows = await db
        .select()
        .from(messages)
        .where(eq(messages.id, replyToMessageIdRaw))
        .limit(1);
      const reply = replyRows[0];
      if (!reply || reply.conversationId !== conversationId) {
        throw httpError(400, 'Message de réponse introuvable dans cette conversation.');
      }
      replyToMessageId = reply.id;
    }

    const isUrgent = Boolean(body.isUrgent);
    const requiresAcknowledgement = Boolean(body.requiresAcknowledgement);
    let fieldReportId: string | null = null;
    const fieldReportRaw = String(body.fieldReportId ?? '').trim();
    if (fieldReportRaw) {
      const reportRows = await db
        .select()
        .from(fieldReports)
        .where(eq(fieldReports.id, fieldReportRaw))
        .limit(1);
      const report = reportRows[0];
      if (!report) throw httpError(404, 'Fiche de terrain introuvable.');
      if (user.role === 'AGENT_TERRAIN' && report.agentId !== user.id) {
        throw httpError(403, 'Cette fiche ne vous est pas accessible.');
      }
      if (user.role === 'COORDINATEUR') {
        // Coordinator may reference reports from the conversation's agent only.
        if (report.agentId !== conv.agentId) {
          throw httpError(403, 'Fiche hors périmètre de cette conversation.');
        }
      }
      fieldReportId = report.id;
    }

    const now = new Date();
    const messageId = generateUniqueId('PMG');
    const hasVoiceIntent =
      messageType === 'VOICE' ||
      attachmentPayloads.some((a: { mimeType?: string }) =>
        String(a?.mimeType ?? '')
          .toLowerCase()
          .startsWith('audio/')
      );
    const resolvedType: MessageType =
      hasVoiceIntent && !content
        ? 'VOICE'
        : attachmentPayloads.length && !content
          ? messageType === 'FILE'
            ? 'FILE'
            : 'IMAGE'
          : 'TEXT';

    await db.insert(messages).values({
      id: messageId,
      conversationId,
      senderId: user.id,
      senderRole: user.role,
      messageType: resolvedType,
      content,
      clientMessageId,
      projectId: projectId ?? conv.projectId,
      createdAt: now,
      updatedAt: now,
      sentAt: now,
      deliveredAt: null,
      readAt: null,
      deliveryStatus: 'SENT',
      replyToMessageId,
      forwardedFromMessageId: null,
      forwardedFromSenderName: null,
      editedAt: null,
      deletedForEveryoneAt: null,
      isUrgent,
      fieldReportId,
      requiresAcknowledgement,
    });

    if (requiresAcknowledgement) {
      const requiredFrom = user.id === conv.agentId ? conv.coordinatorId : conv.agentId;
      await db.insert(messageAcknowledgements).values({
        id: generateUniqueId('ACK'),
        messageId,
        conversationId,
        requestedBy: user.id,
        requiredFrom,
        acknowledgedAt: null,
        acknowledgedBy: null,
        createdAt: now,
      });
    }

    await recordMessagingAudit({
      conversationId,
      messageId,
      actorId: user.id,
      action: 'message.create',
      metadata: { isUrgent, requiresAcknowledgement, fieldReportId, replyToMessageId },
    });

    for (const raw of attachmentPayloads) {
      const dataUrl = String(raw?.dataUrl ?? '');
      const fileName = String(raw?.fileName ?? 'fichier').slice(0, 180);
      const declaredMime = String(raw?.mimeType ?? '').toLowerCase();
      const durationRaw = Number(raw?.durationMs);
      const durationMs =
        Number.isFinite(durationRaw) && durationRaw > 0
          ? Math.min(MAX_VOICE_DURATION_MS, Math.round(durationRaw))
          : null;
      if (!dataUrl.startsWith('data:')) {
        throw httpError(400, 'Pièce jointe invalide (data URL requis).');
      }
      if (
        declaredMime &&
        !ALLOWED_ATTACHMENT_MIME.has(declaredMime) &&
        !declaredMime.startsWith('image/') &&
        !declaredMime.startsWith('audio/')
      ) {
        throw httpError(400, 'Type de fichier non autorisé.');
      }

      const base64Idx = dataUrl.indexOf('base64,');
      if (base64Idx < 0) throw httpError(400, 'Encodage pièce jointe invalide.');
      const buffer = Buffer.from(dataUrl.slice(base64Idx + 7), 'base64');
      if (buffer.byteLength === 0) {
        throw httpError(400, 'Taille de pièce jointe invalide.');
      }

      const isE2eBlob =
        declaredMime === 'application/octet-stream' ||
        fileName.startsWith('e2e-') ||
        content.startsWith(E2E_PREFIX);
      const isPdf =
        !isE2eBlob &&
        (declaredMime === 'application/pdf' ||
          (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-'));
      const imageKind = isE2eBlob ? null : detectImageKind(buffer);
      const audioKind = isE2eBlob ? null : detectAudioKind(buffer);

      if (!isE2eBlob && !isPdf && !imageKind && !audioKind) {
        throw httpError(400, 'Seuls JPEG, PNG, WebP, PDF et notes vocales audio sont acceptés.');
      }

      const maxBytes = audioKind ? MAX_VOICE_BYTES : MAX_ATTACHMENT_BYTES;
      if (buffer.byteLength > maxBytes) {
        throw httpError(
          400,
          audioKind
            ? 'Note vocale trop volumineuse (maximum 5 Mo).'
            : 'Taille de pièce jointe invalide (maximum ~4,5 Mo).'
        );
      }

      const attachmentId = generateUniqueId('MAT');
      let storageKey: string;
      let mimeType: string;
      let fileSize: number;

      if (isE2eBlob) {
        if (isProduction() && !process.env.BLOB_READ_WRITE_TOKEN) {
          throw httpError(503, 'Stockage fichier indisponible.');
        }
        if (process.env.BLOB_READ_WRITE_TOKEN) {
          const { put } = await import('@vercel/blob');
          const blob = await put(`message-attachments/${user.id}/${attachmentId}.bin`, buffer, {
            access: 'private',
            contentType: 'application/octet-stream',
            token: process.env.BLOB_READ_WRITE_TOKEN,
            allowOverwrite: true,
          });
          storageKey = blob.url;
        } else {
          storageKey = `data:application/octet-stream;base64,${buffer.toString('base64')}`;
        }
        mimeType = 'application/octet-stream';
        fileSize = buffer.byteLength;
      } else if (audioKind) {
        if (isProduction() && !process.env.BLOB_READ_WRITE_TOKEN) {
          throw httpError(503, 'Stockage audio indisponible.');
        }
        if (process.env.BLOB_READ_WRITE_TOKEN) {
          const { put } = await import('@vercel/blob');
          const blob = await put(
            `message-attachments/${user.id}/${attachmentId}.${audioKind.ext}`,
            buffer,
            {
              access: 'private',
              contentType: audioKind.mimeType,
              token: process.env.BLOB_READ_WRITE_TOKEN,
              allowOverwrite: true,
            }
          );
          storageKey = blob.url;
        } else {
          storageKey = `data:${audioKind.mimeType};base64,${buffer.toString('base64')}`;
        }
        mimeType = audioKind.mimeType;
        fileSize = buffer.byteLength;
      } else if (isPdf) {
        if (isProduction() && !process.env.BLOB_READ_WRITE_TOKEN) {
          throw httpError(503, 'Stockage fichier indisponible.');
        }
        if (process.env.BLOB_READ_WRITE_TOKEN) {
          const { put } = await import('@vercel/blob');
          const blob = await put(`message-attachments/${user.id}/${attachmentId}.pdf`, buffer, {
            access: 'private',
            contentType: 'application/pdf',
            token: process.env.BLOB_READ_WRITE_TOKEN,
            allowOverwrite: true,
          });
          storageKey = blob.url;
        } else {
          storageKey = `data:application/pdf;base64,${buffer.toString('base64')}`;
        }
        mimeType = 'application/pdf';
        fileSize = buffer.byteLength;
      } else {
        const stored = await storeImageDataUrl({
          dataUrl,
          pathname: `message-attachments/${user.id}/${attachmentId}.jpg`,
          contentType: declaredMime || undefined,
        });
        storageKey = stored.storageUrl;
        mimeType = stored.contentType;
        fileSize = stored.sizeBytes;
      }

      const captionRaw = String(raw?.caption ?? '').trim();
      await db.insert(messageAttachments).values({
        id: attachmentId,
        messageId,
        fileName: audioKind && !fileName.includes('.') ? `note-vocale.${audioKind.ext}` : fileName,
        mimeType,
        fileSize,
        storageKey,
        durationMs: audioKind || isE2eBlob ? durationMs : null,
        caption: isE2eBlob ? null : captionRaw ? captionRaw.slice(0, 500) : null,
        createdAt: now,
      });
    }

    await setMessagingPresenceDb(conversationId, user.id, 'idle');

    await db
      .update(conversations)
      .set({
        updatedAt: now,
        lastMessageAt: now,
        ...(projectId ? { projectId } : {}),
      })
      .where(eq(conversations.id, conversationId));

    const row = (await db.select().from(messages).where(eq(messages.id, messageId)).limit(1))[0]!;
    const attachments = await loadAttachments(messageId, apiPrefix);
    res.status(201).json({
      message: toChatMessage(row, attachments, { senderName: user.fullName }),
      idempotentReplay: false,
    });
  };

  const markRead = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const db = getDb();
    const now = new Date();
    // Authoritative READ — never set blue ticks without this path.
    await db
      .update(messages)
      .set({
        readAt: now,
        deliveredAt: now,
        deliveryStatus: 'READ',
        updatedAt: now,
      })
      .where(
        and(
          eq(messages.conversationId, conversationId),
          ne(messages.senderId, user.id),
          isNull(messages.readAt)
        )
      );
    const unreadRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          ne(messages.senderId, user.id),
          isNull(messages.readAt)
        )
      );
    res.json({ ok: true, unreadCount: Number(unreadRows[0]?.count ?? 0) });
  };

  const unreadCount = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const db = getDb();
    const convFilter =
      user.role === 'COORDINATEUR'
        ? eq(conversations.coordinatorId, user.id)
        : eq(conversations.agentId, user.id);
    const convRows = await db.select({ id: conversations.id }).from(conversations).where(convFilter);
    if (!convRows.length) {
      res.json({ unreadCount: 0 });
      return;
    }
    const counts = await Promise.all(
      convRows.map(async (c) => {
        const rows = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, c.id),
              ne(messages.senderId, user.id),
              isNull(messages.readAt)
            )
          );
        return Number(rows[0]?.count ?? 0);
      })
    );
    res.json({ unreadCount: counts.reduce((a, b) => a + b, 0) });
  };

  const setPresence = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const raw = String(req.body?.state ?? 'idle').toLowerCase();
    const state: MessagingPresenceState =
      raw === 'typing' || raw === 'recording' || raw === 'idle' ? raw : 'idle';
    // Shared Neon store — required for multi-instance Vercel reliability.
    await setMessagingPresenceDb(conversationId, user.id, state);
    res.json({ ok: true, state });
  };

  const getPresence = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const conversationId = String(req.params.id ?? '').trim();
    await assertParticipant(conversationId, user);
    const peer = await getPeerPresenceDb(conversationId, user.id);
    res.json({
      state: peer.state,
      updatedAt: peer.updatedAt ? new Date(peer.updatedAt).toISOString() : null,
    });
  };

  const serveAttachment = async (req: AuthedRequest, res: Response) => {
    const user = req.user!;
    const attachmentId = String(req.params.attachmentId ?? '').trim();
    const db = getDb();
    const rows = await db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.id, attachmentId))
      .limit(1);
    const att = rows[0];
    if (!att) {
      res.status(404).json({ error: 'Pièce jointe introuvable.' });
      return;
    }
    const msgRows = await db.select().from(messages).where(eq(messages.id, att.messageId)).limit(1);
    const msg = msgRows[0];
    if (!msg) {
      res.status(404).json({ error: 'Pièce jointe introuvable.' });
      return;
    }
    try {
      await assertParticipant(msg.conversationId, user);
    } catch {
      // Same 404 as missing attachment — do not reveal existence via 403.
      res.status(404).json({ error: 'Pièce jointe introuvable.' });
      return;
    }

    if (att.storageKey.startsWith('data:')) {
      const base64Idx = att.storageKey.indexOf('base64,');
      const buf = Buffer.from(att.storageKey.slice(base64Idx + 7), 'base64');
      res.setHeader('Content-Type', att.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).send(buf);
      return;
    }

    const privateBlob = await readPrivateBlob(att.storageKey);
    if (!privateBlob) {
      res.status(404).json({ error: 'Contenu indisponible.' });
      return;
    }
    res.setHeader('Content-Type', privateBlob.contentType || att.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    const reader = privateBlob.stream.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    res.status(200).send(Buffer.concat(chunks.map((c) => Buffer.from(c))));
  };

  const wrap =
    (fn: (req: AuthedRequest, res: Response) => Promise<void>) =>
    (req: Request, res: Response) => {
      void fn(req as AuthedRequest, res).catch((err) => {
        const status = typeof err?.status === 'number' ? err.status : 500;
        if (status >= 500) console.error(err);
        res.status(status).json({ error: err instanceof Error ? err.message : 'Erreur messagerie.' });
      });
    };

  app.get(`${apiPrefix}/messages/conversations`, requireAuth, wrap(listConversations));
  app.post(`${apiPrefix}/messages/conversations`, requireAuth, wrap(openConversation));
  app.get(`${apiPrefix}/messages/conversations/:id/messages`, requireAuth, wrap(listMessages));
  app.post(`${apiPrefix}/messages/conversations/:id/messages`, requireAuth, wrap(sendMessage));
  app.post(`${apiPrefix}/messages/conversations/:id/read`, requireAuth, wrap(markRead));
  app.post(`${apiPrefix}/messages/conversations/:id/presence`, requireAuth, wrap(setPresence));
  app.get(`${apiPrefix}/messages/conversations/:id/presence`, requireAuth, wrap(getPresence));
  app.get(`${apiPrefix}/messages/unread-count`, requireAuth, wrap(unreadCount));
  app.get(
    `${apiPrefix}/messages/attachments/:attachmentId/content`,
    requireAuth,
    wrap(serveAttachment)
  );

  registerMessagingActionRoutes(app, { apiPrefix, requireAuth });
  registerMessagingE2eRoutes(app, { apiPrefix, requireAuth });
}
