import React, { useEffect, useRef } from 'react';
import { ALLOWED_MESSAGE_REACTIONS } from '../../domain/messagingActions';

interface Props {
  open: boolean;
  anchor: { x: number; y: number } | null;
  onClose: () => void;
  onPick: (emoji: string) => void;
}

/** Compact WhatsApp-style emoji reaction strip. */
export const ReactionPicker: React.FC<Props> = ({ open, anchor, onClose, onPick }) => {
  const ref = useRef<HTMLDivElement | null>(null);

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

  const left = Math.min(Math.max(8, anchor.x - 20), window.innerWidth - 320);
  const top = Math.min(Math.max(8, anchor.y - 56), window.innerHeight - 64);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Choisir une réaction"
      className="fixed z-[85] flex items-center gap-0.5 rounded-full border border-black/8 dark:border-white/10 bg-[#f7f8fa] dark:bg-[#233138] px-2 py-1.5 shadow-[0_8px_24px_rgba(11,20,26,0.28)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.55)]"
      style={{ left, top }}
    >
      {ALLOWED_MESSAGE_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          className="min-h-[44px] min-w-[40px] text-[22px] leading-none rounded-full hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:scale-110 transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
          onClick={() => {
            onPick(emoji);
            onClose();
          }}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
};
