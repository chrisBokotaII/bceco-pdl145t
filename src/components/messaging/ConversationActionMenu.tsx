import React, { useEffect, useLayoutEffect, useRef } from 'react';
import {
  Archive,
  CircleX,
  Heart,
  Mail,
  MoreVertical,
  Pin,
  Trash2,
  Ban,
} from 'lucide-react';
import type { ConversationListPref } from '../../domain/conversationListPrefs';

export type ConversationMenuAction =
  | 'archive'
  | 'pin'
  | 'markUnread'
  | 'favorite'
  | 'close'
  | 'clear'
  | 'delete';

interface Props {
  open: boolean;
  anchor: { x: number; y: number } | null;
  prefs: ConversationListPref;
  peerName: string;
  onClose: () => void;
  onAction: (action: ConversationMenuAction) => void;
}

/**
 * WhatsApp-style conversation list context menu.
 * Left-click still opens the chat; this opens via right-click or ⋮.
 */
export const ConversationActionMenu: React.FC<Props> = ({
  open,
  anchor,
  prefs,
  peerName,
  onClose,
  onAction,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const firstRef = useRef<HTMLButtonElement | null>(null);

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
    firstRef.current?.focus();
  }, [open, anchor]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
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

  const items: Array<{
    id: ConversationMenuAction;
    label: string;
    icon: React.ReactNode;
    danger?: boolean;
    separatorBefore?: boolean;
  }> = [
    {
      id: 'archive',
      label: prefs.archived ? 'Désarchiver' : 'Archiver la discussion',
      icon: <Archive strokeWidth={1.75} className="w-[18px] h-[18px]" />,
    },
    {
      id: 'pin',
      label: prefs.pinned ? 'Désépingler' : 'Épingler la discussion',
      icon: <Pin strokeWidth={1.75} className="w-[18px] h-[18px]" />,
    },
    {
      id: 'markUnread',
      label: 'Marquer comme non lu',
      icon: <Mail strokeWidth={1.75} className="w-[18px] h-[18px]" />,
    },
    {
      id: 'favorite',
      label: prefs.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris',
      icon: <Heart strokeWidth={1.75} className="w-[18px] h-[18px]" />,
    },
    {
      id: 'close',
      label: 'Fermer la discussion',
      icon: <CircleX strokeWidth={1.75} className="w-[18px] h-[18px]" />,
    },
    {
      id: 'clear',
      label: 'Effacer les messages',
      icon: <Ban strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      separatorBefore: true,
    },
    {
      id: 'delete',
      label: 'Supprimer la discussion',
      icon: <Trash2 strokeWidth={1.75} className="w-[18px] h-[18px]" />,
      danger: true,
    },
  ];

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={`Actions pour ${peerName}`}
      className="fixed z-[90] w-[min(280px,calc(100vw-20px))] overflow-hidden rounded-xl border border-black/8 dark:border-white/10 bg-[#f7f8fa] dark:bg-[#233138] text-[#111b21] dark:text-[#e9edef] shadow-[0_8px_24px_rgba(11,20,26,0.28)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.55)] py-1.5"
      style={{ left: anchor.x, top: anchor.y }}
    >
      {items.map((item, idx) => (
        <React.Fragment key={item.id}>
          {item.separatorBefore ? (
            <div className="my-1.5 h-px bg-black/8 dark:bg-white/10" role="separator" />
          ) : null}
          <button
            ref={idx === 0 ? firstRef : undefined}
            type="button"
            role="menuitem"
            className={`w-full flex items-center gap-3.5 px-4 min-h-[44px] text-[15px] text-left transition-colors ${
              item.danger
                ? 'text-[#ea0038] hover:bg-[#ea0038]/10'
                : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
            }`}
            onClick={() => {
              onAction(item.id);
              onClose();
            }}
          >
            <span
              className={`shrink-0 inline-flex w-5 justify-center ${
                item.danger ? 'text-[#ea0038]' : 'text-[#54656f] dark:text-[#aebac1]'
              }`}
              aria-hidden
            >
              {item.icon}
            </span>
            <span>{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};

export const ConversationOverflowButton: React.FC<{
  onOpen: (anchor: { x: number; y: number }) => void;
  label: string;
}> = ({ onOpen, label }) => (
  <button
    type="button"
    className="opacity-60 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 inline-flex items-center justify-center min-h-[32px] min-w-[32px] rounded-full text-app-muted-fg hover:bg-black/5 dark:hover:bg-white/10"
    aria-label={label}
    aria-haspopup="menu"
    onClick={(e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      onOpen({ x: r.right - 8, y: r.bottom + 4 });
    }}
  >
    <MoreVertical className="w-4 h-4" />
  </button>
);
