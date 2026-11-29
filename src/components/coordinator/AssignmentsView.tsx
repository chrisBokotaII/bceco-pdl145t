import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckSquare,
  ClipboardList,
  History,
  Info,
  Search,
  Square,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { INFRASTRUCTURE_TYPE_SHORT } from '../../domain/constants';
import { formatDateFr, todayIsoDate } from '../../domain/formatters';
import type { AgentAssignment } from '../../types/domain';
import { PageHeader } from '../common/PageHeader';
import { AssignmentStatusText, WorkStatusText } from '../common/StatusBadge';

interface Props {
  preselectedProjectId?: string | null;
  onConsumePreselectedProject?: () => void;
}

export const AssignmentsView: React.FC<Props> = ({
  preselectedProjectId,
  onConsumePreselectedProject,
}) => {
  const {
    users,
    projects,
    assignments,
    createAssignments,
    reassignAssignment,
    endAssignment,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState<'assign' | 'active' | 'history'>('assign');

  // New Multi-Project Assignment Form
  const agents = useMemo(
    () => users.filter((u) => u.role === 'AGENT_TERRAIN' && u.isActive),
    [users]
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [projectSearch, setProjectSearch] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (preselectedProjectId) {
      setTab('assign');
      setSelectedProjectIds((prev) =>
        prev.includes(preselectedProjectId) ? prev : [preselectedProjectId, ...prev]
      );
      onConsumePreselectedProject?.();
    }
  }, [preselectedProjectId, onConsumePreselectedProject]);

  // Reassign / End Modal state
  const [reassignTarget, setReassignTarget] = useState<AgentAssignment | null>(null);
  const [newAgentId, setNewAgentId] = useState('');
  const [reassignNotes, setReassignNotes] = useState('');
  const [endTarget, setEndTarget] = useState<AgentAssignment | null>(null);
  const [endNotes, setEndNotes] = useState('');
  const [modalBusy, setModalBusy] = useState(false);

  const effectiveAgentId = selectedAgentId || agents[0]?.id || '';

  const provinces = useMemo(
    () => Array.from(new Set(projects.map((p) => p.province))).sort(),
    [projects]
  );

  const activeAssignments = useMemo(
    () =>
      assignments
        .filter((a) => a.status === 'ACTIVE')
        .sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [assignments]
  );

  const historicalAssignments = useMemo(
    () =>
      [...assignments].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [assignments]
  );

  const workloadStats = useMemo(() => {
    const unassignedCount = projects.filter((p) => p.assignedAgentIds.length === 0).length;
    const activeCount = activeAssignments.length;

    const loadByAgent = new Map<string, number>();
    for (const ag of agents) {
      loadByAgent.set(ag.id, 0);
    }
    for (const a of activeAssignments) {
      loadByAgent.set(a.agentId, (loadByAgent.get(a.agentId) ?? 0) + 1);
    }

    let maxAgentName = '—';
    let maxLoad = 0;
    let zeroLoadCount = 0;
    for (const ag of agents) {
      const load = loadByAgent.get(ag.id) ?? 0;
      if (load === 0) zeroLoadCount += 1;
      if (load > maxLoad) {
        maxLoad = load;
        maxAgentName = ag.fullName;
      }
    }

    return { unassignedCount, activeCount, maxAgentName, maxLoad, zeroLoadCount };
  }, [projects, activeAssignments, agents]);

  const selectableProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (provinceFilter && p.province !== provinceFilter) return false;
      if (onlyUnassigned && p.assignedAgentIds.length > 0) return false;
      if (!q) return true;
      return (
        p.matrixNumber.toLowerCase().includes(q) ||
        p.projectName.toLowerCase().includes(q) ||
        p.territory.toLowerCase().includes(q) ||
        p.contractor.toLowerCase().includes(q)
      );
    });
  }, [projects, projectSearch, provinceFilter, onlyUnassigned]);

  const userNameMap = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach((u) => map.set(u.id, u.fullName));
    return map;
  }, [users]);

  const toggleProjectSelection = (projectId: string) => {
    setSelectedProjectIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId]
    );
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveAgentId) {
      pushToast('warning', 'Sélectionnez un agent actif', 'Aucun agent de terrain sélectionné.');
      return;
    }
    if (selectedProjectIds.length === 0) {
      pushToast('warning', 'Aucun ouvrage sélectionné', 'Cochez au moins un ouvrage du registre officiel.');
      return;
    }
    setSubmitting(true);
    try {
      await createAssignments({
        agentId: effectiveAgentId,
        projectIds: selectedProjectIds,
        startDate,
        notes: notes.trim() || 'Affectation mission terrain PDL-145T.',
      });
      setSelectedProjectIds([]);
      setNotes('');
      setTab('active');
    } catch (err) {
      pushToast(
        'error',
        'Échec de l’affectation',
        err instanceof Error ? err.message : 'Erreur inconnue.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReassign = async () => {
    if (!reassignTarget || !newAgentId) return;
    setModalBusy(true);
    try {
      await reassignAssignment(
        reassignTarget.id,
        newAgentId,
        reassignNotes.trim() || 'Réaffectation ordonnée par le Coordonnateur.'
      );
      setReassignTarget(null);
      setNewAgentId('');
      setReassignNotes('');
    } catch (err) {
      pushToast('error', 'Réaffectation impossible', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setModalBusy(false);
    }
  };

  const handleConfirmEnd = async () => {
    if (!endTarget) return;
    setModalBusy(true);
    try {
      await endAssignment(
        endTarget.id,
        endNotes.trim() || 'Clôture d’affectation décidée par la Coordination.'
      );
      setEndTarget(null);
      setEndNotes('');
    } catch (err) {
      pushToast('error', 'Clôture impossible', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setModalBusy(false);
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Coordonnateur"
        title="Gestion des affectations"
        subtitle="Affectation nominative des chantiers du registre officiel aux agents de terrain. Un agent n’accède strictement qu’à ses affectations actives."
        actions={
          <div
            className="flex items-center gap-1 p-1 bg-app-muted rounded-md text-xs overflow-x-auto max-w-full"
            role="tablist"
            aria-label="Vues d’affectation"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'assign'}
              onClick={() => setTab('assign')}
              className={`px-3 py-1.5 rounded font-semibold whitespace-nowrap transition-colors min-h-[36px] ${
                tab === 'assign'
                  ? 'bg-app-brand text-white'
                  : 'text-app-secondary hover:bg-app-card'
              }`}
            >
              Affecter des ouvrages
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'active'}
              onClick={() => setTab('active')}
              className={`px-3 py-1.5 rounded font-semibold whitespace-nowrap transition-colors min-h-[36px] ${
                tab === 'active'
                  ? 'bg-app-brand text-white'
                  : 'text-app-secondary hover:bg-app-card'
              }`}
            >
              Actives ({activeAssignments.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              onClick={() => setTab('history')}
              className={`px-3 py-1.5 rounded font-semibold whitespace-nowrap transition-colors min-h-[36px] ${
                tab === 'history'
                  ? 'bg-app-brand text-white'
                  : 'text-app-secondary hover:bg-app-card'
              }`}
            >
              Historique ({historicalAssignments.length})
            </button>
          </div>
        }
      />

      {/* Workload KPI strip */}
      <section
        aria-label="Indicateurs de charge"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <div className="ui-kpi">
          <p className="ui-kpi-label">Ouvrages non affectés</p>
          <p className="ui-kpi-value text-app-warning">{workloadStats.unassignedCount}</p>
          <p className="ui-kpi-meta">Sans agent actif</p>
        </div>
        <div className="ui-kpi">
          <p className="ui-kpi-label">Affectations actives</p>
          <p className="ui-kpi-value text-app-brand">{workloadStats.activeCount}</p>
          <p className="ui-kpi-meta">Missions en cours</p>
        </div>
        <div className="ui-kpi">
          <p className="ui-kpi-label">Charge maximale</p>
          <p className="ui-kpi-value">{workloadStats.maxLoad}</p>
          <p className="ui-kpi-meta truncate" title={workloadStats.maxAgentName}>
            {workloadStats.maxAgentName}
          </p>
        </div>
        <div className="ui-kpi">
          <p className="ui-kpi-label">Agents sans charge</p>
          <p className="ui-kpi-value">{workloadStats.zeroLoadCount}</p>
          <p className="ui-kpi-meta">0 affectation active</p>
        </div>
      </section>

      {/* Preservation Guarantee Notice */}
      <div className="ui-info-banner">
        <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
        <span>
          Intégrité de l’historique : la réaffectation ou la clôture d’une mission révoque l’accès futur de l’ancien agent au chantier concerné, tout en préservant intégralement ses fiches terrain antérieures dans les archives.
        </span>
      </div>

      {/* TAB 1: Multi-Project Assignment Workspace */}
      {tab === 'assign' && (
        <form onSubmit={handleAssignSubmit} className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          {/* Left Panel: Agent & Assignment Metadata */}
          <div className="ui-card ui-card-pad space-y-4 h-fit">
            <div className="flex items-center gap-2 text-sm font-bold text-app-primary">
              <UserCheck className="w-4 h-4 text-app-accent" aria-hidden />
              <span>Paramètres de l’affectation</span>
            </div>

            <div>
              <label htmlFor="assign-agent" className="ui-label">
                Agent de terrain destinataire *
              </label>
              <select
                id="assign-agent"
                value={effectiveAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                required
                className="ui-select text-xs"
              >
                {agents.length === 0 && <option value="">Aucun agent actif disponible</option>}
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} — {a.provinceScope}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="assign-start" className="ui-label">
                Date de prise d’effet *
              </label>
              <input
                id="assign-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="ui-input text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="assign-notes" className="ui-label">
                Instructions / Notes de mission
              </label>
              <textarea
                id="assign-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex. : Suivi hebdomadaire prioritaire et vérification réception technique."
                className="ui-input text-xs"
              />
            </div>

            <div className="pt-2 border-t border-app-border flex items-center justify-between text-xs">
              <span className="text-app-secondary">Ouvrages sélectionnés</span>
              <span className="font-mono font-bold text-app-brand text-sm">
                {selectedProjectIds.length}
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting || selectedProjectIds.length === 0 || !effectiveAgentId}
              className="ui-btn-primary w-full"
            >
              {submitting
                ? 'Enregistrement…'
                : `Confirmer l’affectation (${selectedProjectIds.length} ouvrage${selectedProjectIds.length > 1 ? 's' : ''})`}
            </button>
          </div>

          {/* Right Panel: Searchable Multi-Select Official Project Register */}
          <div className="xl:col-span-2 ui-card overflow-hidden">
            <div className="p-4 border-b border-app-border flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-app-muted-fg absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Rechercher un ouvrage à affecter (N°, nom, territoire, PME)…"
                  className="ui-input pl-9 text-xs"
                />
              </div>

              <select
                aria-label="Filtrer par province"
                value={provinceFilter}
                onChange={(e) => setProvinceFilter(e.target.value)}
                className="ui-select text-xs w-auto min-w-[10rem]"
              >
                <option value="">Toutes provinces</option>
                {provinces.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-app-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyUnassigned}
                  onChange={(e) => setOnlyUnassigned(e.target.checked)}
                  className="rounded border-app-border"
                />
                <span>Non affectés uniquement</span>
              </label>
            </div>

            <div className="max-h-[480px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {selectableProjects.map((p) => {
                const checked = selectedProjectIds.includes(p.id);
                const alreadyAssignedToSelected = p.assignedAgentIds.includes(effectiveAgentId);
                return (
                  <label
                    key={p.id}
                    className={`flex items-start gap-3 px-4 py-3 text-xs cursor-pointer transition-colors ${
                      checked ? 'bg-[var(--status-info-bg)]' : 'hover:bg-app-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={alreadyAssignedToSelected}
                      onChange={() => toggleProjectSelection(p.id)}
                      className="mt-1 rounded border-app-border"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-app-primary">
                          <span className="font-mono text-app-accent mr-1.5">{p.matrixNumber}</span>
                          {p.projectName}
                        </div>
                        <WorkStatusText status={p.currentStatus} />
                      </div>
                      <div className="text-[11px] text-app-muted-fg mt-0.5 flex flex-wrap items-center gap-x-2">
                        <span>{INFRASTRUCTURE_TYPE_SHORT[p.infrastructureType]}</span>
                        <span>·</span>
                        <span>{p.province} / {p.territory}</span>
                        <span>·</span>
                        <span>{p.contractor}</span>
                      </div>
                      <div className="text-[11px] mt-1">
                        {p.assignedAgentIds.length === 0 ? (
                          <span className="text-app-warning font-medium">Actuellement non affecté</span>
                        ) : (
                          <span className="text-app-secondary">
                            Affecté à :{' '}
                            <strong className="text-app-primary">
                              {p.assignedAgentIds.map((id) => userNameMap.get(id) ?? id).join(', ')}
                            </strong>
                            {alreadyAssignedToSelected && (
                              <span className="text-app-success font-semibold ml-1.5">
                                (déjà affecté à cet agent)
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-app-accent shrink-0 mt-0.5" aria-hidden />
                    ) : (
                      <Square className="w-4 h-4 text-app-muted-fg shrink-0 mt-0.5" aria-hidden />
                    )}
                  </label>
                );
              })}

              {selectableProjects.length === 0 && (
                <div className="p-8 text-center text-xs text-app-muted-fg">
                  Aucun ouvrage ne correspond à votre filtre.
                </div>
              )}
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: Active Assignments */}
      {tab === 'active' && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-app-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-app-brand" aria-hidden />
              <h3 className="text-sm font-bold text-app-primary">
                Affectations actives ({activeAssignments.length})
              </h3>
            </div>
          </div>

          <div className="ui-table-wrap">
            <table className="ui-table text-xs">
              <thead>
                <tr className="bg-app-muted border-b border-app-border text-app-secondary uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-4 font-semibold">N° &amp; Ouvrage</th>
                  <th className="py-2.5 px-3 font-semibold">Agent affecté</th>
                  <th className="py-2.5 px-3 font-semibold">Début mission</th>
                  <th className="py-2.5 px-3 font-semibold">Notes</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {activeAssignments.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-app-accent mr-1.5">
                        {a.projectMatrixNumber}
                      </span>
                      <span className="font-semibold text-app-primary">{a.projectName}</span>
                    </td>
                    <td className="py-3 px-3 font-medium text-app-primary whitespace-nowrap">
                      {a.agentName}
                    </td>
                    <td className="py-3 px-3 font-mono text-app-secondary whitespace-nowrap">
                      {formatDateFr(a.startDate)}
                    </td>
                    <td className="py-3 px-3 text-app-secondary max-w-[260px]">{a.notes || '—'}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReassignTarget(a);
                          const other = agents.find((ag) => ag.id !== a.agentId);
                          setNewAgentId(other?.id ?? '');
                          setReassignNotes('');
                        }}
                        className="ui-btn-secondary !min-h-0 !py-1 inline-flex items-center gap-1"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden />
                        Réaffecter
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEndTarget(a);
                          setEndNotes('');
                        }}
                        className="ui-btn-danger !min-h-0 !py-1 inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" aria-hidden />
                        Clôturer
                      </button>
                    </td>
                  </tr>
                ))}
                {activeAssignments.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-app-muted-fg">
                      Aucune affectation active enregistrée.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Historical Assignments */}
      {tab === 'history' && (
        <div className="ui-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-app-border flex items-center gap-2">
            <History className="w-4 h-4 text-app-brand" aria-hidden />
            <h3 className="text-sm font-bold text-app-primary">
              Journal complet des affectations (actives, réaffectées et clôturées)
            </h3>
          </div>

          <div className="ui-table-wrap">
            <table className="ui-table text-xs">
              <thead>
                <tr className="bg-app-muted border-b border-app-border text-app-secondary uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-4 font-semibold">N° &amp; Ouvrage</th>
                  <th className="py-2.5 px-3 font-semibold">Agent</th>
                  <th className="py-2.5 px-3 font-semibold">Statut</th>
                  <th className="py-2.5 px-3 font-semibold">Période</th>
                  <th className="py-2.5 px-3 font-semibold">Décidé par</th>
                  <th className="py-2.5 px-4 font-semibold">Notes</th>
                </tr>
              </thead>
              <tbody>
                {historicalAssignments.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4">
                      <span className="font-mono font-bold text-app-accent mr-1.5">
                        {a.projectMatrixNumber}
                      </span>
                      <span className="font-semibold text-app-primary">{a.projectName}</span>
                    </td>
                    <td className="py-2.5 px-3 text-app-primary whitespace-nowrap">{a.agentName}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <AssignmentStatusText status={a.status} />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-app-secondary whitespace-nowrap">
                      {formatDateFr(a.startDate)} → {a.endDate ? formatDateFr(a.endDate) : 'En cours'}
                    </td>
                    <td className="py-2.5 px-3 text-app-secondary whitespace-nowrap">{a.assignedByName}</td>
                    <td className="py-2.5 px-4 text-app-secondary max-w-[280px]">{a.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reassign Modal */}
      {reassignTarget && (
        <div
          className="ui-dialog-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Réaffecter l’ouvrage ${reassignTarget.projectMatrixNumber}`}
        >
          <div className="ui-dialog-panel max-w-md">
            <div className="ui-dialog-header">
              <h3 className="text-sm font-bold">Réaffecter l’ouvrage {reassignTarget.projectMatrixNumber}</h3>
              <button
                type="button"
                onClick={() => setReassignTarget(null)}
                aria-label="Fermer"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-2 rounded hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs bg-app-card text-app-primary">
              <p className="text-app-secondary">
                Ouvrage : <strong className="text-app-primary">{reassignTarget.projectName}</strong>
                <br />
                Agent actuel : <strong className="text-app-primary">{reassignTarget.agentName}</strong>
              </p>
              <div>
                <label htmlFor="reassign-agent" className="ui-label">
                  Nouvel agent destinataire *
                </label>
                <select
                  id="reassign-agent"
                  value={newAgentId}
                  onChange={(e) => setNewAgentId(e.target.value)}
                  className="ui-select text-xs"
                >
                  <option value="">Sélectionnez un agent…</option>
                  {agents
                    .filter((ag) => ag.id !== reassignTarget.agentId)
                    .map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.fullName} — {ag.provinceScope}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="reassign-notes" className="ui-label">
                  Motif de la réaffectation
                </label>
                <textarea
                  id="reassign-notes"
                  rows={3}
                  value={reassignNotes}
                  onChange={(e) => setReassignNotes(e.target.value)}
                  placeholder="Ex. : Rotation territoriale ou indisponibilité temporaire."
                  className="ui-input text-xs"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-app-muted border-t border-app-border flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReassignTarget(null)}
                className="ui-btn-secondary"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!newAgentId || modalBusy}
                onClick={handleConfirmReassign}
                className="ui-btn-primary"
              >
                {modalBusy ? 'Traitement…' : 'Confirmer la réaffectation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* End Assignment Modal */}
      {endTarget && (
        <div
          className="ui-dialog-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Clôturer l’affectation"
        >
          <div className="ui-dialog-panel max-w-md">
            <div className="ui-dialog-header !bg-[var(--status-error)]">
              <h3 className="text-sm font-bold">Clôturer l’affectation</h3>
              <button
                type="button"
                onClick={() => setEndTarget(null)}
                aria-label="Fermer"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-2 rounded hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs bg-app-card text-app-primary">
              <p className="text-app-secondary">
                Retirer <strong className="text-app-primary">{endTarget.agentName}</strong> de l’ouvrage{' '}
                <strong className="text-app-primary">
                  {endTarget.projectMatrixNumber} — {endTarget.projectName}
                </strong>{' '}
                ? Les fiches déjà soumises resteront conservées dans les archives.
              </p>
              <div>
                <label htmlFor="end-notes" className="ui-label">
                  Motif de clôture
                </label>
                <textarea
                  id="end-notes"
                  rows={3}
                  value={endNotes}
                  onChange={(e) => setEndNotes(e.target.value)}
                  placeholder="Ex. : Fin de mission sur le chantier."
                  className="ui-input text-xs"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-app-muted border-t border-app-border flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEndTarget(null)}
                className="ui-btn-secondary"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={modalBusy}
                onClick={handleConfirmEnd}
                className="ui-btn-danger"
              >
                {modalBusy ? 'Clôture…' : 'Clôturer l’affectation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
