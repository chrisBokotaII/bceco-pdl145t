import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Paperclip, Pin, Send, Star, X, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { generateUniqueId } from '../../domain/formatters';
import { MESSAGE_DELETE_EVERYONE_WINDOW_MS } from '../../domain/messagingActions';
import { enqueueMessageActionOutbox } from '../../services/offline/indexedDb';
import {
  encryptEditedContent,
  encryptOutgoingMessage,
} from '../../services/e2e/e2eMessaging';
import type {
  ChatMessage,
  ConversationSummary,
  MessageDeliveryStatus,
  MessagingPresenceState,
  OfflineMessageSyncStatus,
} from '../../types/domain';
import type { DecryptedChatMessage } from '../../services/e2e/e2eMessaging';
import { ProfileAvatar } from '../common/ProfileAvatar';
import { ChatWallpaper } from './ChatWallpaper';
import { MessageActionMenu, MessageOverflowButton, type MessageMenuAction } from './MessageActionMenu';
import { MessageInfoDialog } from './MessageInfoDialog';
import { MessageReceiptTicks } from './MessageReceiptTicks';
import { PresenceIndicator } from './PresenceIndicator';
import { ReactionPicker } from './ReactionPicker';
import { VoiceNotePlayer } from './VoiceNotePlayer';
import { VoiceNoteRecorder, type VoiceDraft } from './VoiceNoteRecorder';

export type LocalPendingMessage = {
  clientMessageId: string;
  content: string;
  createdAt: string;
  status: OfflineMessageSyncStatus;
  lastError?: string;
  projectId?: string | null;
  messageType?: 'TEXT' | 'IMAGE' | 'FILE' | 'VOICE';
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
    durationMs?: number | null;
  }>;
};

interface Props {
  conversation: ConversationSummary;
  messages: ChatMessage[];
  pending?: LocalPendingMessage[];
  loading?: boolean;
  peerSubtitle?: string;
  syncHint?: string;
  emptyTitle?: string;
  emptyDetail?: string;
  projectOptions?: Array<{ id: string; label: string }>;
  onSend: (input: {
    content: string;
    clientMessageId: string;
    projectId?: string | null;
    replyToMessageId?: string | null;
    fieldReportId?: string | null;
    isUrgent?: boolean;
    requiresAcknowledgement?: boolean;
    messageType?: 'TEXT' | 'IMAGE' | 'FILE' | 'VOICE';
    attachments?: Array<{
      fileName: string;
      mimeType: string;
      dataUrl: string;
      durationMs?: number | null;
      caption?: string | null;
    }>;
  }) => Promise<void>;
  onRetryPending?: (clientMessageId: string) => Promise<void>;
  onMarkRead?: () => void;
  onRefreshMessages?: () => Promise<void>;
  conversationsForForward?: ConversationSummary[];
  reportOptions?: Array<{ id: string; label: string }>;
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function formatDayLabel(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

async function openAuthenticatedAttachment(
  url: string,
  token: string | null,
  fileName: string
): Promise<void> {
  let objectUrl = url;
  let revoke = false;
  if (!url.startsWith('blob:') && !url.startsWith('data:')) {
    if (!token) return;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Téléchargement impossible.');
    const blob = await res.blob();
    objectUrl = URL.createObjectURL(blob);
    revoke = true;
  }
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  a.target = '_blank';
  a.rel = 'noreferrer';
  a.click();
  if (revoke) setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
}

const AuthenticatedAttachmentImage: React.FC<{
  url: string;
  fileName: string;
  token: string | null;
}> = ({ url, fileName, token }) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void (async () => {
      try {
        if (url.startsWith('blob:') || url.startsWith('data:')) {
          setSrc(url);
          return;
        }
        if (!token) return;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) return;
        const blob = await res.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, token]);
  if (!src) {
    return (
      <div className="h-24 rounded-lg bg-black/10 flex items-center justify-center text-[10px] opacity-70">
        Image…
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border border-white/20">
      <img src={src} alt={fileName} className="max-h-48 w-full object-cover" />
    </div>
  );
};

export const MessageThread: React.FC<Props> = ({
  conversation,
  messages,
  pending = [],
  loading,
  peerSubtitle,
  syncHint,
  emptyTitle = 'Votre espace de communication avec le Coordonnateur.',
  emptyDetail = 'Posez une question, signalez une difficulté terrain ou partagez une information utile liée à un ouvrage.',
  projectOptions = [],
  onSend,
  onRetryPending,
  onMarkRead,
  onRefreshMessages,
  conversationsForForward = [],
  reportOptions = [],
}) => {
  const { currentUser, isOnline, sessionToken, repository, pushToast } = useApp();
  const [draft, setDraft] = useState('');
  const [projectId, setProjectId] = useState('');
  const [fieldReportId, setFieldReportId] = useState('');
  const [isUrgent, setIsUrgent] = useState(false);
  const [requiresAck, setRequiresAck] = useState(false);
  const [attachments, setAttachments] = useState<
    Array<{
      fileName: string;
      mimeType: string;
      dataUrl: string;
      durationMs?: number | null;
      caption?: string | null;
    }>
  >([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peerPresence, setPeerPresence] = useState<MessagingPresenceState>('idle');
  const [voiceUiActive, setVoiceUiActive] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [searchHits, setSearchHits] = useState<ChatMessage[] | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [viewedUnread, setViewedUnread] = useState(false);
  const [menu, setMenu] = useState<{
    message: ChatMessage;
    anchor: { x: number; y: number };
  } | null>(null);
  const [infoMessage, setInfoMessage] = useState<ChatMessage | null>(null);
  const [reactTarget, setReactTarget] = useState<{
    message: ChatMessage;
    anchor: { x: number; y: number };
  } | null>(null);
  const [editTarget, setEditTarget] = useState<ChatMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [starredOpen, setStarredOpen] = useState(false);
  const [starredItems, setStarredItems] = useState<
    Array<{ id: string; messageId: string; conversationId: string; starredAt: string }>
  >([]);
  const longPressRef = useRef<{ timer: number | null; moved: boolean }>({
    timer: null,
    moved: false,
  });
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastPresenceRef = useRef<MessagingPresenceState>('idle');
  const messageElsRef = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    setProjectId('');
    setFieldReportId('');
    setIsUrgent(false);
    setRequiresAck(false);
    setReplyTo(null);
    setMenu(null);
    setReactTarget(null);
    setEditTarget(null);
    setInfoMessage(null);
    setSearchQ('');
    setSearchHits(null);
    setViewedUnread(false);
  }, [conversation.id]);

  // Mark read only after the user has actually viewed unread content (not on mere open).
  useEffect(() => {
    if (!viewedUnread) return;
    onMarkRead?.();
  }, [viewedUnread, onMarkRead]);

  useEffect(() => {
    if (projectId && !projectOptions.some((p) => p.id === projectId)) {
      setProjectId('');
    }
  }, [projectId, projectOptions]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, pending.length, peerPresence]);

