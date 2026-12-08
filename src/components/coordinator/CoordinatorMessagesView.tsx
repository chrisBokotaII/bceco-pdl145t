import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Heart, MessageCircle, Paperclip, Pin, Search } from 'lucide-react';
import { PageHeader } from '../common/PageHeader';
import {
  ConversationActionMenu,
  ConversationOverflowButton,
  type ConversationMenuAction,
} from '../messaging/ConversationActionMenu';
import { MessageThread } from '../messaging/MessageThread';
import { ProfileAvatar } from '../common/ProfileAvatar';
import { useApp } from '../../context/AppContext';
import {
  getConversationPref,
  patchConversationPref,
  readConversationListPrefs,
  type ConversationListPref,
} from '../../domain/conversationListPrefs';
import type { ChatMessage, ConversationSummary } from '../../types/domain';
import {
  decryptIncomingMessages,
  encryptOutgoingMessage,
  ensureE2eIdentity,
} from '../../services/e2e/e2eMessaging';

function formatListTime(iso?: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

/**
 * Coordinator inbox: two-panel Agent conversations (search, unread, history).
 */
export const CoordinatorMessagesView: React.FC = () => {
  const {
    currentUser,
    repository,
    users,
    projects,
    assignments,
    isOnline,
    pushToast,
    refreshUnreadMessages,
    unreadMessageCount,
    sessionToken,
  } = useApp();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [startAgentId, setStartAgentId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [listPrefsVersion, setListPrefsVersion] = useState(0);
  const [convMenu, setConvMenu] = useState<{
    conversation: ConversationSummary;
    prefs: ConversationListPref;
    anchor: { x: number; y: number };
  } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 350);
    return () => window.clearTimeout(t);
  }, [query]);

  const selected = conversations.find((c) => c.id === selectedId) ?? null;

  const listPrefs = useMemo(() => {
    if (!currentUser) return {};
    void listPrefsVersion;
    return readConversationListPrefs(currentUser.id);
  }, [currentUser, listPrefsVersion]);

  const visibleConversations = useMemo(() => {
    let list = [...conversations];
    if (urgentOnly) list = list.filter((c) => c.hasUrgent);
    list = list.filter((c) => {
      const p = listPrefs[c.id] || {};
      if (showArchived) return Boolean(p.archived);
      return !p.archived;
    });
    if (favoritesOnly) list = list.filter((c) => listPrefs[c.id]?.favorite);
    if (unreadOnly) {
      list = list.filter((c) => c.unreadCount > 0 || listPrefs[c.id]?.markedUnread);
    }
    list.sort((a, b) => {
      const ap = listPrefs[a.id]?.pinned ? 1 : 0;
      const bp = listPrefs[b.id]?.pinned ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt);
    });
    return list;
  }, [conversations, urgentOnly, showArchived, favoritesOnly, unreadOnly, listPrefs]);

  const openConversationMenu = (c: ConversationSummary, anchor: { x: number; y: number }) => {
    if (!currentUser) return;
    setConvMenu({
      conversation: c,
      prefs: getConversationPref(currentUser.id, c.id),
      anchor,
    });
  };

  const handleConversationAction = async (action: ConversationMenuAction) => {
    if (!currentUser || !repository || !convMenu) return;
    const c = convMenu.conversation;
    const prefs = convMenu.prefs;
    try {
      switch (action) {
        case 'archive':
          patchConversationPref(currentUser.id, c.id, { archived: !prefs.archived });
          if (!prefs.archived && selectedId === c.id) {
            setSelectedId(null);
            setMessages([]);
            setMobileShowThread(false);
          }
          pushToast('success', prefs.archived ? 'Discussion désarchivée' : 'Discussion archivée');
          break;
        case 'pin':
          patchConversationPref(currentUser.id, c.id, { pinned: !prefs.pinned });
          break;
        case 'favorite':
          patchConversationPref(currentUser.id, c.id, { favorite: !prefs.favorite });
          break;
        case 'markUnread':
          await repository.markConversationUnread(currentUser, c.id);
          patchConversationPref(currentUser.id, c.id, { markedUnread: true });
          await refreshList();
          pushToast('info', 'Marquée comme non lue');
          break;
        case 'close':
          if (selectedId === c.id) {
            setSelectedId(null);
            setMessages([]);
            setMobileShowThread(false);
          }
          break;
        case 'clear': {
          const ok = window.confirm(
            `Effacer les messages de la discussion avec ${c.peerName} pour vous uniquement ? L’historique reste disponible pour l’autre participant.`
          );
          if (!ok) return;
          await repository.clearConversationForMe(currentUser, c.id);
          if (selectedId === c.id) setMessages([]);
          await refreshList();
          pushToast('success', 'Messages effacés pour vous');
          break;
        }
        case 'delete': {
          const ok = window.confirm(
            `Supprimer la discussion avec ${c.peerName} de votre boîte ? Elle sera archivée et les messages masqués pour vous. Aucun message d’audit n’est détruit côté serveur.`
          );
          if (!ok) return;
          await repository.clearConversationForMe(currentUser, c.id);
          patchConversationPref(currentUser.id, c.id, { archived: true, pinned: false });
          if (selectedId === c.id) {
            setSelectedId(null);
            setMessages([]);
            setMobileShowThread(false);
          }
          await refreshList();
          pushToast('success', 'Discussion retirée de votre boîte');
          break;
        }
      }
      setListPrefsVersion((v) => v + 1);
    } catch (err) {
      pushToast('error', 'Action impossible', err instanceof Error ? err.message : undefined);
    }
  };

  const agentOptions = useMemo(
    () =>
      users
        .filter((u) => u.role === 'AGENT_TERRAIN' && u.isActive)
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [users]
  );

  // Only projects actively assigned to the agent in this conversation.
  const projectOptions = useMemo(() => {
    if (!selected) return [];
    const assignedIds = new Set(
      assignments
        .filter((a) => a.agentId === selected.agentId && a.status === 'ACTIVE')
        .map((a) => a.projectId)
    );
    return projects
      .filter((p) => assignedIds.has(p.id))
      .map((p) => ({
        id: p.id,
        label: `${p.matrixNumber} — ${p.projectName}`,
      }));
  }, [projects, assignments, selected]);

  const refreshList = useCallback(async () => {
    if (!currentUser || !repository) return;
    setLoadingList(true);
    setError(null);
    try {
      const list = await repository.listConversations(currentUser, {
        q: debouncedQuery || undefined,
        unreadOnly,
      });
      setConversations(list);
      await refreshUnreadMessages();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les conversations.');
    } finally {
      setLoadingList(false);
    }
  }, [currentUser, repository, debouncedQuery, unreadOnly, refreshUnreadMessages]);

  const openThread = useCallback(
    async (conversationId: string) => {
      if (!currentUser || !repository) return;
      setSelectedId(conversationId);
      setMobileShowThread(true);
      setLoadingThread(true);
      try {
        await ensureE2eIdentity(currentUser, repository);
        const convMeta =
          conversations.find((c) => c.id === conversationId) ||
          (await repository.listConversations(currentUser)).find((c) => c.id === conversationId);
        const msgs = await repository.listMessages(currentUser, conversationId, { limit: 100 });
        if (convMeta) {
          setMessages(
            await decryptIncomingMessages(currentUser, repository, convMeta, msgs, sessionToken)
          );
        } else {
          setMessages(msgs);
        }
        await repository.markConversationRead(currentUser, conversationId);
        await refreshList();
      } catch (err) {
        pushToast('error', 'Conversation', err instanceof Error ? err.message : 'Chargement impossible.');
      } finally {
        setLoadingThread(false);
      }
    },
    [currentUser, repository, pushToast, refreshList, conversations, sessionToken]
  );

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    if (!isOnline || !currentUser || !repository || !selectedId) return;
    const id = window.setInterval(() => {
      void openThread(selectedId);
    }, 25_000);
    return () => window.clearInterval(id);
  }, [isOnline, currentUser, repository, selectedId, openThread]);

  const handleStartConversation = async () => {
    if (!currentUser || !repository || !startAgentId) return;
    try {
      const conv = await repository.openConversation(currentUser, { agentId: startAgentId });
      setStartAgentId('');
      await refreshList();
      await openThread(conv.id);
      pushToast('success', 'Conversation ouverte', conv.peerName);
    } catch (err) {
      pushToast('error', 'Ouverture impossible', err instanceof Error ? err.message : 'Erreur');
    }
  };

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
    if (!currentUser || !repository || !selected) return;
    if (!isOnline) {
      pushToast('warning', 'Hors ligne', 'Reconnectez-vous pour envoyer un message coordinateur.');
      throw new Error('Connexion requise pour envoyer depuis le compte Coordonnateur.');
    }
    const resolvedType =
      input.messageType ||
      (input.attachments?.some((a) => a.mimeType.startsWith('audio/'))
        ? 'VOICE'
        : input.attachments?.some((a) => a.mimeType === 'application/pdf')
          ? 'FILE'
          : input.attachments?.length
            ? 'IMAGE'
            : 'TEXT');
    const encrypted = await encryptOutgoingMessage(currentUser, repository, selected, {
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
    const result = await repository.sendMessage(currentUser, selected.id, encrypted);
    const [decrypted] = await decryptIncomingMessages(
      currentUser,
      repository,
      selected,
      [result.message],
      sessionToken
    );
    setMessages((prev) =>
      prev.some((m) => m.id === result.message.id) ? prev : [...prev, decrypted || result.message]
    );
    await refreshList();
  };

  const refreshThreadMessages = async () => {
    if (!currentUser || !repository || !selected || !isOnline) return;
    const msgs = await repository.listMessages(currentUser, selected.id, { limit: 100 });
    setMessages(
      await decryptIncomingMessages(currentUser, repository, selected, msgs, sessionToken)
    );
  };

  if (!currentUser) return null;

  return (
    <div className="ui-page !gap-3 h-[calc(100dvh-8.5rem)] md:h-[calc(100dvh-5rem)] flex flex-col">
      <PageHeader
        eyebrow="Coordonnateur"
        title="Messages"
        subtitle="Conversations privées avec les agents de terrain"
        actions={
          unreadMessageCount > 0 ? (
            <span className="ui-chip-warning font-mono text-xs">{unreadMessageCount} non lus</span>
          ) : null
        }
      />

      {error ? (
        <div
          className="shrink-0 text-sm text-app-error bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-md px-3 py-2"
          role="alert"
        >
          {error}
          <button type="button" className="ui-btn-secondary text-xs mt-2" onClick={() => void refreshList()}>
            Réessayer
          </button>
        </div>
      ) : null}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] gap-3">
        {/* List panel */}
        <aside
          className={`ui-card overflow-hidden flex flex-col min-h-0 ${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-app-border space-y-2 bg-app-muted/40">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-app-muted-fg" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un agent ou un message…"
                className="ui-input !pl-9 text-xs"
                aria-label="Rechercher des conversations"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`text-xs px-2.5 py-1.5 rounded-full border min-h-[36px] ${
                  !unreadOnly && !favoritesOnly && !showArchived
                    ? 'bg-app-sidebar text-white border-transparent'
                    : 'bg-app-card border-app-border text-app-secondary'
                }`}
                onClick={() => {
                  setUnreadOnly(false);
                  setFavoritesOnly(false);
                  setShowArchived(false);
                }}
              >
                Tous
              </button>
              <button
                type="button"
                className={`text-xs px-2.5 py-1.5 rounded-full border min-h-[36px] ${
                  unreadOnly
                    ? 'bg-app-sidebar text-white border-transparent'
                    : 'bg-app-card border-app-border text-app-secondary'
                }`}
                onClick={() => {
                  setUnreadOnly(true);
                  setFavoritesOnly(false);
                  setShowArchived(false);
                }}
              >
                Non lus{unreadMessageCount > 0 ? ` ${unreadMessageCount}` : ''}
              </button>
              <button
                type="button"
                className={`text-xs px-2.5 py-1.5 rounded-full border min-h-[36px] ${
                  favoritesOnly
                    ? 'bg-app-sidebar text-white border-transparent'
                    : 'bg-app-card border-app-border text-app-secondary'
                }`}
                onClick={() => {
                  setFavoritesOnly(true);
                  setUnreadOnly(false);
                  setShowArchived(false);
                }}
              >
                Favoris
              </button>
              <button
                type="button"
                className={`text-xs px-2.5 py-1.5 rounded-full border min-h-[36px] ${
                  urgentOnly
                    ? 'bg-amber-700 text-white border-transparent'
                    : 'bg-app-card border-app-border text-app-secondary'
                }`}
                onClick={() => setUrgentOnly((v) => !v)}
              >
                Urgents
              </button>
              <button
                type="button"
                className={`text-xs px-2.5 py-1.5 rounded-full border min-h-[36px] ${
                  showArchived
                    ? 'bg-app-sidebar text-white border-transparent'
                    : 'bg-app-card border-app-border text-app-secondary'
                }`}
                onClick={() => {
                  setShowArchived(true);
                  setUnreadOnly(false);
                  setFavoritesOnly(false);
                }}
              >
                Archives
              </button>
            </div>
            <div className="flex gap-2">
              <select
                className="ui-input text-xs flex-1"
                value={startAgentId}
                onChange={(e) => setStartAgentId(e.target.value)}
                aria-label="Démarrer une conversation avec un agent"
              >
                <option value="">Nouvelle conversation…</option>
                {agentOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ui-btn-primary text-xs !min-h-[40px]"
                disabled={!startAgentId}
                onClick={() => void handleStartConversation()}
              >
                Ouvrir
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loadingList && conversations.length === 0 ? (
              <div className="p-4 space-y-3 animate-pulse">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-14 rounded-lg bg-app-muted" />
                ))}
              </div>
            ) : null}
            {!loadingList && visibleConversations.length === 0 ? (
              <div className="ui-empty m-4">
                <p className="text-sm font-semibold">Aucune conversation</p>
                <p className="text-xs text-app-muted-fg mt-1">
                  {showArchived
                    ? 'Aucune discussion archivée.'
                    : 'Ouvrez une conversation avec un agent autorisé pour commencer.'}
                </p>
              </div>
            ) : null}
            <ul className="divide-y divide-app-border">
              {visibleConversations.map((c) => {
                const active = c.id === selectedId;
                const pref = listPrefs[c.id] || {};
                const showUnread = c.unreadCount > 0 || pref.markedUnread;
                return (
                  <li key={c.id} className="group relative">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (pref.markedUnread && currentUser) {
                          patchConversationPref(currentUser.id, c.id, { markedUnread: false });
                          setListPrefsVersion((v) => v + 1);
                        }
                        void openThread(c.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void openThread(c.id);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openConversationMenu(c, { x: e.clientX, y: e.clientY });
                      }}
                      onTouchStart={(e) => {
                        const touch = e.touches[0];
                        if (!touch) return;
                        const x = touch.clientX;
                        const y = touch.clientY;
                        const timer = window.setTimeout(() => {
                          openConversationMenu(c, { x, y });
                        }, 520);
                        const clear = () => {
                          window.clearTimeout(timer);
                          window.removeEventListener('touchend', clear);
                          window.removeEventListener('touchmove', clear);
                          window.removeEventListener('touchcancel', clear);
                        };
                        window.addEventListener('touchend', clear);
                        window.addEventListener('touchmove', clear);
                        window.addEventListener('touchcancel', clear);
                      }}
                      className={`w-full text-left px-3 py-3 flex gap-3 min-h-[64px] cursor-pointer hover:bg-app-muted/70 transition-colors ${
                        active ? 'bg-app-muted' : ''
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden border border-app-border bg-app-card flex items-center justify-center">
                          <ProfileAvatar
                            url={c.peerAvatarUrl}
                            className="w-full h-full object-cover"
                            iconClassName="w-5 h-5 text-app-muted-fg"
                          />
                        </div>
                        {showUnread ? (
                          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                            {c.unreadCount > 9 ? '9+' : Math.max(1, c.unreadCount)}
                          </span>
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-app-primary truncate flex items-center gap-1">
                            <span className="truncate">{c.peerName}</span>
                            {pref.pinned ? <Pin className="w-3 h-3 shrink-0 text-app-muted-fg" /> : null}
                            {pref.favorite ? (
                              <Heart className="w-3 h-3 shrink-0 text-app-accent fill-current" />
                            ) : null}
                          </p>
                          <span className="text-[10px] text-app-muted-fg shrink-0">
                            {formatListTime(c.lastMessageAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-app-muted-fg truncate">
                          {c.projectLabel || c.peerProvinceScope || 'Agent de terrain'}
                        </p>
                        <p className="text-xs text-app-secondary truncate mt-0.5 flex items-center gap-1">
                          {c.hasAttachment ? <Paperclip className="w-3 h-3 shrink-0" /> : null}
                          <span className="truncate">{c.lastMessagePreview || 'Aucun message'}</span>
                        </p>
                      </div>
                      <div
                        className="shrink-0 self-center"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <ConversationOverflowButton
                          label={`Actions pour ${c.peerName}`}
                          onOpen={(anchor) => openConversationMenu(c, anchor)}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>

        {/* Thread panel */}
        <section
          className={`ui-card overflow-hidden min-h-0 ${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          } flex-col`}
        >
          {selected ? (
            <>
              <div className="lg:hidden px-3 py-2 border-b border-app-border">
                <button
                  type="button"
                  className="text-xs font-medium text-app-secondary"
                  onClick={() => setMobileShowThread(false)}
                >
                  ← Conversations
                </button>
              </div>
              <MessageThread
                conversation={selected}
                messages={messages}
                loading={loadingThread}
                peerSubtitle={`Agent de terrain${selected.peerProvinceScope ? ` · ${selected.peerProvinceScope}` : ''}`}
                emptyTitle="Démarrez la conversation"
                emptyDetail="Écrivez au agent pour clarifier une fiche, une affectation ou une difficulté terrain."
                projectOptions={projectOptions}
                conversationsForForward={conversations}
                onSend={handleSend}
                onRefreshMessages={refreshThreadMessages}
              />
            </>
          ) : (
            <div className="ui-empty m-auto max-w-sm text-center p-6">
              <MessageCircle className="w-8 h-8 text-app-muted-fg mx-auto mb-3" />
              <p className="text-sm font-semibold text-app-primary">Sélectionnez une conversation</p>
              <p className="text-xs text-app-muted-fg mt-2">
                Choisissez un agent dans la liste ou ouvrez une nouvelle conversation privée.
              </p>
            </div>
          )}
        </section>
      </div>

      {convMenu ? (
        <ConversationActionMenu
          open
          anchor={convMenu.anchor}
          prefs={convMenu.prefs}
          peerName={convMenu.conversation.peerName}
          onClose={() => setConvMenu(null)}
          onAction={(action) => void handleConversationAction(action)}
        />
      ) : null}
    </div>
  );
};
