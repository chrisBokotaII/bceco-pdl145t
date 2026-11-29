import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  FileEdit,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  SearchCheck,
} from 'lucide-react';
import {
  ASSIGNMENT_STATUS_LABELS,
  REPORT_STATUS_LABELS,
  SYNC_STATUS_LABELS,
  WORK_STATUS_CONCISE,
} from '../../domain/constants';
import type { AssignmentStatus, FieldReportStatus, SyncState, WorkStatus } from '../../types/domain';

/**
 * Indicateurs sémantiques institutionnels : chip + icône + libellé
 * (jamais la couleur seule — contraste via tokens thème).
 */

type ChipTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

const chipClass = (tone: ChipTone) => {
  switch (tone) {
    case 'success':
      return 'ui-chip ui-chip-success';
    case 'warning':
      return 'ui-chip ui-chip-warning';
    case 'error':
      return 'ui-chip ui-chip-error';
    case 'info':
      return 'ui-chip ui-chip-info';
    default:
      return 'ui-chip ui-chip-neutral';
  }
};

export const WorkStatusText: React.FC<{ status: WorkStatus }> = ({ status }) => {
  const map: Record<WorkStatus, { tone: ChipTone; Icon: typeof CheckCircle2 }> = {
    ACHEVE: { tone: 'success', Icon: CheckCircle2 },
    EN_COURS: { tone: 'info', Icon: PlayCircle },
    A_L_ARRET: { tone: 'error', Icon: AlertOctagon },
    NON_DEMARRE: { tone: 'neutral', Icon: PauseCircle },
  };
  const { tone, Icon } = map[status];
  return (
    <span className={chipClass(tone)}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden />
      {WORK_STATUS_CONCISE[status]}
    </span>
  );
};

export const ReportStatusText: React.FC<{ status: FieldReportStatus }> = ({ status }) => {
  const map: Record<
    FieldReportStatus,
    { tone: ChipTone; Icon: typeof CheckCircle2 }
  > = {
    VALIDE: { tone: 'success', Icon: CheckCircle2 },
    SOUMIS: { tone: 'warning', Icon: Clock },
    EN_COURS_VERIFICATION: { tone: 'info', Icon: SearchCheck },
    RETOURNE: { tone: 'error', Icon: RotateCcw },
    EN_ATTENTE_SYNC: { tone: 'warning', Icon: CloudOff },
    BROUILLON: { tone: 'neutral', Icon: FileEdit },
  };
  const { tone, Icon } = map[status];
  return (
    <span className={chipClass(tone)}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden />
      {REPORT_STATUS_LABELS[status]}
    </span>
  );
};

export const SyncStatusText: React.FC<{ syncStatus: SyncState }> = ({ syncStatus }) => {
  if (syncStatus === 'SYNCHRONISE') {
    return (
      <span className={chipClass('success')}>
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
        {SYNC_STATUS_LABELS[syncStatus]}
      </span>
    );
  }
  if (syncStatus === 'CONFLIT_AFFECTATION' || syncStatus === 'ERREUR_SYNC') {
    return (
      <span className={chipClass('error')}>
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden />
        {SYNC_STATUS_LABELS[syncStatus]}
      </span>
    );
  }
  return (
    <span className={chipClass('warning')}>
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden />
      {SYNC_STATUS_LABELS[syncStatus]}
    </span>
  );
};

export const AssignmentStatusText: React.FC<{ status: AssignmentStatus }> = ({ status }) => {
  const tone: ChipTone =
    status === 'ACTIVE' ? 'success' : status === 'REAFFECTEE' ? 'warning' : 'neutral';
  return <span className={chipClass(tone)}>{ASSIGNMENT_STATUS_LABELS[status]}</span>;
};