  const pushPresence = async (state: MessagingPresenceState) => {
    if (!currentUser || !repository || !isOnline) return;
    if (lastPresenceRef.current === state) return;
    lastPresenceRef.current = state;
    try {
      await repository.setConversationPresence(currentUser, conversation.id, state);
    } catch {
      /* ephemeral */
    }
  };

  useEffect(() => {
    return () => {
      void pushPresence('idle');
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  useEffect(() => {
    if (!currentUser || !repository || !isOnline) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await repository.getConversationPresence(currentUser, conversation.id);
        if (!cancelled) setPeerPresence(res.state);
      } catch {
        /* keep prior */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [currentUser, repository, conversation.id, isOnline]);

  const scheduleTypingIdle = () => {
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      void pushPresence('idle');
    }, 2500);
  };

  const onDraftChange = (value: string) => {
    setDraft(value);
    if (!value.trim()) {
      void pushPresence('idle');
      return;
    }
    void pushPresence('typing');
    scheduleTypingIdle();
  };

  const timeline = useMemo(() => {
    const serverIds = new Set(messages.map((m) => m.clientMessageId));
    type Row =
      | { kind: 'msg'; at: string; message: ChatMessage; mine: boolean }
      | { kind: 'pending'; at: string; pending: LocalPendingMessage };
    const rows: Row[] = [
      ...messages.map((message) => ({
        kind: 'msg' as const,
        at: message.createdAt,
        message,
        mine: message.senderId === currentUser?.id,
      })),
      ...pending
        .filter((p) => !serverIds.has(p.clientMessageId))
        .map((p) => ({ kind: 'pending' as const, at: p.createdAt, pending: p })),
    ].sort((a, b) => a.at.localeCompare(b.at));

    const items: Array<
      | { kind: 'day'; key: string; label: string }
      | { kind: 'msg'; key: string; message: ChatMessage; mine: boolean }
      | { kind: 'pending'; key: string; pending: LocalPendingMessage }
    > = [];
    let lastDay = '';
    for (const row of rows) {
      const day = dayKey(row.at);
      if (day !== lastDay) {
        items.push({ kind: 'day', key: `d-${day}`, label: formatDayLabel(row.at) });
        lastDay = day;
      }
      if (row.kind === 'msg') {
        items.push({
          kind: 'msg',
          key: row.message.id,
          message: row.message,
          mine: row.mine,
        });
      } else {
        items.push({ kind: 'pending', key: `p-${row.pending.clientMessageId}`, pending: row.pending });
      }
    }
    return items;
  }, [messages, pending, currentUser?.id]);

  const handlePickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const next = [...attachments];
    for (const file of Array.from(files).slice(0, 3 - next.length)) {
      const okType =
        file.type.startsWith('image/') ||
        file.type === 'application/pdf' ||
        /\.(jpe?g|png|webp|pdf)$/i.test(file.name);
      if (!okType) {
        setError('Seuls les fichiers JPEG, PNG, WebP et PDF sont acceptés ici.');
        continue;
      }
      if (file.size > 4.5 * 1024 * 1024) {
        setError('Fichier trop volumineux (maximum 4,5 Mo).');
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Lecture fichier impossible.'));
        reader.readAsDataURL(file);
      });
      next.push({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataUrl,
      });
    }
    setAttachments(next.slice(0, 3));
  };

