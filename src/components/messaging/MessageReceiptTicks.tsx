import React from 'react';
import { AlertCircle, Check, CheckCheck, Clock3 } from 'lucide-react';
import type { MessageDeliveryStatus, OfflineMessageSyncStatus } from '../../types/domain';

type TickStatus = OfflineMessageSyncStatus | MessageDeliveryStatus;

interface Props {
  status: TickStatus;
  /** Authoritative server read timestamp — required for blue ticks. */
  readAt?: string | null;
  mine?: boolean;
}

/**
 * One grey = SENT, two grey = DELIVERED, two BCECO blue = READ.
 * Pending/sending show a clock; failed shows retry affordance via parent.
 */
export const MessageReceiptTicks: React.FC<Props> = ({ status, readAt, mine = true }) => {
  if (!mine) return null;

  if (status === 'PENDING' || status === 'SENDING') {
    return <Clock3 className="w-3.5 h-3.5 opacity-80" aria-label="En attente d’envoi" />;
  }
  if (status === 'FAILED') {
    return <AlertCircle className="w-3.5 h-3.5 text-amber-200" aria-label="Échec d’envoi" />;
  }

  const isRead = Boolean(readAt) || status === 'READ';
  if (isRead) {
    return (
      <CheckCheck
        className="w-3.5 h-3.5"
        style={{ color: 'var(--brand-primary)' }}
        aria-label="Lu"
      />
    );
  }
  if (status === 'DELIVERED') {
    return <CheckCheck className="w-3.5 h-3.5 opacity-80" aria-label="Distribué" />;
  }
  return <Check className="w-3.5 h-3.5 opacity-80" aria-label="Envoyé" />;
};
