/**
 * In-memory Agent ↔ Coordinator messaging for the isolated demo adapter (/api/demo).
 * Mirrors authorization rules of messagingApi.ts without requiring Postgres.
 */
import type { Express, NextFunction, Request, Response } from 'express';
import { generateUniqueId } from '../domain/formatters.ts';
import type {
  ChatMessage,
  ConversationSummary,
  MessageAttachment,
  MessageDeliveryStatus,
  MessageReactionSummary,
  MessageType,
  MessagingPresenceState,
  UserProfile,
  UserRole,
} from '../types/domain.ts';
import {
  ALLOWED_MESSAGE_REACTIONS,
  MESSAGE_DELETE_EVERYONE_WINDOW_MS,
  MESSAGE_EDIT_WINDOW_MS,
} from '../domain/messagingActions.ts';
import { getPeerPresence, setMessagingPresence } from './messagingPresence.ts';
import { E2E_PREFIX, E2E_PREVIEW_PLACEHOLDER } from '../domain/e2eCrypto.ts';

const MAX_CONTENT_LEN = 12000;
const MAX_ATTACHMENT_BYTES = Math.floor(4.5 * 1024 * 1024);
const MAX_VOICE_BYTES = 5 * 1024 * 1024;

export interface MemoryConversation {
  id: string;
  agentId: string;
  coordinatorId: string;
  projectId?: string | null;
  createdAt: string;
  updatedAt: string;
  lastMessageAt?: string | null;
}

export interface MemoryMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderRole: UserRole;
  messageType: MessageType;
  content: string;
  clientMessageId: string;
  projectId?: string | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string;
  deliveredAt?: string | null;
  readAt?: string | null;
  deliveryStatus: MessageDeliveryStatus;
  replyToMessageId?: string | null;
  forwardedFromMessageId?: string | null;
  forwardedFromSenderName?: string | null;
  editedAt?: string | null;
  deletedForEveryoneAt?: string | null;
  isUrgent?: boolean;
  fieldReportId?: string | null;
  requiresAcknowledgement?: boolean;
}

export interface MemoryAck {
  id: string;
  messageId: string;
  conversationId: string;
  requestedBy: string;
  requiredFrom: string;
  acknowledgedAt?: string | null;
  acknowledgedBy?: string | null;
  createdAt: string;
}

export interface MemoryAttachment {
  id: string;
  messageId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  storageKey: string;
  durationMs?: number | null;
  createdAt: string;
}

