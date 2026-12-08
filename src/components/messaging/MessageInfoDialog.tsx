import React, { useEffect, useRef } from 'react';
import type { ChatMessage } from '../../types/domain';

interface Props {
  message: ChatMessage;
  onClose: () => void;
}

function fmt(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('fr-FR');
  } catch {
    return iso;
  }
}

export const MessageInfoDialog: React.FC<Props> = ({ message, onClose }) => {
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      className="rounded-xl border border-app-border bg-app-card text-app-primary p-0 max-w-md w-[min(92vw,420px)] shadow-xl backdrop:bg-black/40"
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="px-4 py-3 border-b border-app-border flex items-center justify-between">
        <h2 className="text-sm font-semibold">Infos du message</h2>
        <button type="button" className="ui-btn-secondary text-xs" onClick={onClose}>
          Fermer
        </button>
      </div>
      <div className="px-4 py-3 space-y-2 text-sm">
        <p>
          <span className="text-app-muted-fg">Expéditeur · </span>
          {message.senderName || message.senderId}
        </p>
        <p>
          <span className="text-app-muted-fg">Type · </span>
          {message.messageType}
          {message.messageType === 'VOICE' && message.attachments?.[0]?.durationMs
            ? ` · ${Math.round(message.attachments[0].durationMs / 1000)}s`
            : ''}
        </p>
        <p className="whitespace-pre-wrap break-words">
          <span className="text-app-muted-fg">Contenu · </span>
          {message.deletedForEveryone
            ? 'Message supprimé'
            : message.content || (message.attachments?.length ? 'Pièce jointe' : '—')}
        </p>
        <div className="border-t border-app-border pt-2 space-y-1 text-xs">
          <p>Envoyé · {fmt(message.sentAt || message.createdAt)}</p>
          <p>Persistance serveur · {fmt(message.createdAt)}</p>
          <p>Distribué · {fmt(message.deliveredAt)}</p>
          <p>Lu · {fmt(message.readAt)}</p>
          <p>Statut · {message.deliveryStatus}</p>
          {message.editedAt ? <p>Modifié · {fmt(message.editedAt)}</p> : null}
        </div>
      </div>
    </dialog>
  );
};
