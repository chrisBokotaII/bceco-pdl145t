import React, { useEffect, useLayoutEffect, useRef } from 'react';
import {
  Copy,
  Forward,
  Info,
  ChevronDown,
  Pencil,
  Pin,
  Reply,
  SmilePlus,
  Star,
  Trash2,
} from 'lucide-react';
import type { ChatMessage, UserProfile } from '../../types/domain';
import {
  MESSAGE_DELETE_EVERYONE_WINDOW_MS,
  MESSAGE_EDIT_WINDOW_MS,
} from '../../domain/messagingActions';

export type MessageMenuAction =
  | 'info'
  | 'reply'
  | 'copy'
  | 'react'
  | 'forward'
  | 'pin'
  | 'star'
  | 'edit'
  | 'delete';

interface Props {
  message: ChatMessage;
  currentUser: UserProfile;
  open: boolean;
  anchor: { x: number; y: number } | null;
  onClose: () => void;
  onAction: (action: MessageMenuAction) => void;
}

function canEdit(message: ChatMessage, user: UserProfile): boolean {
  if (message.senderId !== user.id || message.deletedForEveryone) return false;
  if (message.messageType !== 'TEXT') return false;
  return Date.now() - new Date(message.createdAt).getTime() <= MESSAGE_EDIT_WINDOW_MS;
}

function canDeleteEveryone(message: ChatMessage, user: UserProfile): boolean {
  if (message.senderId !== user.id || message.deletedForEveryone) return false;
  return Date.now() - new Date(message.createdAt).getTime() <= MESSAGE_DELETE_EVERYONE_WINDOW_MS;
}

function canForward(message: ChatMessage, user: UserProfile): boolean {
  return (
    user.role === 'COORDINATEUR' &&
    message.senderId === user.id &&
    !message.deletedForEveryone &&
    message.senderRole === 'COORDINATEUR'
  );
}

/**
 * WhatsApp-style floating message context menu (right-click / long-press / chevron).
 * BCECO navy/blue theming; light + dark surfaces.
 */