export interface MemoryReaction {
  id: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryPin {
  id: string;
  conversationId: string;
  messageId: string;
  pinnedBy: string;
  pinnedAt: string;
}

export interface MemoryStar {
  id: string;
  userId: string;
  messageId: string;
  conversationId: string;
  starredAt: string;
}

export interface MemoryEditHistory {
  id: string;
  messageId: string;
  previousContent: string;
  editedBy: string;
  editedAt: string;
}

export interface MemoryDeleteForMe {
  userId: string;
  messageId: string;
  deletedAt: string;
}

export interface MemoryUserKey {
  userId: string;
  publicKeySpki: string;
  updatedAt: string;
}

export interface MemoryKeyWrap {
  conversationId: string;
  userId: string;
  ephemeralPublicKey: string;
  iv: string;
  ciphertext: string;
  updatedAt: string;
}

export interface MemoryMessagingState {
  conversations: MemoryConversation[];
  messages: MemoryMessage[];
  attachments: MemoryAttachment[];
  reactions: MemoryReaction[];
  pins: MemoryPin[];
  stars: MemoryStar[];
  editHistory: MemoryEditHistory[];
  deletesForMe: MemoryDeleteForMe[];
  acknowledgements: MemoryAck[];
  userKeys?: MemoryUserKey[];
  keyWraps?: MemoryKeyWrap[];
}

interface AuthedRequest extends Request {
  demoUser?: UserProfile;
}

type AuthMiddleware = (req: AuthedRequest, res: Response, next: NextFunction) => void;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

export function createEmptyMessagingState(): MemoryMessagingState {
  return {
    conversations: [],
    messages: [],
    attachments: [],
    reactions: [],
    pins: [],
    stars: [],
    editHistory: [],
    deletesForMe: [],
    acknowledgements: [],
  };
}

export function registerMemoryMessagingRoutes(
  app: Express,
  opts: {
    requireAuth: AuthMiddleware;
    getUsers: () => UserProfile[];
    getProjects: () => { id: string; matrixNumber: string; projectName: string }[];
    getActiveAssignments: () => { agentId: string; projectId: string; status: string }[];
    getState: () => MemoryMessagingState;
    persist: () => void;
  }
): void {
  const apiPrefix = '/api/demo';

  const attachmentUrl = (id: string) =>
    `${apiPrefix}/messages/attachments/${encodeURIComponent(id)}/content`;

  const assertParticipant = (conversationId: string, user: UserProfile): MemoryConversation => {
    const row = opts.getState().conversations.find((c) => c.id === conversationId);
    // Uniform 404 for missing OR non-participant — avoid authenticated ID enumeration.
    if (!row) throw httpError(404, 'Conversation introuvable.');
    const ok =
      (user.role === 'AGENT_TERRAIN' && row.agentId === user.id) ||
      (user.role === 'COORDINATEUR' && row.coordinatorId === user.id);
    if (!ok) throw httpError(404, 'Conversation introuvable.');
    return row;
  };

  const resolveCoordinator = (): UserProfile => {
    const coord = opts
      .getUsers()
      .filter((u) => u.role === 'COORDINATEUR' && u.isActive)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (!coord) throw httpError(404, 'Aucun coordonnateur actif disponible.');
    return coord;
  };

  const assertAgent = (agentId: string): UserProfile => {
    const agent = opts.getUsers().find((u) => u.id === agentId && u.role === 'AGENT_TERRAIN');
    if (!agent) throw httpError(404, 'Agent introuvable.');
    if (!agent.isActive) throw httpError(400, 'Cet agent est désactivé.');
    return agent;
  };

  const assertProject = (user: UserProfile, projectId: string | null | undefined) => {
    if (!projectId) return;
    const project = opts.getProjects().find((p) => p.id === projectId);
    if (!project) throw httpError(400, 'Projet introuvable.');
    if (user.role === 'COORDINATEUR') return;
    const ok = opts
      .getActiveAssignments()
      .some((a) => a.agentId === user.id && a.projectId === projectId && a.status === 'ACTIVE');
    if (!ok) throw httpError(403, 'Projet non autorisé pour cet agent.');
  };

  const enrich = (row: MemoryConversation, viewer: UserProfile): ConversationSummary => {
    const peerId = viewer.role === 'COORDINATEUR' ? row.agentId : row.coordinatorId;
    const peer =
      opts.getUsers().find((u) => u.id === peerId) ??
      ({
        id: peerId,
        email: '',
        fullName: 'Utilisateur',
        role: (viewer.role === 'COORDINATEUR' ? 'AGENT_TERRAIN' : 'COORDINATEUR') as UserRole,
        phone: '',
        functionTitle: '',
        provinceScope: '',
        isActive: true,
        isDemoData: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } satisfies UserProfile);

    const state = opts.getState();
    const convMessages = state.messages
      .filter((m) => m.conversationId === row.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const last = convMessages[0];
    const unreadCount = convMessages.filter((m) => m.senderId !== viewer.id && !m.readAt).length;
    const hasAttachment = last
      ? state.attachments.some((a) => a.messageId === last.id)
      : false;
    const projectId = last?.projectId ?? row.projectId;
    const project = projectId ? opts.getProjects().find((p) => p.id === projectId) : undefined;

    return {
      id: row.id,
      agentId: row.agentId,
      coordinatorId: row.coordinatorId,
      projectId: row.projectId ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      lastMessageAt: row.lastMessageAt ?? null,
      peerId,
      peerName: peer.fullName,
      peerRole: peer.role,
      peerAvatarUrl: peer.avatarUrl,
      peerProvinceScope: peer.provinceScope,
      lastMessagePreview: last
        ? last.content.startsWith(E2E_PREFIX)
          ? E2E_PREVIEW_PLACEHOLDER
          : last.content.slice(0, 120) || (hasAttachment ? 'Pièce jointe' : '')
        : undefined,
      lastMessageSenderId: last?.senderId,
      unreadCount,
      hasAttachment,
      projectLabel: project ? `${project.matrixNumber} — ${project.projectName}` : null,
      hasUrgent: convMessages.some((m) => m.isUrgent && !m.deletedForEveryoneAt),
    };
  };

  const ensureActionCollections = (state: MemoryMessagingState) => {
    if (!state.reactions) state.reactions = [];
    if (!state.pins) state.pins = [];
    if (!state.stars) state.stars = [];
    if (!state.editHistory) state.editHistory = [];
    if (!state.deletesForMe) state.deletesForMe = [];
    if (!state.acknowledgements) state.acknowledgements = [];
  };

  const toMessage = (row: MemoryMessage, viewer?: UserProfile): ChatMessage => {
    const state = opts.getState();
    ensureActionCollections(state);
    const sender = opts.getUsers().find((u) => u.id === row.senderId);
    const project = row.projectId
      ? opts.getProjects().find((p) => p.id === row.projectId)
      : undefined;
    const attachments: MessageAttachment[] = state.attachments
      .filter((a) => a.messageId === row.id)
      .map((a) => ({
        id: a.id,
        messageId: a.messageId,
        fileName: a.fileName,
        mimeType: a.mimeType,
        fileSize: a.fileSize,
        contentUrl: attachmentUrl(a.id),
        durationMs: a.durationMs ?? null,
        createdAt: a.createdAt,
      }));
    const deliveryStatus: MessageDeliveryStatus = row.readAt
      ? 'READ'
      : row.deliveredAt || row.deliveryStatus === 'DELIVERED'
        ? 'DELIVERED'
        : row.deliveryStatus === 'FAILED'
          ? 'FAILED'
          : 'SENT';

    const reactionRows = state.reactions.filter((r) => r.messageId === row.id);
    const reactionMap = new Map<string, MessageReactionSummary>();
    for (const r of reactionRows) {
      const cur = reactionMap.get(r.emoji) || {
        emoji: r.emoji,
        count: 0,
        reactedByMe: false,
        userIds: [] as string[],
      };
      cur.count += 1;
      cur.userIds.push(r.userId);
      if (viewer && r.userId === viewer.id) cur.reactedByMe = true;
      reactionMap.set(r.emoji, cur);
    }

    const replySrc = row.replyToMessageId
      ? state.messages.find((m) => m.id === row.replyToMessageId)
      : null;
    const replySender = replySrc
      ? opts.getUsers().find((u) => u.id === replySrc.senderId)
      : undefined;

    return {
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      senderRole: row.senderRole,
      senderName: sender?.fullName,
      messageType: row.messageType,
      content: row.deletedForEveryoneAt ? '' : row.content,
      clientMessageId: row.clientMessageId,
      projectId: row.projectId ?? null,
      projectLabel: project ? `${project.matrixNumber} — ${project.projectName}` : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      sentAt: row.sentAt,
      deliveredAt: row.deliveredAt ?? null,
      readAt: row.readAt ?? null,
      deliveryStatus,
      attachments: row.deletedForEveryoneAt ? [] : attachments,
      replyToMessageId: row.replyToMessageId ?? null,
      replyTo: replySrc
        ? {
            id: replySrc.id,
            senderId: replySrc.senderId,
            senderName: replySender?.fullName,
            content: replySrc.deletedForEveryoneAt
              ? 'Message supprimé'
              : replySrc.content.slice(0, 160) ||
                (replySrc.messageType === 'VOICE'
                  ? 'Note vocale'
                  : replySrc.messageType === 'IMAGE'
                    ? 'Image'
                    : 'Pièce jointe'),
            messageType: replySrc.messageType,
            deleted: Boolean(replySrc.deletedForEveryoneAt),
          }
        : null,
      forwardedFromMessageId: row.forwardedFromMessageId ?? null,
      forwardedFromSenderName: row.forwardedFromSenderName ?? null,
      editedAt: row.editedAt ?? null,
      deletedForEveryone: Boolean(row.deletedForEveryoneAt),
      pinned: state.pins.some((p) => p.messageId === row.id),
      pinInfo: (() => {
        const pin = state.pins.find((p) => p.messageId === row.id);
        if (!pin) return null;
        const pinner = opts.getUsers().find((u) => u.id === pin.pinnedBy);
        return {
          pinnedBy: pin.pinnedBy,
          pinnedByName: pinner?.fullName,
          pinnedAt: pin.pinnedAt,
        };
      })(),
      starredByMe: viewer
        ? state.stars.some((s) => s.messageId === row.id && s.userId === viewer.id)
        : false,
      reactions: [...reactionMap.values()],
      isUrgent: Boolean(row.isUrgent),
      fieldReportId: row.fieldReportId ?? null,
      requiresAcknowledgement: Boolean(row.requiresAcknowledgement),
      acknowledgement: (() => {
        const ack = state.acknowledgements.find((a) => a.messageId === row.id);
        if (!ack || !viewer) return null;
        return {
          id: ack.id,
          requestedBy: ack.requestedBy,
          requiredFrom: ack.requiredFrom,
          acknowledgedAt: ack.acknowledgedAt ?? null,
          acknowledgedBy: ack.acknowledgedBy ?? null,
          pendingForMe: ack.requiredFrom === viewer.id && !ack.acknowledgedAt,
        };
      })(),
    };
  };

  const wrap =
    (fn: (req: AuthedRequest, res: Response) => void) => (req: Request, res: Response) => {
      try {
        fn(req as AuthedRequest, res);
      } catch (err: any) {
        const status = typeof err?.status === 'number' ? err.status : 500;
        res.status(status).json({ error: err instanceof Error ? err.message : 'Erreur messagerie.' });
      }
    };

  app.get(
    `${apiPrefix}/messages/conversations`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const unreadOnly = String(req.query.unread ?? '') === '1' || String(req.query.unread) === 'true';
      let list = opts
        .getState()
        .conversations.filter((c) =>
          user.role === 'COORDINATEUR' ? c.coordinatorId === user.id : c.agentId === user.id
        )
        .map((c) => enrich(c, user))
        .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt));
      if (q) {
        list = list.filter(
          (s) =>
            s.peerName.toLowerCase().includes(q) ||
            (s.projectLabel ?? '').toLowerCase().includes(q) ||
            (s.lastMessagePreview ?? '').toLowerCase().includes(q)
        );
      }
      if (unreadOnly) list = list.filter((s) => s.unreadCount > 0);
      res.json({ conversations: list });
    })
  );

  app.post(
    `${apiPrefix}/messages/conversations`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const body = req.body ?? {};
      const projectId =
        body.projectId === null || body.projectId === undefined || body.projectId === ''
          ? null
          : String(body.projectId);

      let agentId: string;
      let coordinatorId: string;
      if (user.role === 'AGENT_TERRAIN') {
        if (body.agentId && String(body.agentId) !== user.id) {
          throw httpError(403, 'Un agent ne peut ouvrir une conversation que pour lui-même.');
        }
        agentId = user.id;
        coordinatorId = resolveCoordinator().id;
      } else if (user.role === 'COORDINATEUR') {
        coordinatorId = user.id;
        agentId = String(body.agentId ?? '').trim();
        if (!agentId) throw httpError(400, 'agentId requis.');
        assertAgent(agentId);
      } else {
        throw httpError(403, 'Rôle non autorisé.');
      }
      assertProject(user, projectId);

      const state = opts.getState();
      const existing = state.conversations.find(
        (c) => c.agentId === agentId && c.coordinatorId === coordinatorId
      );
      if (existing) {
        if (projectId && existing.projectId !== projectId) {
          existing.projectId = projectId;
          existing.updatedAt = new Date().toISOString();
          opts.persist();
        }
        res.json({ conversation: enrich(existing, user) });
        return;
      }

      const now = new Date().toISOString();
      const row: MemoryConversation = {
        id: generateUniqueId('THR'),
        agentId,
        coordinatorId,
        projectId,
        createdAt: now,
        updatedAt: now,
        lastMessageAt: null,
      };
      state.conversations.push(row);
      opts.persist();
      res.status(201).json({ conversation: enrich(row, user) });
    })
  );

  app.get(
    `${apiPrefix}/messages/conversations/:id/messages`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const before = typeof req.query.before === 'string' ? req.query.before : '';
      let rows = opts
        .getState()
        .messages.filter((m) => m.conversationId === conversationId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      if (before) rows = rows.filter((m) => m.createdAt < before);
      rows = rows.slice(-limit);
      const now = new Date().toISOString();
      for (const m of rows) {
        if (m.senderId !== user.id && !m.deliveredAt && !m.readAt && m.deliveryStatus === 'SENT') {
          m.deliveredAt = now;
          m.deliveryStatus = 'DELIVERED';
          m.updatedAt = now;
        }
      }
      opts.persist();
      const state = opts.getState();
      ensureActionCollections(state);
      const hidden = new Set(
        state.deletesForMe.filter((d) => d.userId === user.id).map((d) => d.messageId)
      );
      res.json({
        messages: rows.filter((m) => !hidden.has(m.id)).map((m) => toMessage(m, user)),
      });
    })
  );

  app.post(
    `${apiPrefix}/messages/conversations/:id/messages`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      const conv = assertParticipant(conversationId, user);
      const body = req.body ?? {};
      const clientMessageId = String(body.clientMessageId ?? '').trim();
      if (!clientMessageId || clientMessageId.length > 128) {
        throw httpError(400, 'clientMessageId requis (max 128 caractères).');
      }

      const state = opts.getState();
      ensureActionCollections(state);
      const existing = state.messages.find(
        (m) => m.senderId === user.id && m.clientMessageId === clientMessageId
      );
      if (existing) {
        if (existing.conversationId !== conversationId) {
          throw httpError(409, 'Identifiant de message déjà utilisé pour une autre conversation.');
        }
        res.json({ message: toMessage(existing, user), idempotentReplay: true });
        return;
      }

      let replyToMessageId: string | null = null;
      const replyRaw = String(body.replyToMessageId ?? '').trim();
      if (replyRaw) {
        const reply = state.messages.find((m) => m.id === replyRaw);
        if (!reply || reply.conversationId !== conversationId) {
          throw httpError(400, 'Message de réponse introuvable dans cette conversation.');
        }
        replyToMessageId = reply.id;
      }

      const content = String(body.content ?? '').trim();
      if (content.length > MAX_CONTENT_LEN) {
        throw httpError(400, `Message trop long (maximum ${MAX_CONTENT_LEN} caractères).`);
      }
      const projectId =
        body.projectId === null || body.projectId === undefined || body.projectId === ''
          ? null
          : String(body.projectId);
      assertProject(user, projectId);

      const attachmentPayloads = Array.isArray(body.attachments) ? body.attachments : [];
      if (attachmentPayloads.length > 3) {
        throw httpError(400, 'Maximum 3 pièces jointes par message.');
      }
      if (!content && attachmentPayloads.length === 0) {
        throw httpError(400, 'Le message doit contenir du texte ou une pièce jointe.');
      }

      // Reject agent-to-agent by construction: conversation always has coordinator + agent.
      if (user.role === 'AGENT_TERRAIN' && conv.agentId !== user.id) {
        throw httpError(403, 'Accès à cette conversation refusé.');
      }

      const now = new Date().toISOString();
      const messageId = generateUniqueId('PMG');
      const requestedType = String(body.messageType ?? 'TEXT').toUpperCase();
      const hasVoice = attachmentPayloads.some((a: { mimeType?: string; dataUrl?: string }) =>
        String(a?.mimeType ?? a?.dataUrl ?? '')
          .toLowerCase()
          .includes('audio/')
      );
      const messageType: MessageType =
        hasVoice || requestedType === 'VOICE'
          ? 'VOICE'
          : attachmentPayloads.length && !content
            ? requestedType === 'FILE'
              ? 'FILE'
              : 'IMAGE'
            : 'TEXT';

      const row: MemoryMessage = {
        id: messageId,
        conversationId,
        senderId: user.id,
        senderRole: user.role,
        messageType,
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
        isUrgent: Boolean(body.isUrgent),
        fieldReportId: body.fieldReportId ? String(body.fieldReportId) : null,
        requiresAcknowledgement: Boolean(body.requiresAcknowledgement),
      };
      state.messages.push(row);
      if (row.requiresAcknowledgement) {
        const requiredFrom = user.id === conv.agentId ? conv.coordinatorId : conv.agentId;
        state.acknowledgements.push({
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

      for (const raw of attachmentPayloads) {
        const dataUrl = String(raw?.dataUrl ?? '');
        if (!dataUrl.startsWith('data:')) {
          throw httpError(400, 'Pièce jointe invalide (data URL requis).');
        }
        const base64Idx = dataUrl.indexOf('base64,');
        if (base64Idx < 0) throw httpError(400, 'Encodage pièce jointe invalide.');
        const buffer = Buffer.from(dataUrl.slice(base64Idx + 7), 'base64');
        const mimeType = String(raw?.mimeType ?? 'application/octet-stream').toLowerCase();
        const isAudio = mimeType.startsWith('audio/') || dataUrl.startsWith('data:audio/');
        const maxBytes = isAudio ? MAX_VOICE_BYTES : MAX_ATTACHMENT_BYTES;
        if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
          throw httpError(400, 'Taille de pièce jointe invalide.');
        }
        const isE2e =
          mimeType === 'application/octet-stream' ||
          String(raw?.fileName ?? '').startsWith('e2e-') ||
          dataUrl.startsWith('data:application/octet-stream');
        const allowed =
          isE2e ||
          mimeType.startsWith('image/') ||
          mimeType === 'application/pdf' ||
          isAudio ||
          dataUrl.startsWith('data:image/') ||
          dataUrl.startsWith('data:application/pdf') ||
          dataUrl.startsWith('data:audio/');
        if (!allowed) {
          throw httpError(400, 'Seuls JPEG, PNG, WebP, PDF et notes vocales sont acceptés.');
        }
        const durationRaw = Number(raw?.durationMs);
        const durationMs =
          isAudio && Number.isFinite(durationRaw) && durationRaw > 0
            ? Math.min(600_000, Math.round(durationRaw))
            : null;

        state.attachments.push({
          id: generateUniqueId('MAT'),
          messageId,
          fileName: String(raw?.fileName ?? (isAudio ? 'note-vocale.webm' : 'fichier')).slice(0, 180),
          mimeType: isAudio ? mimeType || 'audio/webm' : mimeType,
          fileSize: buffer.byteLength,
          storageKey: dataUrl,
          durationMs,
          createdAt: now,
        });
      }

      conv.updatedAt = now;
      conv.lastMessageAt = now;
      if (projectId) conv.projectId = projectId;
      setMessagingPresence(conversationId, user.id, 'idle');
      opts.persist();
      res.status(201).json({ message: toMessage(row, user), idempotentReplay: false });
    })
  );

  app.post(
    `${apiPrefix}/messages/conversations/:id/read`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const now = new Date().toISOString();
      const state = opts.getState();
      for (const m of state.messages) {
        if (m.conversationId === conversationId && m.senderId !== user.id && !m.readAt) {
          m.readAt = now;
          m.deliveredAt = m.deliveredAt || now;
          m.deliveryStatus = 'READ';
          m.updatedAt = now;
        }
      }
      opts.persist();
      const unreadCount = state.messages.filter(
        (m) => m.conversationId === conversationId && m.senderId !== user.id && !m.readAt
      ).length;
      res.json({ ok: true, unreadCount });
    })
  );

  app.post(
    `${apiPrefix}/messages/conversations/:id/presence`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const raw = String(req.body?.state ?? 'idle').toLowerCase();
      const state: MessagingPresenceState =
        raw === 'typing' || raw === 'recording' || raw === 'idle' ? raw : 'idle';
      setMessagingPresence(conversationId, user.id, state);
      res.json({ ok: true, state });
    })
  );

  app.get(
    `${apiPrefix}/messages/conversations/:id/presence`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const peer = getPeerPresence(conversationId, user.id);
      res.json({
        state: peer.state,
        updatedAt: peer.updatedAt ? new Date(peer.updatedAt).toISOString() : null,
      });
    })
  );

  app.get(
    `${apiPrefix}/messages/unread-count`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const state = opts.getState();
      const convIds = new Set(
        state.conversations
          .filter((c) =>
            user.role === 'COORDINATEUR' ? c.coordinatorId === user.id : c.agentId === user.id
          )
          .map((c) => c.id)
      );
      const unreadCount = state.messages.filter(
        (m) => convIds.has(m.conversationId) && m.senderId !== user.id && !m.readAt
      ).length;
      res.json({ unreadCount });
    })
  );

  app.get(
    `${apiPrefix}/messages/attachments/:attachmentId/content`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const attachmentId = String(req.params.attachmentId ?? '');
      const state = opts.getState();
      const att = state.attachments.find((a) => a.id === attachmentId);
      if (!att) throw httpError(404, 'Pièce jointe introuvable.');
      const msg = state.messages.find((m) => m.id === att.messageId);
      if (!msg) throw httpError(404, 'Pièce jointe introuvable.');
      try {
        assertParticipant(msg.conversationId, user);
      } catch {
        throw httpError(404, 'Pièce jointe introuvable.');
      }
      if (!att.storageKey.startsWith('data:')) {
        throw httpError(404, 'Contenu indisponible.');
      }
      const base64Idx = att.storageKey.indexOf('base64,');
      const buf = Buffer.from(att.storageKey.slice(base64Idx + 7), 'base64');
      res.setHeader('Content-Type', att.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).send(buf);
    })
  );

  const loadMsg = (messageId: string): MemoryMessage => {
    const msg = opts.getState().messages.find((m) => m.id === messageId);
    if (!msg) throw httpError(404, 'Message introuvable.');
    return msg;
  };

  app.post(
    `${apiPrefix}/messages/:messageId/react`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const emoji = String(req.body?.emoji ?? '').trim();
      if (!ALLOWED_MESSAGE_REACTIONS.includes(emoji as (typeof ALLOWED_MESSAGE_REACTIONS)[number])) {
        throw httpError(400, 'Réaction non autorisée.');
      }
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');
      const state = opts.getState();
      ensureActionCollections(state);
      const existing = state.reactions.find((r) => r.messageId === messageId && r.userId === user.id);
      const now = new Date().toISOString();
      if (existing && existing.emoji === emoji) {
        state.reactions = state.reactions.filter((r) => r.id !== existing.id);
        opts.persist();
        res.json({ ok: true, removed: true, emoji });
        return;
      }
      if (existing) {
        existing.emoji = emoji;
        existing.updatedAt = now;
      } else {
        state.reactions.push({
          id: generateUniqueId('RXN'),
          messageId,
          userId: user.id,
          emoji,
          createdAt: now,
          updatedAt: now,
        });
      }
      opts.persist();
      res.json({ ok: true, removed: false, emoji });
    })
  );

  app.post(
    `${apiPrefix}/messages/:messageId/pin`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');
      const state = opts.getState();
      ensureActionCollections(state);
      if (state.pins.some((p) => p.conversationId === msg.conversationId && p.messageId === messageId)) {
        res.json({ ok: true, pinned: true, already: true });
        return;
      }
      state.pins.push({
        id: generateUniqueId('PIN'),
        conversationId: msg.conversationId,
        messageId,
        pinnedBy: user.id,
        pinnedAt: new Date().toISOString(),
      });
      opts.persist();
      res.json({ ok: true, pinned: true });
    })
  );

  app.delete(
    `${apiPrefix}/messages/:messageId/pin`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      const state = opts.getState();
      ensureActionCollections(state);
      state.pins = state.pins.filter(
        (p) => !(p.conversationId === msg.conversationId && p.messageId === messageId)
      );
      opts.persist();
      res.json({ ok: true, pinned: false });
    })
  );

  app.post(
    `${apiPrefix}/messages/:messageId/star`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      const state = opts.getState();
      ensureActionCollections(state);
      const existing = state.stars.find((s) => s.messageId === messageId && s.userId === user.id);
      if (existing) {
        state.stars = state.stars.filter((s) => s.id !== existing.id);
        opts.persist();
        res.json({ ok: true, starred: false });
        return;
      }
      state.stars.push({
        id: generateUniqueId('STR'),
        userId: user.id,
        messageId,
        conversationId: msg.conversationId,
        starredAt: new Date().toISOString(),
      });
      opts.persist();
      res.json({ ok: true, starred: true });
    })
  );

  app.get(
    `${apiPrefix}/messages/stars`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const state = opts.getState();
      ensureActionCollections(state);
      const stars = state.stars
        .filter((s) => s.userId === user.id)
        .sort((a, b) => b.starredAt.localeCompare(a.starredAt))
        .map((s) => ({
          id: s.id,
          messageId: s.messageId,
          conversationId: s.conversationId,
          starredAt: s.starredAt,
        }));
      res.json({ stars });
    })
  );

  app.patch(
    `${apiPrefix}/messages/:messageId`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const content = String(req.body?.content ?? '').trim();
      if (!content || content.length > MAX_CONTENT_LEN) throw httpError(400, 'Contenu invalide.');
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      if (msg.senderId !== user.id) throw httpError(403, 'Vous ne pouvez modifier que vos messages.');
      if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');
      if (msg.messageType !== 'TEXT') {
        throw httpError(400, 'Seuls les messages texte peuvent être modifiés.');
      }
      if (Date.now() - new Date(msg.createdAt).getTime() > MESSAGE_EDIT_WINDOW_MS) {
        throw httpError(400, 'Délai de modification dépassé (15 minutes).');
      }
      const state = opts.getState();
      ensureActionCollections(state);
      const now = new Date().toISOString();
      state.editHistory.push({
        id: generateUniqueId('EDH'),
        messageId,
        previousContent: msg.content,
        editedBy: user.id,
        editedAt: now,
      });
      msg.content = content;
      msg.editedAt = now;
      msg.updatedAt = now;
      opts.persist();
      res.json({ message: toMessage(msg, user) });
    })
  );

  app.post(
    `${apiPrefix}/messages/:messageId/delete`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const scope = String(req.body?.scope ?? 'me').toLowerCase();
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      const state = opts.getState();
      ensureActionCollections(state);
      const now = new Date().toISOString();
      if (scope === 'everyone') {
        if (msg.senderId !== user.id) {
          throw httpError(403, 'Vous ne pouvez supprimer pour tous que vos propres messages.');
        }
        if (Date.now() - new Date(msg.createdAt).getTime() > MESSAGE_DELETE_EVERYONE_WINDOW_MS) {
          throw httpError(400, 'Délai de suppression pour tous dépassé (15 minutes).');
        }
        msg.content = '';
        msg.deletedForEveryoneAt = now;
        msg.updatedAt = now;
        opts.persist();
        res.json({ ok: true, scope: 'everyone' });
        return;
      }
      if (
        !state.deletesForMe.some((d) => d.userId === user.id && d.messageId === messageId)
      ) {
        state.deletesForMe.push({ userId: user.id, messageId, deletedAt: now });
      }
      opts.persist();
      res.json({ ok: true, scope: 'me' });
    })
  );

  app.post(
    `${apiPrefix}/messages/:messageId/acknowledge`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const msg = loadMsg(messageId);
      assertParticipant(msg.conversationId, user);
      const state = opts.getState();
      ensureActionCollections(state);
      const ack = state.acknowledgements.find((a) => a.messageId === messageId);
      if (!ack) throw httpError(404, 'Aucune demande d’accusé de réception.');
      if (ack.requiredFrom !== user.id) {
        throw httpError(403, 'Vous n’êtes pas le destinataire de cette confirmation.');
      }
      if (ack.acknowledgedAt) {
        res.json({ ok: true, already: true, acknowledgedAt: ack.acknowledgedAt });
        return;
      }
      const now = new Date().toISOString();
      ack.acknowledgedAt = now;
      ack.acknowledgedBy = user.id;
      opts.persist();
      res.json({ ok: true, acknowledgedAt: now });
    })
  );

  app.post(
    `${apiPrefix}/messages/conversations/:id/unread`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const state = opts.getState();
      const peer = state.messages
        .filter((m) => m.conversationId === conversationId && m.senderId !== user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 5);
      for (const m of peer) {
        if (m.readAt) {
          m.readAt = null;
          m.deliveryStatus = m.deliveredAt ? 'DELIVERED' : 'SENT';
          m.updatedAt = new Date().toISOString();
        }
      }
      opts.persist();
      res.json({ ok: true });
    })
  );

  app.post(
    `${apiPrefix}/messages/conversations/:id/clear`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const state = opts.getState();
      ensureActionCollections(state);
      const rows = state.messages.filter((m) => m.conversationId === conversationId);
      const now = new Date().toISOString();
      let cleared = 0;
      for (const m of rows) {
        if (!state.deletesForMe.some((d) => d.userId === user.id && d.messageId === m.id)) {
          state.deletesForMe.push({ userId: user.id, messageId: m.id, deletedAt: now });
          cleared += 1;
        }
      }
      opts.persist();
      res.json({ ok: true, cleared });
    })
  );

  app.get(
    `${apiPrefix}/messages/conversations/:id/search`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      assertParticipant(conversationId, user);
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const messageType = String(req.query.messageType ?? '').trim().toUpperCase();
      const state = opts.getState();
      ensureActionCollections(state);
      let rows = state.messages
        .filter((m) => m.conversationId === conversationId && !m.deletedForEveryoneAt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      if (q) rows = rows.filter((m) => m.content.toLowerCase().includes(q));
      if (messageType) rows = rows.filter((m) => m.messageType === messageType);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 30));
      rows = rows.slice(0, limit);
      res.json({
        messages: rows.reverse().map((m) => toMessage(m, user)),
        nextBefore: null,
      });
    })
  );

  app.post(
    `${apiPrefix}/messages/:messageId/forward`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const messageId = String(req.params.messageId ?? '');
      const targetConversationId = String(req.body?.targetConversationId ?? '').trim();
      const clientMessageId = String(req.body?.clientMessageId ?? '').trim();
      if (!targetConversationId || !clientMessageId) {
        throw httpError(400, 'targetConversationId et clientMessageId requis.');
      }
      const msg = loadMsg(messageId);
      const sourceConv = assertParticipant(msg.conversationId, user);
      if (msg.deletedForEveryoneAt) throw httpError(400, 'Message supprimé.');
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
      if (msg.content.startsWith(E2E_PREFIX)) {
        throw httpError(
          400,
          'Message chiffré : transférez depuis l’application (re-chiffrement E2E côté client).'
        );
      }
      const target = assertParticipant(targetConversationId, user);
      if (target.id === sourceConv.id) throw httpError(400, 'Choisissez une autre conversation.');
      const state = opts.getState();
      ensureActionCollections(state);
      const dup = state.messages.find(
        (m) => m.senderId === user.id && m.clientMessageId === clientMessageId
      );
      if (dup) {
        res.json({ message: toMessage(dup, user), idempotentReplay: true });
        return;
      }
      const now = new Date().toISOString();
      const sender = opts.getUsers().find((u) => u.id === msg.senderId);
      const row: MemoryMessage = {
        id: generateUniqueId('PMG'),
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
        forwardedFromSenderName: sender?.fullName || user.fullName,
        editedAt: null,
        deletedForEveryoneAt: null,
      };
      state.messages.push(row);
      target.updatedAt = now;
      target.lastMessageAt = now;
      opts.persist();
      res.status(201).json({ message: toMessage(row, user) });
    })
  );

  app.put(
    `${apiPrefix}/messages/e2e/keys/me`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const publicKeySpki = String(req.body?.publicKeySpki ?? '').trim();
      if (!publicKeySpki || publicKeySpki.length < 80) throw httpError(400, 'Clé publique invalide.');
      const state = opts.getState();
      if (!state.userKeys) state.userKeys = [];
      const now = new Date().toISOString();
      const existing = state.userKeys.find((k) => k.userId === user.id);
      if (existing) {
        existing.publicKeySpki = publicKeySpki;
        existing.updatedAt = now;
      } else {
        state.userKeys.push({ userId: user.id, publicKeySpki, updatedAt: now });
      }
      opts.persist();
      res.json({ ok: true, publicKeySpki });
    })
  );

  app.get(
    `${apiPrefix}/messages/e2e/keys/:userId`,
    opts.requireAuth,
    wrap((req, res) => {
      const userId = String(req.params.userId ?? '');
      const state = opts.getState();
      const row = (state.userKeys || []).find((k) => k.userId === userId);
      res.json({ publicKeySpki: row?.publicKeySpki ?? null });
    })
  );

  app.get(
    `${apiPrefix}/messages/conversations/:id/e2e/wraps`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      const conv = assertParticipant(conversationId, user);
      const state = opts.getState();
      const allowed = new Set([conv.agentId, conv.coordinatorId]);
      const wraps = (state.keyWraps || [])
        .filter((w) => w.conversationId === conversationId && allowed.has(w.userId))
        .map((w) => ({
          userId: w.userId,
          wrap: {
            ephemeralPublicKey: w.ephemeralPublicKey,
            iv: w.iv,
            ciphertext: w.ciphertext,
          },
        }));
      res.json({ wraps });
    })
  );

  app.put(
    `${apiPrefix}/messages/conversations/:id/e2e/wraps`,
    opts.requireAuth,
    wrap((req, res) => {
      const user = req.demoUser!;
      const conversationId = String(req.params.id ?? '');
      const conv = assertParticipant(conversationId, user);
      const wraps = Array.isArray(req.body?.wraps) ? req.body.wraps : [];
      if (!wraps.length) throw httpError(400, 'wraps invalides.');
      const state = opts.getState();
      if (!state.keyWraps) state.keyWraps = [];
      const allowed = new Set([conv.agentId, conv.coordinatorId]);
      const now = new Date().toISOString();
      for (const item of wraps) {
        const userId = String(item?.userId ?? '');
        const wrap = item?.wrap;
        if (!allowed.has(userId) || !wrap?.ephemeralPublicKey || !wrap.iv || !wrap.ciphertext) {
          throw httpError(400, 'Wrap invalide.');
        }
        const existing = state.keyWraps.find(
          (w) => w.conversationId === conversationId && w.userId === userId
        );
        if (existing) {
          existing.ephemeralPublicKey = String(wrap.ephemeralPublicKey);
          existing.iv = String(wrap.iv);
          existing.ciphertext = String(wrap.ciphertext);
          existing.updatedAt = now;
        } else {
          state.keyWraps.push({
            conversationId,
            userId,
            ephemeralPublicKey: String(wrap.ephemeralPublicKey),
            iv: String(wrap.iv),
            ciphertext: String(wrap.ciphertext),
            updatedAt: now,
          });
        }
      }
      opts.persist();
      res.json({ ok: true });
    })
  );
}
