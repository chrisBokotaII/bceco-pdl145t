import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../common/PageHeader';
import { MessageThread, type LocalPendingMessage } from '../messaging/MessageThread';
import { useApp } from '../../context/AppContext';
import { generateUniqueId } from '../../domain/formatters';
import type { ChatMessage, ConversationSummary } from '../../types/domain';
import {
  enqueueMessageOutbox,
  flushMessageOutbox,
  listMessageOutbox,
  offlineStorage,
  retryMessageOutboxItem,
} from '../../services/offline/indexedDb';
import {
  decryptIncomingMessages,
  encryptOutgoingMessage,
  ensureE2eIdentity,
} from '../../services/e2e/e2eMessaging';

/**
 * Agent messaging: one private conversation with the Coordinator.
 */
export const AgentMessagesView: React.FC = () => {
  const {
    currentUser,
    repository,
    projects,
    assignments,
    reports,
    isOnline,
    authMode,
    pushToast,
    refreshUnreadMessages,
    sessionToken,
  } = useApp();

  const [conversation, setConversation] = useState<ConversationSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<LocalPendingMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const messagingSupported = authMode === 'NEON_POSTGRES' || authMode === 'DEMO_ADAPTER';

  const projectOptions = useMemo(() => {
    if (!currentUser) return [];
    const assignedIds = new Set(
      assignments
        .filter((a) => a.agentId === currentUser.id && a.status === 'ACTIVE')
        .map((a) => a.projectId)
    );
    return projects
      .filter((p) => assignedIds.has(p.id))
      .map((p) => ({
        id: p.id,
        label: `${p.matrixNumber} — ${p.projectName}`,
      }));
  }, [projects, assignments, currentUser]);

  const reportOptions = useMemo(() => {
    if (!currentUser) return [];
    return reports
      .filter((r) => r.agentId === currentUser.id)
      .slice(0, 40)
      .map((r) => ({
        id: r.id,
        label: `${r.matrixNumber} · ${r.status} · ${r.collectionDate || r.id}`,
      }));
  }, [reports, currentUser]);

  const loadPending = useCallback(async () => {
    if (!currentUser) return;
    const rows = await listMessageOutbox(currentUser.id).catch(() => []);
    setPending(
      rows.map((r) => ({
        clientMessageId: r.clientMessageId,
        content: r.content,
        createdAt: r.queuedAt,
        status: r.status,
        lastError: r.lastError,
        projectId: r.projectId,
        messageType: r.messageType,
        attachments: r.attachments,
      }))
    );
  }, [currentUser]);

  const bootstrapConversation = useCallback(async () => {
    if (!currentUser || !repository) return;
    if (!messagingSupported) {
      setError('La messagerie privée nécessite le mode Neon Postgres ou l’adaptateur démo.');
      setLoading(false);
      await loadPending();
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (!isOnline) {
        const cached = await offlineStorage.getCachedAgentConversation<ConversationSummary>(
          currentUser.id
        );
        if (cached) {
          setConversation(cached);
          setError(null);
        } else {
          setError('Hors ligne : aucune conversation mise en cache. Reconnectez-vous une fois.');
        }
        await loadPending();
        return;
      }

      const existing = await repository.listConversations(currentUser);
      let conv = existing[0] ?? null;
      if (!conv) {
        conv = await repository.openConversation(currentUser, {});
      }
      setConversation(conv);
      await offlineStorage.cacheAgentConversation(currentUser.id, conv);
      await ensureE2eIdentity(currentUser, repository);
      const msgs = await repository.listMessages(currentUser, conv.id, { limit: 80 });
      setMessages(
        await decryptIncomingMessages(currentUser, repository, conv, msgs, sessionToken)
      );
      await repository.markConversationRead(currentUser, conv.id);
      await refreshUnreadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger la messagerie.');
      const cached = await offlineStorage
        .getCachedAgentConversation<ConversationSummary>(currentUser.id)
        .catch(() => null);
      if (cached) setConversation(cached);
    } finally {
      await loadPending();
      setLoading(false);
    }
  }, [
    currentUser,
    repository,
    refreshUnreadMessages,
    loadPending,
    messagingSupported,
    isOnline,
    sessionToken,
  ]);

  useEffect(() => {
    void bootstrapConversation();
  }, [bootstrapConversation]);

  useEffect(() => {
    if (!isOnline || !currentUser || !repository || !conversation || !messagingSupported) return;
    let cancelled = false;
    const tick = async () => {
      try {
        await flushMessageOutbox(currentUser, repository);
        if (cancelled) return;
        const msgs = await repository.listMessages(currentUser, conversation.id, { limit: 80 });
        if (!cancelled) {
          setMessages(
            await decryptIncomingMessages(
              currentUser,
              repository,
              conversation,
              msgs,
              sessionToken
            )
          );
          await loadPending();
          await refreshUnreadMessages();
        }
      } catch {
        /* keep prior state */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 20_000);
    const onFocus = () => void tick();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [
    isOnline,
    currentUser,
    repository,
    conversation,
    loadPending,
    refreshUnreadMessages,
    messagingSupported,
    sessionToken,
  ]);

  const handleSend = async (input: {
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
  }) => {
    if (!currentUser || !repository || !conversation) return;

    const resolvedType =
      input.messageType ||
      (input.attachments?.some((a) => a.mimeType.startsWith('audio/'))
        ? 'VOICE'
        : input.attachments?.some((a) => a.mimeType === 'application/pdf')
          ? 'FILE'
          : input.attachments?.length
            ? 'IMAGE'
            : 'TEXT');

    const enqueueLocal = async (status: 'PENDING' | 'FAILED', lastError?: string) => {
      await enqueueMessageOutbox({
        id: generateUniqueId('MOX'),
        clientMessageId: input.clientMessageId,
        conversationId: conversation.id,
        agentId: currentUser.id,
        content: input.content,
        messageType: resolvedType,
        projectId: input.projectId ?? null,
        replyToMessageId: input.replyToMessageId ?? null,
        attachments: input.attachments,
        status,
        queuedAt: new Date().toISOString(),
        retryCount: 0,
        lastError,
      });
      await loadPending();
    };

    if (!isOnline) {
      await enqueueLocal('PENDING');
      pushToast('info', 'Message en attente', 'Il sera envoyé dès que la connexion revient.');
      return;
    }

    try {
      const encrypted = await encryptOutgoingMessage(currentUser, repository, conversation, {
        clientMessageId: input.clientMessageId,
        content: input.content,
        projectId: input.projectId,
        replyToMessageId: input.replyToMessageId ?? null,
        fieldReportId: input.fieldReportId ?? null,
        isUrgent: input.isUrgent,
        requiresAcknowledgement: input.requiresAcknowledgement,
        attachments: input.attachments,
        messageType: resolvedType,
      });
      const result = await repository.sendMessage(currentUser, conversation.id, encrypted);
      const [decrypted] = await decryptIncomingMessages(
        currentUser,
        repository,
        conversation,
        [result.message],
        sessionToken
      );
      setMessages((prev) =>
        prev.some((m) => m.id === result.message.id || m.clientMessageId === result.message.clientMessageId)
          ? prev
          : [...prev, decrypted || result.message]
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Échec d’envoi';
      await enqueueLocal('FAILED', message);
      pushToast('warning', 'Message conservé localement', message);
    }
  };

  const refreshThreadMessages = async () => {
    if (!currentUser || !repository || !conversation || !isOnline) return;
    const msgs = await repository.listMessages(currentUser, conversation.id, { limit: 80 });
    setMessages(
      await decryptIncomingMessages(currentUser, repository, conversation, msgs, sessionToken)
    );
  };

  const handleRetry = async (clientMessageId: string) => {
    if (!currentUser || !repository) return;
    await retryMessageOutboxItem(clientMessageId, currentUser, repository);
    await loadPending();
    if (conversation && isOnline) {
      const msgs = await repository.listMessages(currentUser, conversation.id, { limit: 80 });
      setMessages(
        await decryptIncomingMessages(currentUser, repository, conversation, msgs, sessionToken)
      );
    }
  };

  if (!currentUser) return null;

  return (
    <div className="ui-page !gap-0 h-[calc(100dvh-8.5rem)] md:h-[calc(100dvh-5rem)] flex flex-col">
      <div className="shrink-0 px-0 pb-3">
        <PageHeader
          eyebrow="Agent de terrain"
          title="Messages"
          subtitle="Conversation privée avec le Coordonnateur"
        />
      </div>

      {error ? (
        <div
          className="shrink-0 mb-3 text-sm text-app-error bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-md px-3 py-2"
          role="alert"
        >
          {error}
          <button
            type="button"
            className="ui-btn-secondary text-xs mt-2"
            onClick={() => void bootstrapConversation()}
          >
            Réessayer
          </button>
        </div>
      ) : null}

      <div className="flex-1 min-h-0 rounded-xl border border-app-border overflow-hidden bg-app-card shadow-sm">
        {conversation ? (
          <MessageThread
            conversation={conversation}
            messages={messages}
            pending={pending}
            loading={loading}
            peerSubtitle="Coordonnateur"
            syncHint={pending.length ? `${pending.length} en attente d’envoi` : undefined}
            projectOptions={projectOptions}
            reportOptions={reportOptions}
            onSend={handleSend}
            onRetryPending={handleRetry}
            onRefreshMessages={refreshThreadMessages}
            onMarkRead={() => {
              if (!repository || !currentUser || !conversation || !isOnline) return;
              void repository.markConversationRead(currentUser, conversation.id).then(() =>
                refreshUnreadMessages()
              );
            }}
          />
        ) : loading ? (
          <div className="p-6 text-sm text-app-muted-fg">Chargement de la conversation…</div>
        ) : (
          <div className="ui-empty m-6">
            <p className="text-sm font-semibold">Messagerie indisponible</p>
            <p className="text-xs text-app-muted-fg mt-1">{error || 'Réessayez plus tard.'}</p>
          </div>
        )}
      </div>
    </div>
  );
};