  const handleSend = async () => {
    if (editTarget && currentUser && repository) {
      const content = editDraft.trim();
      if (!content) return;
      setSending(true);
      setError(null);
      try {
        if (!isOnline) {
          await enqueueMessageActionOutbox({
            id: generateUniqueId('MAX'),
            clientActionId: generateUniqueId('CAE'),
            userId: currentUser.id,
            messageId: editTarget.id,
            kind: 'edit',
            payload: { content },
            status: 'PENDING',
            queuedAt: new Date().toISOString(),
            retryCount: 0,
          });
          pushToast('info', 'Modification en attente', 'Synchronisée dès que la connexion revient.');
        } else {
          const cipher = await encryptEditedContent(
            currentUser,
            repository,
            conversation,
            content
          );
          await repository.editMessage(currentUser, editTarget.id, cipher);
          await onRefreshMessages?.();
        }
        setEditTarget(null);
        setEditDraft('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Échec de modification.');
      } finally {
        setSending(false);
      }
      return;
    }

    const content = draft.trim();
    if (!content && attachments.length === 0) return;
    setSending(true);
    setError(null);
    const clientMessageId = generateUniqueId('CMG');
    try {
      await onSend({
        content,
        clientMessageId,
        projectId: projectId || null,
        replyToMessageId: replyTo?.id ?? null,
        fieldReportId: fieldReportId || null,
        isUrgent,
        requiresAcknowledgement: requiresAck,
        attachments: attachments.length ? attachments : undefined,
        messageType: attachments.some((a) => a.mimeType === 'application/pdf')
          ? 'FILE'
          : attachments.length
            ? 'IMAGE'
            : 'TEXT',
      });
      setDraft('');
      setAttachments([]);
      setReplyTo(null);
      setFieldReportId('');
      setIsUrgent(false);
      setRequiresAck(false);
      void pushPresence('idle');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec d’envoi du message.');
    } finally {
      setSending(false);
    }
  };

  const handleSendVoice = async (voice: VoiceDraft) => {
    const clientMessageId = generateUniqueId('CMG');
    await onSend({
      content: '',
      clientMessageId,
      projectId: projectId || null,
      replyToMessageId: replyTo?.id ?? null,
      messageType: 'VOICE',
      attachments: [
        {
          fileName: voice.fileName,
          mimeType: voice.mimeType,
          dataUrl: voice.dataUrl,
          durationMs: voice.durationMs,
        },
      ],
    });
    setReplyTo(null);
    void pushPresence('idle');
  };