export const MessageActionMenu: React.FC<Props> = ({
  message,
  currentUser,
  open,
  anchor,
  onClose,
  onAction,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const firstItemRef = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    if (!open || !anchor || !ref.current) return;
    const el = ref.current;
    const rect = el.getBoundingClientRect();
    let left = anchor.x;
    let top = anchor.y;
    if (left + rect.width > window.innerWidth - 10) left = window.innerWidth - rect.width - 10;
    if (top + rect.height > window.innerHeight - 10) top = window.innerHeight - rect.height - 10;
    if (left < 10) left = 10;
    if (top < 10) top = 10;
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    firstItemRef.current?.focus();
  }, [open, anchor]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (!ref.current) return;
      const items = Array.from(
        ref.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      );
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(idx + 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1]?.focus();
      }
    };
    const onPointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointer);
    };
  }, [open, onClose]);

  if (!open || !anchor) return null;

  const mine = message.senderId === currentUser.id;
  const items: Array<{
    id: MessageMenuAction;
    label: string;
    icon: React.ReactNode;
    enabled: boolean;
    danger?: boolean;
    hint?: string;
    separatorBefore?: boolean;
  }> = [
    {
      id: 'info',
      label: 'Infos du message',
      icon: <Info strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: true,
    },
    {
      id: 'reply',
      label: 'Répondre',
      icon: <Reply strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: !message.deletedForEveryone,
    },
    {
      id: 'copy',
      label: 'Copier',
      icon: <Copy strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: Boolean(message.content) && !message.deletedForEveryone,
      hint: !message.content ? 'Aucun texte à copier' : undefined,
    },
    {
      id: 'react',
      label: 'Réagir',
      icon: <SmilePlus strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: !message.deletedForEveryone,
    },
    {
      id: 'forward',
      label: 'Transférer',
      icon: <Forward strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: canForward(message, currentUser),
      hint: !canForward(message, currentUser)
        ? 'Réservé aux messages du Coordonnateur vers une autre conversation Agent.'
        : undefined,
    },
    {
      id: 'pin',
      label: message.pinned ? 'Désépingler' : 'Épingler',
      icon: <Pin strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: !message.deletedForEveryone,
    },
    {
      id: 'star',
      label: message.starredByMe ? 'Retirer l’étoile' : 'Étoile',
      icon: <Star strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: !message.deletedForEveryone,
      separatorBefore: true,
    },
    {
      id: 'edit',
      label: 'Modifier',
      icon: <Pencil strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: canEdit(message, currentUser),
    },
    {
      id: 'delete',
      label: 'Supprimer',
      icon: <Trash2 strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      enabled: mine && !message.deletedForEveryone,
      danger: true,
      separatorBefore: true,
      hint: !mine
        ? 'Vous ne pouvez supprimer que vos propres messages.'
        : canDeleteEveryone(message, currentUser)
          ? 'Pour vous ou pour tout le monde'
          : 'Masquer pour vous uniquement',
    },
  ];

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Actions du message"
      className="fixed z-[80] w-[min(260px,calc(100vw-20px))] overflow-hidden rounded-xl border border-black/8 dark:border-white/10 bg-[#f7f8fa] dark:bg-[#233138] text-[#111b21] dark:text-[#e9edef] shadow-[0_8px_24px_rgba(11,20,26,0.28)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.55)] py-1.5 origin-top-left animate-[msgMenuIn_120ms_ease-out]"
      style={{ left: anchor.x, top: anchor.y }}
    >
      <style>{`
        @keyframes msgMenuIn {
          from { opacity: 0; transform: scale(0.96) translateY(-4px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
      {items.map((item, idx) => (
        <React.Fragment key={item.id}>
          {item.separatorBefore ? (
            <div className="my-1.5 mx-0 h-px bg-black/8 dark:bg-white/10" role="separator" />
          ) : null}
          <button
            ref={idx === 0 ? firstItemRef : undefined}
            type="button"
            role="menuitem"
            disabled={!item.enabled}
            title={item.hint}
            className={`w-full flex items-center gap-3.5 px-4 min-h-[44px] text-[15px] leading-none text-left transition-colors duration-100 ${
              item.enabled
                ? item.danger
                  ? 'text-[#ea0038] hover:bg-[#ea0038]/10 focus-visible:bg-[#ea0038]/10 focus-visible:outline-none'
                  : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.08] focus-visible:bg-black/[0.06] dark:focus-visible:bg-white/[0.08] focus-visible:outline-none'
                : 'opacity-40 cursor-not-allowed'
            }`}
            onClick={() => {
              if (!item.enabled) return;
              onAction(item.id);
              onClose();
            }}
          >
            <span
              className={`shrink-0 inline-flex w-5 justify-center ${
                item.enabled && item.danger
                  ? 'text-[#ea0038]'
                  : 'text-[#54656f] dark:text-[#aebac1]'
              }`}
              aria-hidden
            >
              {item.icon}
            </span>
            <span className="flex-1 truncate">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};

/** WhatsApp-like chevron trigger on the message bubble. Always visible enough for a11y. */
export const MessageOverflowButton: React.FC<{
  onOpen: (anchor: { x: number; y: number }) => void;
  label: string;
  mine?: boolean;
}> = ({ onOpen, label, mine }) => (
  <button
    type="button"
    className={`inline-flex items-center justify-center min-h-[28px] min-w-[28px] rounded-full transition-opacity ${
      mine
        ? 'text-white/80 hover:text-white hover:bg-white/15'
        : 'text-app-muted-fg hover:text-app-primary hover:bg-black/5 dark:hover:bg-white/10'
    } opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100`}
    aria-label={label}
    aria-haspopup="menu"
    onClick={(e) => {
      e.stopPropagation();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      onOpen({ x: r.left, y: r.bottom + 4 });
    }}
  >
    <ChevronDown className="w-4 h-4" strokeWidth={2} />
  </button>
);
