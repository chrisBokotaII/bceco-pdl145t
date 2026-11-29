import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  ChevronRight,
  FilePlus2,
  Lock,
  MapPin,
  RotateCcw,
  Search,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '../../context/AppContext';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { fadeUp, staggerContainer, staggerFast } from '../../motion/presets';
import {
  CONTRACT_STATUS_LABELS,
  INFRASTRUCTURE_TYPE_LABELS,
  INFRASTRUCTURE_TYPE_SHORT,
  WORK_STATUS_LABELS,
} from '../../domain/constants';
import {
  formatDateFr,
  formatDateTimeFr,
  formatExecutionStagesLabel,
  formatPercentFr,
  formatReceptionCell,
  formatSignedGapFr,
} from '../../domain/formatters';
import type { FieldReport, Project } from '../../types/domain';
import { PageHeader } from '../common/PageHeader';
import { ReportStatusText, WorkStatusText } from '../common/StatusBadge';
import type { AgentTab } from '../layout/AgentLayout';

interface Props {
  onStartNewReport: (project: Project) => void;
  onEditReport: (report: FieldReport) => void;
  onNavigateTab?: (tab: AgentTab) => void;
}

export const AgentProjectsView: React.FC<Props> = ({
  onStartNewReport,
  onEditReport,
  onNavigateTab,
}) => {
  const { projects, reports, localDrafts, syncQueue, lastCachedAt, activeDraftId, dataLoading } = useApp();
  const reduced = usePrefersReducedMotion();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const recoverableDraft = useMemo(
    () => (activeDraftId ? localDrafts.find((d) => d.id === activeDraftId) ?? null : null),
    [activeDraftId, localDrafts]
  );

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'ALL' && p.currentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        p.matrixNumber.toLowerCase().includes(q) ||
        p.projectName.toLowerCase().includes(q) ||
        p.contractor.toLowerCase().includes(q) ||
        p.province.toLowerCase().includes(q) ||
        p.territory.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const returnedReports = useMemo(
    () => reports.filter((r) => r.status === 'RETOURNE'),
    [reports]
  );

  const validatedCount = useMemo(
    () => reports.filter((r) => r.status === 'VALIDE').length,
    [reports]
  );

  const avgTep = useMemo(
    () =>
      projects.length > 0
        ? Math.round((projects.reduce((s, p) => s + p.currentTep, 0) / projects.length) * 10) / 10
        : 0,
    [projects]
  );

  const distinctProvinces = useMemo(
    () => Array.from(new Set(projects.map((p) => p.province))),
    [projects]
  );

  if (selectedProject) {
    const projectReports = reports
      .filter((r) => r.projectId === selectedProject.id)
      .sort((a, b) => b.collectionDate.localeCompare(a.collectionDate));
    const projectDrafts = localDrafts.filter((d) => d.projectId === selectedProject.id);
    const returnedForProject = projectReports.find((r) => r.status === 'RETOURNE');

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedProjectId(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-app-secondary hover:text-app-primary min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Retour à mes chantiers affectés
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {returnedForProject && (
              <button
                type="button"
                onClick={() => onEditReport(returnedForProject)}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-amber-600 text-white text-sm font-semibold rounded-md hover:bg-amber-700 min-h-[44px]"
              >
                <RotateCcw className="w-4 h-4" />
                Corriger la fiche retournée
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartNewReport(selectedProject)}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-app-brand text-white text-sm font-semibold rounded-md hover:bg-(--brand-navy-hover) min-h-[44px]"
            >
              <FilePlus2 className="w-4 h-4" />
              Remplir une fiche terrain
            </button>
          </div>
        </div>

        {/* Project Header Card */}
        <section className="bg-app-card border border-app-border rounded-lg p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-app-muted-fg">
                <span className="font-mono font-semibold text-app-brand dark:text-app-accent">{selectedProject.matrixNumber}</span>
                <span aria-hidden="true">·</span>
                <span>{INFRASTRUCTURE_TYPE_LABELS[selectedProject.infrastructureType]}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedProject.province} / {selectedProject.territory}</span>
              </div>
              <h2 className="text-xl font-bold text-app-primary mt-1">{selectedProject.projectName}</h2>
            </div>
            <WorkStatusText status={selectedProject.currentStatus} />
          </div>

          {/* Contractual Reference Info (Locked) */}
          <div className="border-t border-app-border pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-app-secondary mb-3">
              <Lock className="w-3.5 h-3.5 text-app-muted-fg" />
              <span>Données contractuelles de référence (lecture seule — Registre Officiel)</span>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-app-muted-fg">Entreprise attributaire</dt>
                <dd className="font-medium text-app-primary mt-0.5">{selectedProject.contractor}</dd>
              </div>
              <div>
                <dt className="text-xs text-app-muted-fg">Statut contractuel</dt>
                <dd className="font-medium text-app-primary mt-0.5">{CONTRACT_STATUS_LABELS[selectedProject.contractStatus]}</dd>
              </div>
              <div>
                <dt className="text-xs text-app-muted-fg">Secteur / Chefferie · Localité</dt>
                <dd className="font-medium text-app-primary mt-0.5">
                  {selectedProject.sectorChiefdom} · {selectedProject.locality}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-app-muted-fg">Date de démarrage effectif</dt>
                <dd className="font-mono text-app-primary mt-0.5">{formatDateFr(selectedProject.startDate)}</dd>
              </div>
              <div>
                <dt className="text-xs text-app-muted-fg">Échéance réception définitive</dt>
                <dd className="font-mono text-app-primary mt-0.5">
                  {formatDateFr(selectedProject.definitiveReceptionDeadline)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-app-muted-fg">Coordonnées de référence</dt>
                <dd className="font-mono text-app-primary mt-0.5">
                  {selectedProject.referenceCoords.lat.toFixed(4)}, {selectedProject.referenceCoords.lng.toFixed(4)}
                </dd>
              </div>
            </dl>
          </div>

          {/* Current Execution Snapshot */}
          <div className="border-t border-app-border pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-app-muted border border-app-border rounded-md p-3.5">
              <p className="text-xs text-app-muted-fg">Avancement physique (TEP)</p>
              <p className="text-2xl font-bold font-mono text-app-primary mt-1">
                {formatPercentFr(selectedProject.currentTep)}
              </p>
              <p className="text-xs text-app-muted-fg mt-1">
                Réf. figée : <span className="font-mono">{formatPercentFr(selectedProject.baselineTep)}</span>
              </p>
            </div>
            <div className="bg-app-muted border border-app-border rounded-md p-3.5">
              <p className="text-xs text-app-muted-fg">Avancement financier (TEF)</p>
              <p className="text-2xl font-bold font-mono text-app-primary mt-1">
                {formatPercentFr(selectedProject.currentTef)}
              </p>
              <p className="text-xs text-app-muted-fg mt-1">
                Réf. figée : <span className="font-mono">{formatPercentFr(selectedProject.baselineTef)}</span>
              </p>
            </div>
            <div className="bg-app-muted border border-app-border rounded-md p-3.5">
              <p className="text-xs text-app-muted-fg">Écart observé (TEP − TEF)</p>
              <p
                className={`text-2xl font-bold font-mono mt-1 ${
                  Math.abs(selectedProject.currentGap) > 10 ? 'text-red-700' : 'text-app-primary'
                }`}
              >
                {formatSignedGapFr(selectedProject.currentGap)}
              </p>
              <p className="text-xs text-app-muted-fg mt-1">
                {Math.abs(selectedProject.currentGap) > 10 ? 'Seuil > 10 pts — Justification requise' : 'Écart dans la tolérance'}
              </p>
            </div>
          </div>

          <div className="border-t border-app-border pt-4 space-y-2 text-sm">
            <p className="text-xs text-app-muted-fg">Dernières réalisations enregistrées</p>
            <p className="text-app-primary">{selectedProject.latestPeriodRealization}</p>
            <p className="text-xs text-app-muted-fg pt-1">Étapes d’exécution validées</p>
            <p className="text-app-primary text-xs">{formatExecutionStagesLabel(selectedProject.latestExecutionStages)}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
              <div>
                <span className="text-app-muted-fg block">Réception Technique (RT)</span>
                <span className="font-medium text-app-primary">{formatReceptionCell(selectedProject.receptions.rt)}</span>
              </div>
              <div>
                <span className="text-app-muted-fg block">Réception Provisoire (RP)</span>
                <span className="font-medium text-app-primary">{formatReceptionCell(selectedProject.receptions.rp)}</span>
              </div>
              <div>
                <span className="text-app-muted-fg block">Réception Définitive (RD)</span>
                <span className="font-medium text-app-primary">{formatReceptionCell(selectedProject.receptions.rd)}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Local Drafts on this project */}
        {projectDrafts.length > 0 && (
          <section className="bg-app-card border border-amber-300 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-app-primary">
              Brouillons locaux sur cet ouvrage ({projectDrafts.length})
            </h3>
            <div className="divide-y divide-app-border">
              {projectDrafts.map((draft) => (
                <div key={draft.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs space-y-0.5">
                    <p className="font-mono font-semibold text-app-primary">{draft.id}</p>
                    <p className="text-app-secondary">
                      Modifié le {formatDateTimeFr(draft.updatedAt)} · TEP {formatPercentFr(draft.progress.currentTep, 0)} / TEF {formatPercentFr(draft.progress.currentTef, 0)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEditReport(draft)}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 min-h-[40px]"
                  >
                    Reprendre le brouillon
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Historical Reports on this project */}
        <section className="bg-app-card border border-app-border rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-app-primary">
            Historique de mes fiches sur cet ouvrage ({projectReports.length})
          </h3>
          {projectReports.length === 0 ? (
            <p className="text-sm text-app-muted-fg">
              Aucune fiche soumise pour cet ouvrage à ce jour.
            </p>
          ) : (
            <div className="divide-y divide-app-border">
              {projectReports.map((r) => (
                <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-app-primary">{r.id}</span>
                      <span className="text-app-muted-fg">·</span>
                      <span className="text-app-secondary">{formatDateFr(r.collectionDate)}</span>
                      <span className="text-app-muted-fg">·</span>
                      <span className="font-mono text-app-secondary">v{r.version}</span>
                      <span className="text-app-muted-fg">·</span>
                      <ReportStatusText status={r.status} />
                    </div>
                    <p className="text-xs text-app-secondary">
                      TEP <span className="font-mono font-medium">{formatPercentFr(r.currentTep, 0)}</span> · TEF{' '}
                      <span className="font-mono font-medium">{formatPercentFr(r.currentTef, 0)}</span> ·{' '}
                      {WORK_STATUS_LABELS[r.progress.workStatus]}
                    </p>
                    {r.status === 'RETOURNE' && r.reviews.length > 0 && (
                      <p className="text-xs text-red-700 font-medium">
                        Motif de retour : {r.reviews[r.reviews.length - 1].comment}
                      </p>
                    )}
                  </div>
                  {r.status === 'RETOURNE' && (
                    <button
                      type="button"
                      onClick={() => onEditReport(r)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 rounded-md hover:bg-amber-700 min-h-[40px]"
                    >
                      Corriger & resoumettre
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Agent de terrain"
        title="Accueil — Mes chantiers"
        subtitle={`${projects.length} ouvrage(s) affecté(s)${
          lastCachedAt ? ` · Cache local : ${formatDateTimeFr(lastCachedAt)}` : ''
        }`}
        actions={
          <button
            type="button"
            onClick={() => {
              if (projects.length === 1) onStartNewReport(projects[0]);
              else onNavigateTab?.('form');
            }}
            className="ui-btn-primary ui-btn-lg"
          >
            <FilePlus2 className="w-4 h-4" aria-hidden />
            Nouvelle fiche terrain
          </button>
        }
      />

      {/* Agent Operational KPI Strip */}
      <motion.section
        aria-label="Synthèse d'activité de l'agent"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        variants={staggerFast}
        initial={reduced ? false : 'hidden'}
        animate="show"
      >
        <motion.div variants={fadeUp} className="ui-kpi">
          <p className="ui-kpi-label">Chantiers affectés</p>
          <p className="ui-kpi-value text-app-brand">{projects.length}</p>
          <p className="ui-kpi-meta truncate">
            TEP moyen : <span className="font-mono">{formatPercentFr(avgTep, 0)}</span> · {distinctProvinces.length}{' '}
            prov.
          </p>
        </motion.div>

        <motion.button
          type="button"
          variants={fadeUp}
          whileHover={reduced ? undefined : { y: -2 }}
          whileTap={reduced ? undefined : { scale: 0.98 }}
          onClick={() => onNavigateTab?.('history')}
          className="ui-kpi ui-kpi-clickable"
        >
          <p className="ui-kpi-label">Mes fiches soumises</p>
          <p className="ui-kpi-value">{reports.length}</p>
          <p className="ui-kpi-meta text-app-success">{validatedCount} validée(s)</p>
        </motion.button>

        <motion.button
          type="button"
          variants={fadeUp}
          whileHover={reduced ? undefined : { y: -2 }}
          whileTap={reduced ? undefined : { scale: 0.98 }}
          onClick={() => onNavigateTab?.('history')}
          className="ui-kpi ui-kpi-clickable"
        >
          <p className="ui-kpi-label">Fiches à corriger</p>
          <p className={`ui-kpi-value ${returnedReports.length > 0 ? 'text-app-error' : ''}`}>
            {returnedReports.length}
          </p>
          <p className="ui-kpi-meta">
            {returnedReports.length > 0 ? 'Correction prioritaire' : 'Aucune fiche retournée'}
          </p>
        </motion.button>

        <motion.button
          type="button"
          variants={fadeUp}
          whileHover={reduced ? undefined : { y: -2 }}
          whileTap={reduced ? undefined : { scale: 0.98 }}
          onClick={() => onNavigateTab?.('sync')}
          className="ui-kpi ui-kpi-clickable"
        >
          <p className="ui-kpi-label">Brouillons &amp; synchro</p>
          <p className={`ui-kpi-value ${syncQueue.length > 0 ? 'text-app-warning' : ''}`}>
            {localDrafts.length + syncQueue.length}
          </p>
          <p className="ui-kpi-meta">
            {localDrafts.length} brouillon(s) · {syncQueue.length} en file
          </p>
        </motion.button>
      </motion.section>

      {recoverableDraft && (
        <section className="ui-card ui-card-pad border-[var(--status-info-border)] bg-[var(--status-info-bg)] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs text-app-primary min-w-0">
            <p className="font-semibold text-sm">Brouillon local préservé ({recoverableDraft.id})</p>
            <p className="text-app-secondary">
              {recoverableDraft.matrixNumber} — {recoverableDraft.identification.projectName} · Dernière sauvegarde :{' '}
              <span className="font-mono">{formatDateTimeFr(recoverableDraft.updatedAt)}</span> ·{' '}
              {recoverableDraft.receptions.photos.length} photo(s)
            </p>
          </div>
          <button type="button" onClick={() => onEditReport(recoverableDraft)} className="ui-btn-primary whitespace-nowrap">
            Reprendre la saisie
          </button>
        </section>
      )}

      {returnedReports.length > 0 && (
        <section
          className="ui-card ui-card-pad border-[var(--status-error-border)] bg-[var(--status-error-bg)] space-y-2.5"
          role="region"
          aria-label="Fiches à corriger"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-app-error">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden />
            <span>
              {returnedReports.length} fiche(s) retournée(s) par le Coordonnateur pour correction
            </span>
          </div>
          <div className="divide-y divide-[var(--status-error-border)]">
            {returnedReports.map((r) => (
              <div key={r.id} className="pt-2.5 first:pt-0 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-app-error">
                  <span className="font-mono font-semibold">{r.matrixNumber}</span> — {r.identification.projectName}
                  {r.reviews.length > 0 && (
                    <p className="mt-0.5 opacity-90">« {r.reviews[r.reviews.length - 1].comment} »</p>
                  )}
                </div>
                <button type="button" onClick={() => onEditReport(r)} className="ui-btn-danger whitespace-nowrap">
                  Corriger maintenant
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <search className="ui-card ui-card-pad flex flex-col md:flex-row gap-3" aria-label="Recherche chantiers">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-app-muted-fg absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
          <input
            type="search"
            name="q"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par N° Matrice, ouvrage, territoire, entreprise…"
            aria-label="Rechercher un chantier"
            className="ui-input pl-9"
          />
        </div>

        <div
          className="flex items-center gap-1 p-1 bg-app-muted rounded-md overflow-x-auto"
          role="group"
          aria-label="Filtrer par statut"
        >
          {(
            [
              ['ALL', 'Tous'],
              ['EN_COURS', 'En cours'],
              ['ACHEVE', 'Achevés'],
              ['A_L_ARRET', "À l'arrêt"],
              ['NON_DEMARRE', 'Non démarrés'],
            ] as [string, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              aria-pressed={statusFilter === val}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors min-h-[36px] ${
                statusFilter === val
                  ? 'bg-app-card text-app-brand shadow-sm font-semibold border border-app-border'
                  : 'text-app-secondary hover:text-app-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </search>

      {dataLoading && projects.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true" aria-label="Chargement des chantiers">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="ui-card h-44 animate-pulse" />
          ))}
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="ui-empty space-y-2">
          <p className="text-base font-semibold text-app-primary">Aucun chantier affecté trouvé</p>
          <p className="text-sm text-app-secondary max-w-md mx-auto">
            {projects.length === 0
              ? 'Aucun ouvrage ne vous est actuellement affecté par le Coordonnateur. Seuls vos chantiers affectés sont accessibles.'
              : 'Aucun ouvrage ne correspond à vos critères de recherche actuels.'}
          </p>
        </div>
      ) : (
        <motion.div
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
          variants={staggerContainer}
          initial={reduced ? false : 'hidden'}
          animate="show"
        >
          {filteredProjects.map((project) => {
            const hasGapAlert = Math.abs(project.currentGap) > 10;
            const hasDraft = localDrafts.some((d) => d.projectId === project.id);
            const hasReturned = reports.some((r) => r.projectId === project.id && r.status === 'RETOURNE');

            return (
              <motion.article
                key={project.id}
                variants={fadeUp}
                whileHover={reduced ? undefined : { y: -2 }}
                className="ui-card ui-card-pad flex flex-col justify-between gap-4 hover:border-app-border-strong transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs text-app-muted-fg flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-app-brand">{project.matrixNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{INFRASTRUCTURE_TYPE_SHORT[project.infrastructureType]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{project.province}</span>
                    </div>
                    <WorkStatusText status={project.currentStatus} />
                  </div>

                  <div>
                    <h2 className="text-base font-semibold text-app-primary leading-snug">{project.projectName}</h2>
                    <p className="text-xs text-app-secondary mt-1 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-app-muted-fg shrink-0" aria-hidden />
                      <span>
                        {project.territory} · {project.sectorChiefdom}
                      </span>
                    </p>
                    <p className="text-xs text-app-muted-fg mt-0.5 truncate">{project.contractor}</p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-app-border text-xs">
                    <div>
                      <span className="text-app-muted-fg block">TEP</span>
                      <span className="font-mono font-semibold text-app-primary">
                        {formatPercentFr(project.currentTep, 0)}
                      </span>
                    </div>
                    <div>
                      <span className="text-app-muted-fg block">TEF</span>
                      <span className="font-mono font-semibold text-app-primary">
                        {formatPercentFr(project.currentTef, 0)}
                      </span>
                    </div>
                    <div>
                      <span className="text-app-muted-fg block">Écart</span>
                      <span
                        className={`font-mono font-semibold ${
                          hasGapAlert ? 'text-app-error' : 'text-app-primary'
                        }`}
                      >
                        {formatSignedGapFr(project.currentGap)}
                      </span>
                    </div>
                  </div>

                  {(hasDraft || hasReturned || project.hasCriticalConstraint) && (
                    <div className="text-xs space-y-0.5 pt-1">
                      {hasReturned && (
                        <p className="text-app-error font-medium">Action requise : fiche retournée</p>
                      )}
                      {hasDraft && <p className="text-app-warning font-medium">Brouillon local sur cet appareil</p>}
                      {project.hasCriticalConstraint && (
                        <p className="text-app-error">Contrainte critique active</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-app-border">
                  <button
                    type="button"
                    onClick={() => setSelectedProjectId(project.id)}
                    className="ui-btn-ghost !px-2 -ml-2"
                  >
                    <span>Détails</span>
                    <ChevronRight className="w-4 h-4" aria-hidden />
                  </button>
                  <button type="button" onClick={() => onStartNewReport(project)} className="ui-btn-primary">
                    <Calendar className="w-3.5 h-3.5" aria-hidden />
                    <span>Nouvelle fiche</span>
                  </button>
                </div>
              </motion.article>
            );
          })}
        </motion.div>
      )}
    </div>
  );
};