  const scrollToMessage = (id: string) => {
    const el = messageElsRef.current.get(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
  };

  const openMenuAt = (message: ChatMessage, anchor: { x: number; y: number }) => {
    setMenu({ message, anchor });
  };

  const queueOrRunAction = async (
    kind: 'react' | 'pin' | 'unpin' | 'star' | 'delete',
    messageId: string,
    payload?: { emoji?: string; scope?: 'me' | 'everyone' }
  ) => {
    if (!currentUser || !repository) return;
    if (!isOnline) {
      await enqueueMessageActionOutbox({
        id: generateUniqueId('MAX'),
        clientActionId: generateUniqueId('CAA'),
        userId: currentUser.id,
        messageId,
        kind,
        payload,
        status: 'PENDING',
        queuedAt: new Date().toISOString(),
        retryCount: 0,
      });
      pushToast('info', 'Action en attente', 'Elle sera synchronisée hors ligne.');
      return;
    }
    switch (kind) {
      case 'react':
        await repository.reactToMessage(currentUser, messageId, String(payload?.emoji || ''));
        break;
      case 'pin':
        await repository.pinMessage(currentUser, messageId);
        break;
      case 'unpin':
        await repository.unpinMessage(currentUser, messageId);
        break;
      case 'star':
        await repository.starMessage(currentUser, messageId);
        break;
      case 'delete':
        await repository.deleteMessage(
          currentUser,
          messageId,
          payload?.scope === 'everyone' ? 'everyone' : 'me'
        );
        break;
    }
    await onRefreshMessages?.();
  };

  const handleMenuAction = async (action: MessageMenuAction) => {
    if (!menu || !currentUser) return;
    const message = menu.message;
    setMenu(null);
    try {
      switch (action) {
        case 'info':
          setInfoMessage(message);
          break;
        case 'reply':
          setReplyTo(message);
          textareaRef.current?.focus();
          break;
        case 'copy':
          if (!message.content) return;
          try {
            await navigator.clipboard.writeText(message.content);
            pushToast('success', 'Texte copié');
          } catch {
            pushToast('error', 'Copie impossible', 'Autorisation presse-papiers refusée.');
          }
          break;
        case 'react':
          setReactTarget({
            message,
            anchor: menu.anchor,
          });
          break;
        case 'forward': {
          const targets = conversationsForForward.filter((c) => c.id !== conversation.id);
          if (!targets.length) {
            pushToast('warning', 'Transfert impossible', 'Aucune autre conversation autorisée.');
            return;
          }
          const target = targets[0]!;
          const ok = window.confirm(
            `Transférer ce message vers la conversation avec ${target.peerName} ?`
          );
          if (!ok || !repository) return;
          try {
            const encrypted = await encryptOutgoingMessage(currentUser, repository, target, {
              clientMessageId: generateUniqueId('CMG'),
              content: message.content,
              messageType: message.messageType === 'VOICE' ? 'TEXT' : message.messageType,
              attachments: undefined,
            });
            await repository.sendMessage(currentUser, target.id, {
              ...encrypted,
              // metadata: forwarded appearance via content prefix is enough for v1 text
            });
            pushToast('success', 'Message transféré (E2E)', target.peerName);
          } catch {
            await repository.forwardMessage(currentUser, message.id, {
              targetConversationId: target.id,
              clientMessageId: generateUniqueId('CMG'),
            });
            pushToast('success', 'Message transféré', target.peerName);
          }
          break;
        }
        case 'pin':
          await queueOrRunAction(message.pinned ? 'unpin' : 'pin', message.id);
          break;
        case 'star':
          await queueOrRunAction('star', message.id);
          break;
        case 'edit':
          setEditTarget(message);
          setEditDraft(message.content);
          setReplyTo(null);
          textareaRef.current?.focus();
          break;
        case 'delete': {
          const canEveryone =
            message.senderId === currentUser.id &&
            Date.now() - new Date(message.createdAt).getTime() <= MESSAGE_DELETE_EVERYONE_WINDOW_MS;
          if (canEveryone) {
            const choice = window.prompt(
              'Suppression : tapez "tous" pour tout le monde, ou "moi" pour vous uniquement (annuler = abandon).',
              'moi'
            );
            if (choice == null) return;
            const normalized = choice.trim().toLowerCase();
            if (normalized !== 'tous' && normalized !== 'moi') return;
            await queueOrRunAction('delete', message.id, {
              scope: normalized === 'tous' ? 'everyone' : 'me',
            });
          } else {
            const meOnly = window.confirm('Masquer ce message pour vous uniquement ?');
            if (!meOnly) return;
            await queueOrRunAction('delete', message.id, { scope: 'me' });
          }
          break;
        }
      }
    } catch (err) {
      pushToast('error', 'Action impossible', err instanceof Error ? err.message : undefined);
    }
  };

  const resolveTickStatus = (
    message: ChatMessage
  ): MessageDeliveryStatus => message.deliveryStatus;

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.pinned && !m.deletedForEveryone),
    [messages]
  );

  const firstUnreadId = useMemo(() => {
    if (!currentUser) return null;
    const unread = messages.find((m) => m.senderId !== currentUser.id && !m.readAt);
    return unread?.id ?? null;
  }, [messages, currentUser]);

  const runSearch = async () => {
    if (!currentUser || !repository || !searchQ.trim()) {
      setSearchHits(null);
      return;
    }
    setSearchBusy(true);
    try {
      const res = await repository.searchMessages(currentUser, conversation.id, {
        q: searchQ.trim(),
        limit: 40,
      });
      setSearchHits(res.messages);
    } catch (err) {
      pushToast('error', 'Recherche impossible', err instanceof Error ? err.message : undefined);
    } finally {
      setSearchBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-app-card">
      <header className="shrink-0 px-4 py-3 border-b border-app-border flex items-center gap-3 bg-app-card z-[1]">
        <div className="w-10 h-10 rounded-full overflow-hidden bg-app-muted border border-app-border flex items-center justify-center shrink-0">
          <ProfileAvatar
            url={conversation.peerAvatarUrl}
            className="w-full h-full object-cover"
            iconClassName="w-5 h-5 text-app-muted-fg"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-app-primary truncate flex items-center gap-1.5">
            <Lock
              className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-label="Chiffrement de bout en bout"
            />
            <span className="truncate">{conversation.peerName}</span>
          </p>
          <p className="text-[11px] text-app-muted-fg truncate">
            Chiffré E2E ·{' '}
            {peerSubtitle ||
              (conversation.peerRole === 'COORDINATEUR' ? 'Coordonnateur' : 'Agent de terrain')}
            {conversation.projectLabel ? ` · ${conversation.projectLabel}` : ''}
          </p>
        </div>
        <div className="text-right shrink-0 flex items-center gap-2">
          <button
            type="button"
            className="ui-btn-secondary !min-h-[36px] !px-2 text-[11px] inline-flex items-center gap-1"
            aria-label="Messages favoris (privés)"
            onClick={() => {
              void (async () => {
                if (!currentUser || !repository) return;
                try {
                  const rows = await repository.listStarredMessages(currentUser);
                  setStarredItems(rows.filter((r) => r.conversationId === conversation.id));
                  setStarredOpen(true);
                } catch (err) {
                  pushToast(
                    'error',
                    'Favoris indisponibles',
                    err instanceof Error ? err.message : undefined
                  );
                }
              })();
            }}
          >
            <Star className="w-3.5 h-3.5" />
            Favoris
          </button>
          <div>
            <p className="text-[10px] font-medium text-app-secondary">
              {isOnline ? 'Connecté' : 'Hors ligne'}
            </p>
            {syncHint ? <p className="text-[10px] text-app-muted-fg">{syncHint}</p> : null}
          </div>
        </div>
      </header>

      <div className="relative flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4 space-y-3 bg-app-page">
        <ChatWallpaper />
        <div className="relative z-[1] space-y-3">
          <div className="sticky top-0 z-[2] space-y-2">
            <div className="flex gap-2 items-center rounded-xl border border-app-border bg-app-card/95 backdrop-blur-sm px-2 py-1.5 shadow-sm">
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runSearch();
                }}
                placeholder="Rechercher dans la conversation…"
                className="ui-input !min-h-[36px] text-xs flex-1"
                aria-label="Recherche dans la conversation"
              />
              <button
                type="button"
                className="ui-btn-secondary text-xs !min-h-[36px]"
                disabled={searchBusy}
                onClick={() => void runSearch()}
              >
                Chercher
              </button>
              {searchHits ? (
                <button
                  type="button"
                  className="ui-btn-secondary text-xs !min-h-[36px]"
                  onClick={() => setSearchHits(null)}
                >
                  Effacer
                </button>
              ) : null}
            </div>
            {searchHits ? (
              <div className="rounded-xl border border-app-border bg-app-card/95 px-3 py-2 text-xs max-h-40 overflow-y-auto">
                {searchHits.length === 0 ? (
                  <p className="text-app-muted-fg">Aucun résultat.</p>
                ) : (
                  <ul className="space-y-1">
                    {searchHits.map((m) => (
                      <li key={`hit-${m.id}`}>
                        <button
                          type="button"
                          className="w-full text-left truncate hover:underline text-app-primary"
                          onClick={() => {
                            setSearchHits(null);
                            scrollToMessage(m.id);
                            setViewedUnread(true);
                          }}
                        >
                          <span className="font-medium">{m.senderName || 'Message'} · </span>
                          {m.content || m.messageType}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
            {firstUnreadId ? (
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  className="text-[11px] px-2.5 py-1 rounded-full border border-app-border bg-app-card shadow-sm"
                  onClick={() => {
                    scrollToMessage(firstUnreadId);
                    setViewedUnread(true);
                  }}
                >
                  Aller au premier non lu
                </button>
                <button
                  type="button"
                  className="text-[11px] px-2.5 py-1 rounded-full border border-app-border bg-app-card shadow-sm"
                  onClick={() => {
                    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
                    setViewedUnread(true);
                  }}
                >
                  Dernier message
                </button>
              </div>
            ) : null}
            {pinnedMessages.length > 0 ? (
              <div className="rounded-xl border border-app-border bg-app-card/95 backdrop-blur-sm px-3 py-2 shadow-sm">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-app-muted-fg mb-1.5 flex items-center gap-1">
                  <Pin className="w-3 h-3" /> Messages épinglés
                </p>
                <ul className="space-y-1">
                  {pinnedMessages.slice(0, 3).map((m) => (
                    <li key={`pin-${m.id}`}>
                      <button
                        type="button"
                        className="w-full text-left text-xs text-app-primary truncate hover:underline"
                        onClick={() => scrollToMessage(m.id)}
                      >
                        {m.content || (m.messageType === 'VOICE' ? 'Note vocale' : 'Pièce jointe')}
                      </button>
                      {m.pinInfo ? (
                        <p className="text-[10px] text-app-muted-fg">
                          Épinglé par {m.pinInfo.pinnedByName || 'participant'} ·{' '}
                          {new Date(m.pinInfo.pinnedAt).toLocaleString('fr-FR')}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          {loading && messages.length === 0 ? (
            <div className="space-y-3 animate-pulse" aria-hidden>
              <div className="h-14 w-1/2 rounded-2xl bg-app-muted/80" />
              <div className="h-14 w-2/3 rounded-2xl bg-app-muted/80 ml-auto" />
              <div className="h-14 w-1/2 rounded-2xl bg-app-muted/80" />
            </div>
          ) : null}

          {!loading && messages.length === 0 && pending.length === 0 ? (
            <div className="ui-empty max-w-md mx-auto mt-10 text-center px-4">
              <p className="text-sm font-semibold text-app-primary">{emptyTitle}</p>
              <p className="text-xs text-app-muted-fg mt-2 leading-relaxed">{emptyDetail}</p>
            </div>
          ) : null}

          {timeline.map((item) => {
            if (item.kind === 'day') {
              return (
                <div key={item.key} className="flex justify-center py-1">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-app-muted-fg bg-app-card/90 border border-app-border px-2.5 py-1 rounded-full backdrop-blur-sm">
                    {item.label}
                  </span>
                </div>
              );
            }
            if (item.kind === 'pending') {
              const p = item.pending;
              const isVoice =
                p.messageType === 'VOICE' || p.attachments?.some((a) => a.mimeType.startsWith('audio/'));
              return (
                <div key={item.key} className="flex justify-end">
                  <div className="max-w-[85%] sm:max-w-[70%] rounded-2xl rounded-br-md bg-blue-800 text-white px-3.5 py-2.5 shadow-sm">
                    {isVoice && p.attachments?.[0] ? (
                      <VoiceNotePlayer
                        url={p.attachments[0].dataUrl}
                        token={sessionToken}
                        durationMs={p.attachments[0].durationMs}
                        mine
                        fileName={p.attachments[0].fileName}
                      />
                    ) : (
                      <p className="text-sm whitespace-pre-wrap break-words">
                        {p.content || 'Pièce jointe'}
                      </p>
                    )}
                    <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px] text-blue-100">
                      <span>{formatTime(p.createdAt)}</span>
                      <MessageReceiptTicks status={p.status} mine />
                      {p.status === 'FAILED' && onRetryPending ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 underline"
                          onClick={() => void onRetryPending(p.clientMessageId)}
                        >
                          <RefreshCw className="w-3 h-3" />
                          Réessayer
                        </button>
                      ) : null}
                    </div>
                    {p.lastError ? (
                      <p className="text-[10px] text-amber-100 mt-1">{p.lastError}</p>
                    ) : null}
                  </div>
                </div>
              );
            }

            const mine = item.mine;
            const message = item.message;
            const isVoice =
              message.messageType === 'VOICE' ||
              message.attachments?.some((a) => a.mimeType.startsWith('audio/'));
            const highlighted = highlightId === message.id;
            const showUnreadDivider = firstUnreadId === message.id;
            return (
              <React.Fragment key={item.key}>
              {showUnreadDivider ? (
                <div className="flex items-center gap-2 py-1" role="separator" aria-label="Messages non lus">
                  <div className="flex-1 h-px bg-[var(--brand-primary)]/40" />
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--brand-primary)]">
                    Non lus
                  </span>
                  <div className="flex-1 h-px bg-[var(--brand-primary)]/40" />
                </div>
              ) : null}
              <div
                className={`group flex ${mine ? 'justify-end' : 'justify-start'}`}
                ref={(el) => {
                  if (el) messageElsRef.current.set(message.id, el);
                  else messageElsRef.current.delete(message.id);
                }}
                onMouseEnter={() => {
                  if (!mine && !message.readAt) setViewedUnread(true);
                }}
              >
                <div
                  className={`relative max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-sm border transition-shadow ${
                    mine
                      ? 'rounded-br-md bg-blue-800 text-white border-blue-900/40'
                      : 'rounded-bl-md bg-app-card/95 text-app-primary border-app-border backdrop-blur-[2px]'
                  } ${highlighted ? 'ring-2 ring-[var(--brand-primary)]' : ''}`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenuAt(message, { x: e.clientX, y: e.clientY });
                  }}
                  onTouchStart={(e) => {
                    longPressRef.current.moved = false;
                    const touch = e.touches[0];
                    if (!touch) return;
                    if (longPressRef.current.timer) window.clearTimeout(longPressRef.current.timer);
                    longPressRef.current.timer = window.setTimeout(() => {
                      if (longPressRef.current.moved) return;
                      openMenuAt(message, { x: touch.clientX, y: touch.clientY });
                    }, 520);
                  }}
                  onTouchMove={() => {
                    longPressRef.current.moved = true;
                    if (longPressRef.current.timer) {
                      window.clearTimeout(longPressRef.current.timer);
                      longPressRef.current.timer = null;
                    }
                  }}
                  onTouchEnd={() => {
                    if (longPressRef.current.timer) {
                      window.clearTimeout(longPressRef.current.timer);
                      longPressRef.current.timer = null;
                    }
                  }}
                >
                  <div className={`absolute top-0.5 ${mine ? 'left-0.5' : 'right-0.5'} z-[1]`}>
                    <MessageOverflowButton
                      label="Actions du message"
                      mine={mine}
                      onOpen={(anchor) => openMenuAt(message, anchor)}
                    />
                  </div>
                  {!mine ? (
                    <p className="text-[10px] font-semibold mb-1 opacity-80">
                      {message.senderName || conversation.peerName}
                    </p>
                  ) : null}
                  {message.forwardedFromSenderName ? (
                    <p className={`text-[10px] mb-1 italic ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
                      Transféré · {message.forwardedFromSenderName}
                    </p>
                  ) : null}
                  {message.replyTo ? (
                    <button
                      type="button"
                      className={`mb-2 w-full text-left rounded-lg px-2 py-1.5 border-l-2 text-[11px] ${
                        mine
                          ? 'bg-white/10 border-white/60 text-blue-50'
                          : 'bg-app-muted border-[var(--brand-primary)] text-app-secondary'
                      }`}
                      onClick={() => scrollToMessage(message.replyTo!.id)}
                    >
                      <span className="font-semibold block truncate">
                        {message.replyTo.senderName || 'Message'}
                      </span>
                      <span className="truncate block opacity-90">
                        {message.replyTo.deleted
                          ? 'Message supprimé'
                          : message.replyTo.content || message.replyTo.messageType}
                      </span>
                    </button>
                  ) : null}
                  {message.projectLabel ? (
                    <p className={`text-[10px] mb-1 ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
                      {message.projectLabel}
                    </p>
                  ) : null}
                  {message.deletedForEveryone ? (
                    <p className={`text-sm italic ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
                      Message supprimé
                    </p>
                  ) : null}
                  {!message.deletedForEveryone && isVoice
                    ? message.attachments
                        ?.filter((a) => a.mimeType.startsWith('audio/'))
                        .map((att) => (
                          <VoiceNotePlayer
                            key={att.id}
                            url={att.contentUrl}
                            token={sessionToken}
                            durationMs={att.durationMs}
                            mine={mine}
                            fileName={att.fileName}
                          />
                        ))
                    : null}
                  {(message as DecryptedChatMessage).e2eError ? (
                    <p className={`text-sm italic ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
                      {(message as DecryptedChatMessage).e2eError}
                    </p>
                  ) : null}
                  {!message.deletedForEveryone &&
                  !isVoice &&
                  message.content &&
                  !(message as DecryptedChatMessage).e2eError ? (
                    <p className="text-sm whitespace-pre-wrap break-words">{message.content}</p>
                  ) : null}
                  {!message.deletedForEveryone && !isVoice && message.attachments?.length ? (
                    <div className="mt-2 space-y-1.5">
                      {message.attachments.map((att) =>
                        att.mimeType.startsWith('image/') ? (
                          <AuthenticatedAttachmentImage
                            key={att.id}
                            url={att.contentUrl}
                            fileName={att.fileName}
                            token={sessionToken}
                          />
                        ) : (
                          <button
                            key={att.id}
                            type="button"
                            className={`inline-flex items-center gap-1.5 text-xs underline ${
                              mine ? 'text-blue-100' : 'text-app-secondary'
                            }`}
                            onClick={() =>
                              void openAuthenticatedAttachment(att.contentUrl, sessionToken, att.fileName)
                            }
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                            {att.fileName}
                          </button>
                        )
                      )}
                    </div>
                  ) : null}
                  {message.reactions && message.reactions.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {message.reactions.map((r) => (
                        <button
                          key={r.emoji}
                          type="button"
                          title={r.userIds.join(', ')}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] border ${
                            r.reactedByMe
                              ? mine
                                ? 'bg-white/25 border-white/40'
                                : 'bg-[var(--brand-primary)]/15 border-[var(--brand-primary)]'
                              : mine
                                ? 'bg-white/10 border-white/20'
                                : 'bg-app-muted border-app-border'
                          }`}
                          onClick={() => void queueOrRunAction('react', message.id, { emoji: r.emoji })}
                        >
                          <span>{r.emoji}</span>
                          <span>{r.count}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div
                    className={`mt-1.5 flex items-center justify-end gap-1.5 text-[10px] ${
                      mine ? 'text-blue-100' : 'text-app-muted-fg'
                    }`}
                  >
                    {message.pinned ? <Pin className="w-3 h-3" aria-label="Épinglé" /> : null}
                    {message.starredByMe ? <Star className="w-3 h-3" aria-label="Favori" /> : null}
                    {message.editedAt ? <span>modifié</span> : null}
                    <span>{formatTime(message.sentAt || message.createdAt)}</span>
                    {mine ? (
                      <MessageReceiptTicks
                        status={resolveTickStatus(message)}
                        readAt={message.readAt}
                        mine
                      />
                    ) : null}
                  </div>
                  {message.isUrgent ? (
                    <p className={`mt-1 text-[10px] font-semibold ${mine ? 'text-amber-100' : 'text-amber-700 dark:text-amber-300'}`}>
                      Urgent
                    </p>
                  ) : null}
                  {message.fieldReportLabel ? (
                    <p className={`mt-1 text-[10px] ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
                      Fiche · {message.fieldReportLabel}
                    </p>
                  ) : null}
                  {message.acknowledgement?.pendingForMe ? (
                    <button
                      type="button"
                      className="mt-2 ui-btn-primary text-xs !min-h-[36px]"
                      onClick={() => {
                        void (async () => {
                          if (!currentUser || !repository) return;
                          try {
                            await repository.acknowledgeMessage(currentUser, message.id);
                            pushToast('success', 'Réception confirmée');
                            await onRefreshMessages?.();
                          } catch (err) {
                            pushToast(
                              'error',
                              'Confirmation impossible',
                              err instanceof Error ? err.message : undefined
                            );
                          }
                        })();
                      }}
                    >
                      Confirmer la réception
                    </button>
                  ) : null}
                  {message.acknowledgement?.acknowledgedAt ? (
                    <p className={`mt-1 text-[10px] ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
                      Accusé reçu · {new Date(message.acknowledgement.acknowledgedAt).toLocaleString('fr-FR')}
                    </p>
                  ) : null}
                </div>
              </div>
              </React.Fragment>
            );
          })}
          <PresenceIndicator state={peerPresence} peerRole={conversation.peerRole} />
          <div ref={bottomRef} />
        </div>
      </div>

      <footer className="shrink-0 border-t border-app-border bg-app-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2 z-[1]">
        {replyTo ? (
          <div className="flex items-start gap-2 rounded-lg border border-app-border bg-app-muted px-3 py-2">
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-app-primary truncate">
                Réponse à {replyTo.senderName || conversation.peerName}
              </p>
              <p className="text-app-muted-fg truncate">
                {replyTo.content ||
                  (replyTo.messageType === 'VOICE'
                    ? 'Note vocale'
                    : replyTo.messageType === 'IMAGE'
                      ? 'Image'
                      : 'Pièce jointe')}
              </p>
            </div>
            <button
              type="button"
              className="ui-btn-secondary !min-h-[32px] !min-w-[32px] !px-0 justify-center"
              aria-label="Annuler la réponse"
              onClick={() => setReplyTo(null)}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        {editTarget ? (
          <div className="flex items-start gap-2 rounded-lg border border-app-border bg-app-muted px-3 py-2">
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-app-primary">Modification du message</p>
              <p className="text-app-muted-fg">Seuls vos messages texte peuvent être modifiés.</p>
            </div>
            <button
              type="button"
              className="ui-btn-secondary !min-h-[32px] !min-w-[32px] !px-0 justify-center"
              aria-label="Annuler la modification"
              onClick={() => {
                setEditTarget(null);
                setEditDraft('');
              }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {projectOptions.length > 0 ? (
            <div className="flex-1 min-w-[160px]">
              <label htmlFor="msg-project" className="sr-only">
                Référencer un projet
              </label>
              <select
                id="msg-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="ui-input text-xs !min-h-[36px]"
              >
                <option value="">Sans référence projet</option>
                {projectOptions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {reportOptions.length > 0 ? (
            <div className="flex-1 min-w-[160px]">
              <label htmlFor="msg-report" className="sr-only">
                Référencer une fiche
              </label>
              <select
                id="msg-report"
                value={fieldReportId}
                onChange={(e) => setFieldReportId(e.target.value)}
                className="ui-input text-xs !min-h-[36px]"
              >
                <option value="">Sans référence fiche</option>
                {reportOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-app-secondary">
          <label className="inline-flex items-center gap-1.5 min-h-[36px]">
            <input
              type="checkbox"
              checked={isUrgent}
              onChange={(e) => setIsUrgent(e.target.checked)}
            />
            Urgent
          </label>
          <label className="inline-flex items-center gap-1.5 min-h-[36px]">
            <input
              type="checkbox"
              checked={requiresAck}
              onChange={(e) => setRequiresAck(e.target.checked)}
            />
            Demander un accusé de réception
          </label>
        </div>

        {attachments.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att, idx) => (
              <span
                key={`${att.fileName}-${idx}`}
                className="inline-flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md border border-app-border bg-app-muted"
              >
                <Paperclip className="w-3 h-3" />
                <span className="max-w-[140px] truncate">{att.fileName}</span>
                <button
                  type="button"
                  aria-label="Retirer la pièce jointe"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-0.5 rounded hover:bg-app-card"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {error ? (
          <p className="text-xs text-app-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className={`flex items-end gap-2 ${voiceUiActive ? 'flex-col items-stretch' : ''}`}>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            multiple
            className="sr-only"
            onChange={(e) => {
              void handlePickFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {!voiceUiActive ? (
            <button
              type="button"
              className="ui-btn-secondary !min-h-[44px] !min-w-[44px] !px-0 justify-center"
              aria-label="Joindre un fichier"
              onClick={() => fileRef.current?.click()}
              disabled={sending || attachments.length >= 3}
            >
              <Paperclip className="w-4 h-4" />
            </button>
          ) : null}
          <div className={voiceUiActive ? 'w-full' : 'shrink-0'}>
            <VoiceNoteRecorder
              disabled={sending}
              onRecordingChange={(active) => {
                setVoiceUiActive(active);
                void pushPresence(active ? 'recording' : draft.trim() ? 'typing' : 'idle');
              }}
              onSend={handleSendVoice}
            />
          </div>
          {!voiceUiActive ? (
            <>
              <textarea
                ref={textareaRef}
                rows={1}
                value={editTarget ? editDraft : draft}
                onChange={(e) => {
                  if (editTarget) {
                    setEditDraft(e.target.value);
                  } else {
                    onDraftChange(e.target.value);
                  }
                  const el = e.target;
                  el.style.height = 'auto';
                  el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={editTarget ? 'Modifier le message…' : 'Écrire un message…'}
                className="ui-input flex-1 !min-h-[44px] max-h-[140px] resize-none py-2.5"
                aria-label={editTarget ? 'Modifier le message' : 'Message'}
              />
              <button
                type="button"
                className="ui-btn-primary !min-h-[44px] !min-w-[44px] !px-0 justify-center"
                aria-label={editTarget ? 'Enregistrer' : 'Envoyer'}
                disabled={
                  sending ||
                  (editTarget
                    ? !editDraft.trim()
                    : !draft.trim() && attachments.length === 0)
                }
                onClick={() => void handleSend()}
              >
                <Send className="w-4 h-4" />
              </button>
            </>
          ) : null}
        </div>
        <p className="text-[10px] text-app-muted-fg">
          Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne · Clic droit / appui long pour les actions
          {!isOnline ? ' · Hors ligne : le message sera synchronisé plus tard' : ''}
        </p>
      </footer>

      {currentUser && menu ? (
        <MessageActionMenu
          message={menu.message}
          currentUser={currentUser}
          open
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          onAction={(action) => void handleMenuAction(action)}
        />
      ) : null}

      <ReactionPicker
        open={Boolean(reactTarget)}
        anchor={reactTarget?.anchor ?? null}
        onClose={() => setReactTarget(null)}
        onPick={(emoji) => {
          if (!reactTarget) return;
          void queueOrRunAction('react', reactTarget.message.id, { emoji });
        }}
      />

      {infoMessage ? (
        <MessageInfoDialog message={infoMessage} onClose={() => setInfoMessage(null)} />
      ) : null}

      {starredOpen ? (
        <div
          className="fixed inset-0 z-[90] bg-black/40 flex items-end sm:items-center justify-center p-3"
          role="dialog"
          aria-label="Messages favoris"
          onClick={() => setStarredOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-app-border bg-app-card shadow-xl max-h-[70vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-app-border flex items-center justify-between">
              <h2 className="text-sm font-semibold">Favoris (privés)</h2>
              <button type="button" className="ui-btn-secondary text-xs" onClick={() => setStarredOpen(false)}>
                Fermer
              </button>
            </div>
            <ul className="overflow-y-auto max-h-[55vh] p-2">
              {starredItems.length === 0 ? (
                <li className="text-xs text-app-muted-fg px-2 py-4">Aucun message favori dans cette conversation.</li>
              ) : (
                starredItems.map((s) => {
                  const msg = messages.find((m) => m.id === s.messageId);
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        className="w-full text-left rounded-lg px-3 py-2 hover:bg-app-muted"
                        onClick={() => {
                          setStarredOpen(false);
                          scrollToMessage(s.messageId);
                        }}
                      >
                        <p className="text-sm text-app-primary truncate">
                          {msg?.content ||
                            (msg?.messageType === 'VOICE' ? 'Note vocale' : 'Message favori')}
                        </p>
                        <p className="text-[10px] text-app-muted-fg">
                          {new Date(s.starredAt).toLocaleString('fr-FR')}
                        </p>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
};
