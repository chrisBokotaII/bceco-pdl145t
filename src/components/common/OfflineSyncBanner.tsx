import React from 'react';
import { AlertTriangle, CloudOff, RefreshCw } from 'lucide-react';

interface Props {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  conflictCount?: number;
  onOpenSync?: () => void;
}

/**
 * First-class offline / sync status — visible, not blocking.
 * Never claims data is synchronized when a queue remains.
 */
export const OfflineSyncBanner: React.FC<Props> = ({
  isOnline,
  isSyncing,
  pendingCount,
  conflictCount = 0,
  onOpenSync,
}) => {
  if (isOnline && !isSyncing && pendingCount === 0 && conflictCount === 0) {
    return null;
  }

  let bannerClass = 'ui-banner ui-banner-sync';
  let Icon = RefreshCw;
  let message = '';

  if (!isOnline) {
    bannerClass = 'ui-banner ui-banner-offline';
    Icon = CloudOff;
    message =
      pendingCount > 0
        ? `Hors ligne — ${pendingCount} fiche(s) en attente de synchronisation (données conservées localement)`
        : 'Hors ligne — Saisie locale IndexedDB active. La synchronisation reprendra automatiquement.';
  } else if (conflictCount > 0) {
    bannerClass = 'ui-banner ui-banner-conflict';
    Icon = AlertTriangle;
    message = `${conflictCount} conflit(s) d’affectation à résoudre — vos données locales sont conservées.`;
  } else if (isSyncing) {
    message = 'Synchronisation en cours…';
  } else if (pendingCount > 0) {
    bannerClass = 'ui-banner ui-banner-offline';
    Icon = RefreshCw;
    message = `En ligne — ${pendingCount} élément(s) en attente de synchronisation.`;
  }

  return (
    <div className={`${bannerClass} no-print`} role="status" aria-live="polite">
      <Icon className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden />
      <span className="flex-1 min-w-0">{message}</span>
      {onOpenSync && (pendingCount > 0 || conflictCount > 0 || !isOnline) ? (
        <button type="button" onClick={onOpenSync} className="ui-btn-ghost !min-h-0 !py-1 !px-2 underline">
          Voir la synchro
        </button>
      ) : null}
    </div>
  );
};
