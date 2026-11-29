import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FilterX,
  Lock,
  Map,
  MapPin,
  Printer,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  CONTRACT_STATUS_LABELS,
  DEMO_BANNER_TEXT,
  INFRASTRUCTURE_TYPE_LABELS,
  INFRASTRUCTURE_TYPE_SHORT,
  INSTITUTION_REF,
  MATRICE_UNIQUE_HEADERS,
  PERIODICITY_LABELS,
  WORK_STATUS_CONCISE,
} from '../../domain/constants';
import {
  formatDateFr,
  formatDateTimeFr,
  formatExecutionStagesShort,
  formatIntegerFr,
  formatPercentFr,
  formatReceptionCell,
  formatSignedGapFr,
} from '../../domain/formatters';
import {
  buildConsolidatedReportModel,
  consolidatedRowToMatrix21,
  consolidatedRowToRoadmap10,
  extractAvailablePeriods,
  FEUILLE_DE_ROUTE_10_HEADERS,
  FEUILLE_DE_ROUTE_FOOTNOTES,
  MATRICE_UNIQUE_BLOC1_LABEL,
  MATRICE_UNIQUE_BLOC2_LABEL,
  normalizeReportMonthKey,
  normalizeReportWeekCode,
  type PeriodSummaryRow,
  type ReportingFilterParams,
} from '../../domain/reportingEngine';
import type { CsvExportVariant } from '../../services/export/reportExporter';
import type {
  ContractStatus,
  ExportFormat,
  GeneratedReportRecord,
  InfrastructureType,
  ReportDataScope,
  ReportPeriodicity,
  WorkStatus,
} from '../../types/domain';
import { PageHeader } from '../common/PageHeader';
import { WorkStatusText } from '../common/StatusBadge';

type PreviewTabId = 'SYNTHESIS' | 'GEOGRAPHY' | 'CONSTRAINTS' | 'RECEPTIONS' | 'ANNEXES';
type AnnexSubTabId = 'MATRIX_21' | 'ROADMAP_10' | 'REPORTS_LIST';

function formatDeltaBadge(delta: number | null): { text: string; toneClass: string } {
  if (delta === null) return { text: '—', toneClass: 'text-app-muted-fg' };
  const formatted = Math.abs(delta).toFixed(1).replace('.', ',');
  if (delta > 0) return { text: `+${formatted} pts`, toneClass: 'text-emerald-700 font-semibold' };
  if (delta < 0) return { text: `-${formatted} pts`, toneClass: 'text-red-700 font-semibold' };
  return { text: '0,0 pt', toneClass: 'text-app-muted-fg' };
}

export const ReportingEngineView: React.FC = () => {
  const {
    currentUser,
    projects,
    reports,
    generatedReports,
    exportOfficialReport,
    exportPhotosZip,
    redownloadGeneratedReport,
    pushToast,
  } = useApp();

  // Filter & Period Configuration State
  const [periodicity, setPeriodicity] = useState<ReportPeriodicity>('MENSUEL');
  const [periodKeyFilter, setPeriodKeyFilter] = useState<string>('');
  const [customPeriodLabel, setCustomPeriodLabel] = useState<string>('');
  const [dataScope, setDataScope] = useState<ReportDataScope>('VALIDES_UNIQUEMENT');
  const [provinceFilter, setProvinceFilter] = useState<string>('');
  const [territoryFilter, setTerritoryFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'' | InfrastructureType>('');
  const [statusFilter, setStatusFilter] = useState<'' | WorkStatus>('');
  const [contractorFilter, setContractorFilter] = useState<string>('');
  const [contractStatusFilter, setContractStatusFilter] = useState<'' | ContractStatus>('');

  // UI Interaction State
  const [activeTab, setActiveTab] = useState<PreviewTabId>('SYNTHESIS');
  const [annexSubTab, setAnnexSubTab] = useState<AnnexSubTabId>('MATRIX_21');
  const [showValidationDetails, setShowValidationDetails] = useState<boolean>(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [downloadingArchiveId, setDownloadingArchiveId] = useState<string | null>(null);

  // Geographic & facet options derived from live database
  const provinces = useMemo(
    () => Array.from(new Set(projects.map((p) => p.province))).sort((a, b) => a.localeCompare(b, 'fr')),
    [projects]
  );

  const territories = useMemo(() => {
    const source = provinceFilter ? projects.filter((p) => p.province === provinceFilter) : projects;
    return Array.from(new Set(source.map((p) => p.territory))).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [projects, provinceFilter]);

  const contractors = useMemo(() => {
    const source = projects.filter((p) => {
      if (provinceFilter && p.province !== provinceFilter) return false;
      if (territoryFilter && p.territory !== territoryFilter) return false;
      return true;
    });
    return Array.from(new Set(source.map((p) => p.contractor))).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [projects, provinceFilter, territoryFilter]);

  // Available weeks, months & days from actual database reports
  const availablePeriods = useMemo(
    () => extractAvailablePeriods(reports, dataScope),
    [reports, dataScope]
  );

  const periodOptions = useMemo(() => {
    if (periodicity === 'HEBDOMADAIRE') return availablePeriods.weeks;
    if (periodicity === 'MENSUEL') return availablePeriods.months;
    return availablePeriods.days;
  }, [periodicity, availablePeriods]);

  const activeParams: ReportingFilterParams = useMemo(
    () => ({
      periodicity,
      periodKeyFilter,
      periodLabel: customPeriodLabel.trim() || undefined,
      dataScope,
      province: provinceFilter,
      territory: territoryFilter,
      infrastructureType: typeFilter,
      contractor: contractorFilter,
      workStatus: statusFilter,
      contractStatus: contractStatusFilter,
    }),
    [
      periodicity,
      periodKeyFilter,
      customPeriodLabel,
      dataScope,
      provinceFilter,
      territoryFilter,
      typeFilter,
      contractorFilter,
      statusFilter,
      contractStatusFilter,
    ]
  );

  // Build full consolidated & validated model from database
  const model = useMemo(
    () => buildConsolidatedReportModel(projects, reports, activeParams),
    [projects, reports, activeParams]
  );

  const hasActiveFilters = Boolean(
    periodKeyFilter ||
      provinceFilter ||
      territoryFilter ||
      typeFilter ||
      statusFilter ||
      contractorFilter ||
      contractStatusFilter
  );

  const handleProvinceChange = (nextProv: string) => {
    setProvinceFilter(nextProv);
    setTerritoryFilter('');
    setContractorFilter('');
  };

  const handlePeriodicityChange = (next: ReportPeriodicity) => {
    setPeriodicity(next);
    setPeriodKeyFilter('');
    setCustomPeriodLabel('');
  };

  const handleResetFilters = () => {
    setPeriodKeyFilter('');
    setCustomPeriodLabel('');
    setProvinceFilter('');
    setTerritoryFilter('');
    setTypeFilter('');
    setStatusFilter('');
    setContractorFilter('');
    setContractStatusFilter('');
  };

  const triggerExport = async (
    key: string,
    options: { format: ExportFormat; csvVariant?: CsvExportVariant; isRoadmap?: boolean }
  ) => {
    setExportingKey(key);
    try {
      const res = await exportOfficialReport({
        ...options,
        params: activeParams,
      });
      pushToast(
        'success',
        `Fichier ${options.format} téléchargé et archivé`,
        `${res.fileName} (${model.kpis.totalProjects} ouvrages · ${model.kpis.reportsCount} fiches)`
      );
    } catch (err) {
      pushToast(
        'error',
        `Échec de l’export ${options.format}`,
        err instanceof Error ? err.message : 'Erreur lors de la génération du document.'
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportPhotosZip = async () => {
    setExportingKey('PHOTOS_ZIP');
    try {
      const res = await exportPhotosZip(activeParams);
      pushToast('success', 'Archive ZIP des photos HD téléchargée', res.fileName);
    } catch (err) {
      pushToast(
        'error',
        'Échec de l’export des photos HD',
        err instanceof Error ? err.message : 'Erreur lors de la génération de l’archive.'
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleRedownload = async (record: GeneratedReportRecord) => {
    setDownloadingArchiveId(record.id);
    try {
      const res = await redownloadGeneratedReport(record);
      pushToast('success', 'Archive téléchargée', res.fileName);
    } catch (err) {
      pushToast(
        'error',
        'Échec du re-téléchargement',
        err instanceof Error ? err.message : 'Erreur lors de la récupération du rapport.'
      );
    } finally {
      setDownloadingArchiveId(null);
    }
  };

  // Strict defensive RBAC guard (mirrors backend HTTP 403 & Firestore security rules)
  if (!currentUser || currentUser.role !== 'COORDINATEUR') {
    return (
      <section className="ui-card ui-card-pad max-w-2xl mx-auto my-8 text-center space-y-3 border-[var(--status-error-border)]">
        <div className="w-11 h-11 rounded-full bg-[var(--status-error-bg)] border border-[var(--status-error-border)] flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5 text-app-error" aria-hidden />
        </div>
        <h2 className="text-lg font-bold text-app-primary">
          Accès réservé exclusivement au Coordonnateur
        </h2>
        <p className="text-sm text-app-secondary">
          Le Centre de Rapports Consolidés et la génération des exports officiels (Excel, CSV, PDF) sont strictement
          interdits aux Agents de Terrain conformément aux règles de gouvernance BCECO / PDL-145T.
        </p>
      </section>
    );
  }

  const passedChecksCount = model.validationChecks.filter((c) => c.status === 'PASS').length;
  const warningChecksCount = model.validationChecks.filter((c) => c.status === 'WARNING').length;
  const failedChecksCount = model.validationChecks.filter((c) => c.status === 'FAIL').length;

  return (
    <div className="ui-page">
      <div className="no-print">
        <PageHeader
          eyebrow="Coordonnateur"
          title="Moteur de rapports & suivi multi-sites"
          subtitle="Exports Excel, CSV et PDF ; synthèses TEP/TEF, contraintes et comparaison multi-sites (provinces / territoires) conformes à la Matrice Unique BCECO / PDL-145T."
          actions={
            <span className="ui-chip ui-chip-success">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden />
              Accès Coordonnateur exclusif (RBAC serveur)
            </span>
          }
        />
      </div>

      {/* PANEL 1: REPORT CONFIGURATION, GEOGRAPHIC FILTERS & EXPORT BAR */}
      <section className="ui-card ui-card-pad space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-app-primary flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-app-brand" aria-hidden />
            <span>1. Périmètre, Période &amp; Filtres Géographiques</span>
          </h3>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="ui-btn-secondary text-xs"
            >
              <FilterX className="w-3.5 h-3.5" aria-hidden />
              <span>Réinitialiser les filtres</span>
            </button>
          )}
        </div>

        {/* Row 1: Periodicity, Database Period Selector, Custom Label, Validation Scope */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label htmlFor="rep-periodicity" className="ui-label">
              Type de synthèse
            </label>
            <select
              id="rep-periodicity"
              value={periodicity}
              onChange={(e) => handlePeriodicityChange(e.target.value as ReportPeriodicity)}
              className="ui-select text-xs"
            >
              <option value="MENSUEL">Rapport Mensuel Consolidé</option>
              <option value="HEBDOMADAIRE">Rapport Hebdomadaire Consolidé</option>
              <option value="JOURNALIER">Point Journalier Terrain</option>
            </select>
          </div>

          <div>
            <label htmlFor="rep-period-key" className="ui-label">
              {`Période en base (${periodOptions.length} disponible${periodOptions.length > 1 ? 's' : ''})`}
            </label>
            <select
              id="rep-period-key"
              value={periodKeyFilter}
              onChange={(e) => {
                setPeriodKeyFilter(e.target.value);
                setCustomPeriodLabel('');
              }}
              className="ui-select text-xs"
            >
              <option value="">Toutes les périodes (Situation cumulée)</option>
              {periodOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {`${opt.label} — ${opt.reportCount} fiche${opt.reportCount > 1 ? 's' : ''}`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-label" className="ui-label">
              Intitulé affiché sur le rapport
            </label>
            <input
              id="rep-label"
              type="text"
              placeholder={model.params.periodLabel}
              value={customPeriodLabel}
              onChange={(e) => setCustomPeriodLabel(e.target.value)}
              className="ui-input text-xs"
            />
          </div>

          <div>
            <label htmlFor="rep-scope" className="ui-label">
              Périmètre de validation
            </label>
            <select
              id="rep-scope"
              value={dataScope}
              onChange={(e) => {
                setDataScope(e.target.value as ReportDataScope);
                setPeriodKeyFilter('');
              }}
              className="ui-select text-xs"
            >
              <option value="VALIDES_UNIQUEMENT">Fiches validées uniquement (Officiel)</option>
              <option value="SOUMIS_ET_VALIDES">Soumises + Validées (avec distinction)</option>
            </select>
          </div>
        </div>

        {/* Row 2: Cascading Geographic Filters & Project Facets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs pt-2 border-t border-app-border">
          <div>
            <label htmlFor="rep-prov" className="ui-label">
              Province
            </label>
            <select
              id="rep-prov"
              value={provinceFilter}
              onChange={(e) => handleProvinceChange(e.target.value)}
              className="ui-select text-xs"
            >
              <option value="">Toutes ({provinces.length})</option>
              {provinces.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-terr" className="ui-label">
              Territoire
            </label>
            <select
              id="rep-terr"
              value={territoryFilter}
              onChange={(e) => setTerritoryFilter(e.target.value)}
              className="ui-select text-xs"
            >
              <option value="">Tous ({territories.length})</option>
              {territories.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-type" className="ui-label">
              Type d’ouvrage
            </label>
            <select
              id="rep-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as '' | InfrastructureType)}
              className="ui-select text-xs"
            >
              <option value="">Tous (EP / CS / BA)</option>
              <option value="ECOLE_PRIMAIRE">{INFRASTRUCTURE_TYPE_LABELS.ECOLE_PRIMAIRE}</option>
              <option value="CENTRE_DE_SANTE">{INFRASTRUCTURE_TYPE_LABELS.CENTRE_DE_SANTE}</option>
              <option value="BATIMENT_ADMINISTRATIF">{INFRASTRUCTURE_TYPE_LABELS.BATIMENT_ADMINISTRATIF}</option>
            </select>
          </div>

          <div>
            <label htmlFor="rep-status" className="ui-label">
              Statut travaux
            </label>
            <select
              id="rep-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as '' | WorkStatus)}
              className="ui-select text-xs"
            >
              <option value="">Tous statuts</option>
              <option value="ACHEVE">1) Achevé</option>
              <option value="EN_COURS">2) En cours</option>
              <option value="A_L_ARRET">3) À l’arrêt</option>
              <option value="NON_DEMARRE">4) Non démarré</option>
            </select>
          </div>

          <div>
            <label htmlFor="rep-contractor" className="ui-label">
              Entreprise (PME)
            </label>
            <select
              id="rep-contractor"
              value={contractorFilter}
              onChange={(e) => setContractorFilter(e.target.value)}
              className="ui-select text-xs"
            >
              <option value="">Toutes ({contractors.length})</option>
              {contractors.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-contract" className="ui-label">
              Statut contrat
            </label>
            <select
              id="rep-contract"
              value={contractStatusFilter}
              onChange={(e) => setContractStatusFilter(e.target.value as '' | ContractStatus)}
              className="ui-select text-xs"
            >
              <option value="">Tous contrats</option>
              <option value="CONTRAT_ACTIF">{CONTRACT_STATUS_LABELS.CONTRAT_ACTIF}</option>
              <option value="REATTRIBUE_ALE_PME">{CONTRACT_STATUS_LABELS.REATTRIBUE_ALE_PME}</option>
              <option value="CONTRAT_RESILIE">{CONTRACT_STATUS_LABELS.CONTRAT_RESILIE}</option>
            </select>
          </div>
        </div>

        {/* Row 3: Official Downloadable Exports Bar */}
        <div className="pt-3.5 border-t border-app-border flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={() => triggerExport('EXCEL', { format: 'EXCEL' })}
            className="ui-btn-accent"
          >
            <FileSpreadsheet className="w-4 h-4" aria-hidden />
            <span>
              {exportingKey === 'EXCEL' ? 'Génération…' : 'Excel Consolidé (.xlsx — 7 onglets)'}
            </span>
          </button>

          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={() => triggerExport('PDF', { format: 'PDF' })}
            className="ui-btn-primary"
          >
            <FileText className="w-4 h-4" aria-hidden />
            <span>{exportingKey === 'PDF' ? 'Génération…' : 'PDF Consolidé Complet'}</span>
          </button>

          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={() => triggerExport('CSV_MATRIX', { format: 'CSV', csvVariant: 'MATRICE_21' })}
            className="ui-btn-secondary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden />
            <span>{exportingKey === 'CSV_MATRIX' ? 'Génération…' : 'CSV Matrice (21 col.)'}</span>
          </button>

          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={() => triggerExport('CSV_SYNTH', { format: 'CSV', csvVariant: 'SYNTHESES_GEO' })}
            className="ui-btn-secondary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden />
            <span>{exportingKey === 'CSV_SYNTH' ? 'Génération…' : 'CSV Synthèses & Géo'}</span>
          </button>

          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={() =>
              triggerExport('CSV_CONST', { format: 'CSV', csvVariant: 'CONTRAINTES_RECEPTIONS' })
            }
            className="ui-btn-secondary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden />
            <span>{exportingKey === 'CSV_CONST' ? 'Génération…' : 'CSV Contraintes & Récept.'}</span>
          </button>

          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={() => triggerExport('ROADMAP', { format: 'PDF', isRoadmap: true })}
            className="ui-btn-secondary"
          >
            <Map className="w-3.5 h-3.5" aria-hidden />
            <span>{exportingKey === 'ROADMAP' ? 'Génération…' : 'Annexe Feuille de Route (PDF)'}</span>
          </button>

          <button
            type="button"
            disabled={exportingKey !== null || model.rows.length === 0}
            onClick={handleExportPhotosZip}
            className="ui-btn-primary"
          >
            <Archive className="w-4 h-4" aria-hidden />
            <span>{exportingKey === 'PHOTOS_ZIP' ? 'Compression ZIP…' : 'ZIP Photos HD (.zip)'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="ui-btn-ghost ml-auto"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden />
            <span>Imprimer</span>
          </button>
        </div>
      </section>

      {/* Multi-site comparison strip — existing KPIs only */}
      <section className="ui-card ui-card-pad space-y-3 no-print" aria-label="Comparaison multi-sites">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="ui-section-label">Comparaison multi-sites</p>
            <h3 className="text-sm font-bold text-app-primary mt-0.5">
              Provinces, TEP / TEF &amp; contraintes (périmètre filtré)
            </h3>
          </div>
          <p className="text-[11px] text-app-muted-fg font-mono">
            {`${model.kpis.totalProjects} ouvrage${model.kpis.totalProjects > 1 ? 's' : ''} · ${model.kpis.reportsCount} fiche${model.kpis.reportsCount > 1 ? 's' : ''}`}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="ui-kpi min-h-0 py-3">
            <p className="ui-kpi-label">Provinces</p>
            <p className="ui-kpi-value text-base sm:text-lg">{formatIntegerFr(model.kpis.provincesCount)}</p>
            <p className="ui-kpi-meta">{formatIntegerFr(model.kpis.territoriesCount)} territoire(s)</p>
          </div>
          <div className="ui-kpi min-h-0 py-3">
            <p className="ui-kpi-label">TEP moyen</p>
            <p className="ui-kpi-value text-base sm:text-lg">{formatPercentFr(model.kpis.averageTep, 1)}</p>
            <p className="ui-kpi-meta">
              vs réf. {formatPercentFr(model.kpis.baselineAverageTep, 1)} (
              {formatDeltaBadge(model.kpis.tepProgressionVsBaseline).text})
            </p>
          </div>
          <div className="ui-kpi min-h-0 py-3">
            <p className="ui-kpi-label">TEF moyen</p>
            <p className="ui-kpi-value text-base sm:text-lg">{formatPercentFr(model.kpis.averageTef, 1)}</p>
            <p className="ui-kpi-meta">Écart {formatSignedGapFr(model.kpis.averageGap)}</p>
          </div>
          <div className="ui-kpi min-h-0 py-3">
            <p className="ui-kpi-label">Alertes écart &gt;10 pts</p>
            <p className="ui-kpi-value text-base sm:text-lg text-app-warning">
              {formatIntegerFr(model.kpis.gapAlertsCount)}
            </p>
            <p className="ui-kpi-meta">sur {formatIntegerFr(model.kpis.totalProjects)} ouvrages</p>
          </div>
          <div className="ui-kpi min-h-0 py-3">
            <p className="ui-kpi-label">Contraintes critiques</p>
            <p className="ui-kpi-value text-base sm:text-lg text-app-error">
              {formatIntegerFr(model.kpis.criticalConstraintsCount)}
            </p>
            <p className="ui-kpi-meta">
              {formatIntegerFr(model.kpis.unresolvedConstraintsCount)} non résolue(s)
            </p>
          </div>
          <div className="ui-kpi min-h-0 py-3">
            <p className="ui-kpi-label">Réceptions OK</p>
            <p className="ui-kpi-value text-base sm:text-lg">
              RT {model.kpis.rtOk} · RP {model.kpis.rpOk} · RD {model.kpis.rdOk}
            </p>
            <p className="ui-kpi-meta">
              {formatIntegerFr(model.kpis.overdueDeadlineCount)} échéance(s) dépassée(s)
            </p>
          </div>
        </div>
      </section>

      {/* PANEL 2: SOURCE-STRUCTURE VALIDATION AUDIT BAR */}
      <section className="ui-card overflow-hidden no-print">
        <button
          type="button"
          onClick={() => setShowValidationDetails((prev) => !prev)}
          className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-app-muted transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 text-xs">
            {failedChecksCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-app-error shrink-0" aria-hidden />
            ) : (
              <FileCheck2 className="w-4 h-4 text-app-success shrink-0" aria-hidden />
            )}
            <span className="font-bold text-app-primary">
              Validation mathématique et structurelle contre les modèles sources BCECO / PDL-145T
            </span>
            <span className="font-mono text-[11px] font-semibold text-app-success">
              {passedChecksCount}/{model.validationChecks.length} conformes
            </span>
            {warningChecksCount > 0 && (
              <span className="font-mono text-[11px] font-semibold text-app-warning">
                {`· ${warningChecksCount} avertissement${warningChecksCount > 1 ? 's' : ''}`}
              </span>
            )}
            {failedChecksCount > 0 && (
              <span className="font-mono text-[11px] font-semibold text-app-error">
                {`· ${failedChecksCount} anomalie${failedChecksCount > 1 ? 's' : ''}`}
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-app-accent">
            <span>{showValidationDetails ? 'Masquer le détail' : 'Inspecter les 11 contrôles'}</span>
            {showValidationDetails ? (
              <ChevronUp className="w-4 h-4" aria-hidden />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden />
            )}
          </span>
        </button>

        {showValidationDetails && (
          <div className="border-t border-app-border overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                  <th className="py-2 px-4 font-semibold">Statut</th>
                  <th className="py-2 px-3 font-semibold">Contrôle de conformité source</th>
                  <th className="py-2 px-3 font-semibold">Attendu</th>
                  <th className="py-2 px-3 font-semibold">Calculé</th>
                  <th className="py-2 px-4 font-semibold">Interprétation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {model.validationChecks.map((chk) => (
                  <tr key={chk.code} className="hover:bg-app-muted/70">
                    <td className="py-2 px-4 whitespace-nowrap font-mono font-bold text-[11px]">
                      {chk.status === 'PASS' ? (
                        <span className="inline-flex items-center gap-1 text-app-success">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
                          CONFORME
                        </span>
                      ) : chk.status === 'WARNING' ? (
                        <span className="inline-flex items-center gap-1 text-app-warning">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden />
                          ATTENTION
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-app-error">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden />
                          ANOMALIE
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-medium text-app-primary">
                      {chk.label}
                      <span className="block font-mono text-[10px] text-app-muted-fg">{chk.code}</span>
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-app-secondary">{chk.expected}</td>
                    <td className="py-2 px-3 font-mono text-[11px] font-semibold text-app-primary">
                      {chk.actual}
                    </td>
                    <td className="py-2 px-4 text-app-secondary">{chk.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* PANEL 3: LIVE STRUCTURED INSTITUTIONAL PREVIEW */}
      <section
        aria-label="Aperçu consolidé du rapport"
        className="ui-card overflow-hidden border-app-border-strong"
      >
        {/* Institutional Navy Banner */}
        <div className="bg-app-brand text-app-inverse px-6 py-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-app-inverse/70 uppercase">
              RÉPUBLIQUE DÉMOCRATIQUE DU CONGO — {INSTITUTION_REF}
            </p>
            <h3 className="text-base sm:text-lg font-bold mt-0.5">{model.title}</h3>
            <p className="text-xs text-app-inverse/80 mt-1">
              Périmètre :{' '}
              {dataScope === 'VALIDES_UNIQUEMENT'
                ? 'Fiches validées Coordonnateur uniquement (Officiel)'
                : `Fiches soumises + validées (${model.kpis.pendingOverlayProjectsCount} ouvrage(s) avec projection soumise non validée)`}{' '}
              · {model.filtersSummary}
            </p>
          </div>
          <div className="text-right text-[11px] text-app-inverse/80 font-mono">
            <div>Réf. échéances : {formatDateFr(model.referenceDate)}</div>
            <div>{model.kpis.provincesCount} prov. · {model.kpis.territoriesCount} terr.</div>
          </div>
        </div>

        <div className="ui-banner ui-banner-offline px-6">
          {DEMO_BANNER_TEXT}
        </div>

        {/* Executive KPI Strip */}
        <div className="p-5 bg-app-muted/70 border-b border-app-border grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <KpiCell
            label="Ouvrages consolidés"
            value={formatIntegerFr(model.kpis.totalProjects)}
            sub={`${model.kpis.projectsReportedInPeriod} couverts (${formatPercentFr(model.kpis.periodCoveragePercent, 0)})`}
          />
          <KpiCell
            label="Fiches reçues (période)"
            value={formatIntegerFr(model.kpis.reportsCount)}
            sub={`${model.kpis.validatedReportsCount} val. · ${model.kpis.submittedOnlyReportsCount} soum.`}
          />
          <KpiCell
            label="Statut chantiers"
            value={`${model.kpis.completed} ach. · ${model.kpis.inProgress} cours`}
            sub={`${model.kpis.stopped} arrêt · ${model.kpis.notStarted} non dém.`}
          />
          <KpiCell
            label="TEP moyen"
            value={formatPercentFr(model.kpis.averageTep, 1)}
            sub={`vs Réf. ${formatPercentFr(model.kpis.baselineAverageTep, 1)} (${formatDeltaBadge(model.kpis.tepProgressionVsBaseline).text})`}
          />
          <KpiCell
            label="TEF moyen & Écart"
            value={formatPercentFr(model.kpis.averageTef, 1)}
            sub={`Écart ${formatSignedGapFr(model.kpis.averageGap)} · ${model.kpis.gapAlertsCount} >10 pts`}
          />
          <KpiCell
            label="Réceptions OK"
            value={`RT ${model.kpis.rtOk} · RP ${model.kpis.rpOk} · RD ${model.kpis.rdOk}`}
            sub={`${model.kpis.overdueDeadlineCount} éch. dépassée(s) · ${model.kpis.criticalConstraintsCount} crit.`}
          />
        </div>

        {/* Segmented Preview Navigation Tabs */}
        <div className="px-5 pt-3 border-b border-app-border flex flex-wrap gap-1 no-print bg-app-card">
          {(
            [
              { id: 'SYNTHESIS', label: 'Synthèses Hebdo & Mensuelle', count: model.weeklySummaries.length + model.monthlySummaries.length },
              { id: 'GEOGRAPHY', label: 'Ventilation Géographique', count: model.byProvince.length },
              { id: 'CONSTRAINTS', label: 'Contraintes & Écarts TEP/TEF', count: model.flaggedRows.length },
              { id: 'RECEPTIONS', label: 'Réceptions (RT / RP / RD)', count: model.kpis.rtOk },
              { id: 'ANNEXES', label: 'Annexes (Matrice 21 col. & Fiches)', count: model.rows.length },
            ] as { id: PreviewTabId; label: string; count: number }[]
          ).map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-app-brand text-app-brand'
                    : 'border-transparent text-app-secondary hover:text-app-primary hover:border-app-border-strong'
                }`}
              >
                <span>{tab.label}</span>
                <span className="ml-1.5 font-mono text-[11px] text-app-muted-fg">({tab.count})</span>
              </button>
            );
          })}
        </div>

        {/* TAB BODY */}
        <div className="p-5 space-y-6 text-xs">
          {model.rows.length === 0 ? (
            <div className="ui-empty text-app-secondary space-y-2">
              <p className="font-semibold text-app-primary">Aucun ouvrage ne correspond aux filtres sélectionnés.</p>
              <p>Modifiez ou réinitialisez les filtres géographiques ou de statut pour afficher la synthèse.</p>
            </div>
          ) : (
            <>
              {/* TAB 1: WEEKLY & MONTHLY SUMMARIES + INFRASTRUCTURE TYPES */}
              {activeTab === 'SYNTHESIS' && (
                <div className="space-y-6">
                  <PeriodSummaryTable
                    title="A. Synthèse Hebdomadaire (évolution par semaine ISO)"
                    emptyLabel="Aucune fiche terrain dans ce périmètre pour la ventilation hebdomadaire."
                    rows={model.weeklySummaries}
                    deltaHeader="Δ vs S-1"
                  />

                  <PeriodSummaryTable
                    title="B. Synthèse Mensuelle (évolution mensuelle consolidée)"
                    emptyLabel="Aucune fiche terrain dans ce périmètre pour la ventilation mensuelle."
                    rows={model.monthlySummaries}
                    deltaHeader="Δ vs M-1"
                  />

                  {/* Breakdown by Infrastructure Type */}
                  <div>
                    <h4 className="font-bold text-app-primary uppercase text-[11px] tracking-wider mb-2.5">
                      C. Ventilation par type d’ouvrage (EP / CS / BA)
                    </h4>
                    <div className="overflow-x-auto border border-app-border rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                            <th className="py-2 px-3 font-semibold">Type d’ouvrage</th>
                            <th className="py-2 px-3 font-semibold text-right">Ouvrages</th>
                            <th className="py-2 px-3 font-semibold text-right">Part</th>
                            <th className="py-2 px-3 font-semibold text-right">Achevés</th>
                            <th className="py-2 px-3 font-semibold text-right">En cours</th>
                            <th className="py-2 px-3 font-semibold text-right">À l’arrêt</th>
                            <th className="py-2 px-3 font-semibold text-right">Non dém.</th>
                            <th className="py-2 px-3 font-semibold text-right">TEP moy.</th>
                            <th className="py-2 px-3 font-semibold text-right">TEF moy.</th>
                            <th className="py-2 px-3 font-semibold text-right">Écart</th>
                            <th className="py-2 px-3 font-semibold text-right">RT / RP / RD OK</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-app-border font-mono tabular-nums">
                          {model.byInfrastructureType.map((t) => (
                            <tr key={t.infrastructureType} className="hover:bg-app-muted">
                              <td className="py-2 px-3 font-sans font-semibold text-app-primary">
                                {t.label}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold text-app-primary">
                                {t.totalProjects}
                              </td>
                              <td className="py-2 px-3 text-right text-app-secondary">
                                {formatPercentFr(t.sharePercent, 1)}
                              </td>
                              <td className="py-2 px-3 text-right text-emerald-700">{t.completed}</td>
                              <td className="py-2 px-3 text-right text-blue-700">{t.inProgress}</td>
                              <td className="py-2 px-3 text-right text-red-700">{t.stopped}</td>
                              <td className="py-2 px-3 text-right text-app-muted-fg">{t.notStarted}</td>
                              <td className="py-2 px-3 text-right font-semibold">{formatPercentFr(t.averageTep, 1)}</td>
                              <td className="py-2 px-3 text-right">{formatPercentFr(t.averageTef, 1)}</td>
                              <td className="py-2 px-3 text-right">{formatSignedGapFr(t.averageGap)}</td>
                              <td className="py-2 px-3 text-right">
                                {t.rtOk} / {t.rpOk} / {t.rdOk}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-app-muted font-bold text-app-primary">
                            <td className="py-2 px-3 font-sans">TOTAL / CONTRÔLES</td>
                            <td className="py-2 px-3 text-right">{model.kpis.totalProjects}</td>
                            <td className="py-2 px-3 text-right">100,0 %</td>
                            <td className="py-2 px-3 text-right">{model.kpis.completed}</td>
                            <td className="py-2 px-3 text-right">{model.kpis.inProgress}</td>
                            <td className="py-2 px-3 text-right">{model.kpis.stopped}</td>
                            <td className="py-2 px-3 text-right">{model.kpis.notStarted}</td>
                            <td className="py-2 px-3 text-right">{formatPercentFr(model.kpis.averageTep, 1)}</td>
                            <td className="py-2 px-3 text-right">{formatPercentFr(model.kpis.averageTef, 1)}</td>
                            <td className="py-2 px-3 text-right">{formatSignedGapFr(model.kpis.averageGap)}</td>
                            <td className="py-2 px-3 text-right">
                              {model.kpis.rtOk} / {model.kpis.rpOk} / {model.kpis.rdOk}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: GEOGRAPHY (PROVINCES, TERRITORIES & CONTRACTORS) */}
              {activeTab === 'GEOGRAPHY' && (
                <div className="space-y-6">
                  <div>
                    <p className="ui-section-label mb-1">Comparaison multi-sites · géographie</p>
                    <h4 className="font-bold text-app-primary uppercase text-[11px] tracking-wider mb-2.5 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-app-brand" aria-hidden />
                      <span>A. Synthèse consolidée par Province ({model.byProvince.length})</span>
                    </h4>
                    <div className="overflow-x-auto border border-app-border rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                            <th className="py-2 px-3 font-semibold">Province</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Terr.</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Total</th>
                            <th className="py-2 px-2.5 font-semibold text-right">EP / CS / BA</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Achev.</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Cours</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Arrêt</th>
                            <th className="py-2 px-2.5 font-semibold text-right">TEP%</th>
                            <th className="py-2 px-2.5 font-semibold text-right">TEF%</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Écart</th>
                            <th className="py-2 px-2.5 font-semibold text-right">RT/RP/RD</th>
                            <th className="py-2 px-3 font-semibold text-right">Critiques</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-app-border font-mono tabular-nums">
                          {model.byProvince.map((p) => (
                            <tr key={p.province} className="hover:bg-app-muted">
                              <td className="py-2 px-3 font-sans font-semibold text-app-primary">
                                {p.province}
                              </td>
                              <td className="py-2 px-2.5 text-right text-app-secondary">{p.territoriesCount}</td>
                              <td className="py-2 px-2.5 text-right font-bold text-app-primary">{p.totalProjects}</td>
                              <td className="py-2 px-2.5 text-right text-app-secondary">
                                {p.epCount} / {p.csCount} / {p.baCount}
                              </td>
                              <td className="py-2 px-2.5 text-right text-emerald-700">{p.completed}</td>
                              <td className="py-2 px-2.5 text-right text-blue-700">{p.inProgress}</td>
                              <td className="py-2 px-2.5 text-right text-red-700">{p.stopped}</td>
                              <td className="py-2 px-2.5 text-right font-semibold">{formatPercentFr(p.averageTep, 1)}</td>
                              <td className="py-2 px-2.5 text-right">{formatPercentFr(p.averageTef, 1)}</td>
                              <td className="py-2 px-2.5 text-right">{formatSignedGapFr(p.averageGap)}</td>
                              <td className="py-2 px-2.5 text-right">
                                {p.rtOk}/{p.rpOk}/{p.rdOk}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <span className={p.criticalConstraintsCount > 0 ? 'text-red-700 font-bold' : 'text-app-muted-fg'}>
                                  {p.criticalConstraintsCount}
                                </span>
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-app-muted font-bold text-app-primary">
                            <td className="py-2 px-3 font-sans">TOTAL / CONTRÔLES</td>
                            <td className="py-2 px-2.5 text-right">{model.kpis.territoriesCount}</td>
                            <td className="py-2 px-2.5 text-right">{model.kpis.totalProjects}</td>
                            <td className="py-2 px-2.5 text-right">
                              {model.byInfrastructureType[0].totalProjects} / {model.byInfrastructureType[1].totalProjects} / {model.byInfrastructureType[2].totalProjects}
                            </td>
                            <td className="py-2 px-2.5 text-right">{model.kpis.completed}</td>
                            <td className="py-2 px-2.5 text-right">{model.kpis.inProgress}</td>
                            <td className="py-2 px-2.5 text-right">{model.kpis.stopped}</td>
                            <td className="py-2 px-2.5 text-right">{formatPercentFr(model.kpis.averageTep, 1)}</td>
                            <td className="py-2 px-2.5 text-right">{formatPercentFr(model.kpis.averageTef, 1)}</td>
                            <td className="py-2 px-2.5 text-right">{formatSignedGapFr(model.kpis.averageGap)}</td>
                            <td className="py-2 px-2.5 text-right">
                              {model.kpis.rtOk}/{model.kpis.rpOk}/{model.kpis.rdOk}
                            </td>
                            <td className="py-2 px-3 text-right">{model.kpis.criticalConstraintsCount}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Territory Table */}
                  <div>
                    <h4 className="font-bold text-app-primary uppercase text-[11px] tracking-wider mb-2.5">
                      B. Détail territorial par Territoire ({model.byTerritory.length})
                    </h4>
                    <div className="overflow-x-auto border border-app-border rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                            <th className="py-2 px-3 font-semibold">Province / Territoire</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Ouvrages</th>
                            <th className="py-2 px-2.5 font-semibold text-right">EP / CS / BA</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Achev./Cours/Arrêt</th>
                            <th className="py-2 px-2.5 font-semibold text-right">TEP%</th>
                            <th className="py-2 px-2.5 font-semibold text-right">TEF%</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Écart</th>
                            <th className="py-2 px-2.5 font-semibold text-right">RT/RP/RD</th>
                            <th className="py-2 px-3 font-semibold text-right">Éch. dépassées</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-app-border font-mono tabular-nums">
                          {model.byTerritory.map((t) => (
                            <tr key={`${t.province}-${t.territory}`} className="hover:bg-app-muted">
                              <td className="py-2 px-3 font-sans">
                                <span className="font-semibold text-app-primary">{t.territory}</span>
                                <span className="text-app-muted-fg ml-1.5 text-[11px]">({t.province})</span>
                              </td>
                              <td className="py-2 px-2.5 text-right font-semibold text-app-primary">
                                {t.totalProjects}
                              </td>
                              <td className="py-2 px-2.5 text-right text-app-secondary">
                                {t.epCount} / {t.csCount} / {t.baCount}
                              </td>
                              <td className="py-2 px-2.5 text-right">
                                {t.completed} / {t.inProgress} / {t.stopped}
                              </td>
                              <td className="py-2 px-2.5 text-right font-semibold">{formatPercentFr(t.averageTep, 1)}</td>
                              <td className="py-2 px-2.5 text-right">{formatPercentFr(t.averageTef, 1)}</td>
                              <td className="py-2 px-2.5 text-right">{formatSignedGapFr(t.averageGap)}</td>
                              <td className="py-2 px-2.5 text-right">
                                {t.rtOk}/{t.rpOk}/{t.rdOk}
                              </td>
                              <td className="py-2 px-3 text-right">
                                <span className={t.overdueCount > 0 ? 'text-red-700 font-semibold' : 'text-app-muted-fg'}>
                                  {t.overdueCount}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Contractor Table */}
                  <div>
                    <h4 className="font-bold text-app-primary uppercase text-[11px] tracking-wider mb-2.5">
                      C. Performance par Entreprise attributaire ({model.byContractor.length})
                    </h4>
                    <div className="overflow-x-auto border border-app-border rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                            <th className="py-2 px-3 font-semibold">Entreprise (PME)</th>
                            <th className="py-2 px-3 font-semibold">Provinces</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Lots</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Achev./Cours/Arrêt</th>
                            <th className="py-2 px-2.5 font-semibold text-right">TEP%</th>
                            <th className="py-2 px-2.5 font-semibold text-right">TEF%</th>
                            <th className="py-2 px-2.5 font-semibold text-right">Écart</th>
                            <th className="py-2 px-2.5 font-semibold text-right">RD OK</th>
                            <th className="py-2 px-3 font-semibold text-right">Alertes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-app-border font-mono tabular-nums">
                          {model.byContractor.map((c) => (
                            <tr key={c.contractor} className="hover:bg-app-muted">
                              <td className="py-2 px-3 font-sans font-semibold text-app-primary">{c.contractor}</td>
                              <td className="py-2 px-3 font-sans text-app-secondary">{c.provinces.join(', ')}</td>
                              <td className="py-2 px-2.5 text-right font-bold">{c.totalProjects}</td>
                              <td className="py-2 px-2.5 text-right">
                                {c.completed} / {c.inProgress} / {c.stopped}
                              </td>
                              <td className="py-2 px-2.5 text-right font-semibold">{formatPercentFr(c.averageTep, 1)}</td>
                              <td className="py-2 px-2.5 text-right">{formatPercentFr(c.averageTef, 1)}</td>
                              <td className="py-2 px-2.5 text-right">{formatSignedGapFr(c.averageGap)}</td>
                              <td className="py-2 px-2.5 text-right text-emerald-700">{c.rdOk}</td>
                              <td className="py-2 px-3 text-right text-red-700">
                                {c.criticalConstraintsCount} crit. · {c.gapAlertsCount} &gt;10
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: CONSTRAINTS (4 CATEGORIES) & TEP/TEF GAP ALERTS */}
              {activeTab === 'CONSTRAINTS' && (
                <div className="space-y-6">
                  {/* 4 Official Categories Summary Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {model.constraintsBreakdown.map((cat) => (
                      <div
                        key={cat.category}
                        className="bg-app-muted border border-app-border rounded-md p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-app-primary">
                            {cat.number}) {cat.label}
                          </span>
                          <span className="font-mono text-sm font-bold text-app-brand dark:text-app-accent tabular-nums">
                            {cat.projectsCount}
                          </span>
                        </div>
                        <p className="text-[11px] text-app-muted-fg">{cat.examples}</p>
                        <div className="pt-1 border-t border-app-border flex items-center justify-between text-[11px] font-mono">
                          <span className="text-app-secondary">
                            Part : {formatPercentFr(cat.shareOfConstrainedPercent, 1)}
                          </span>
                          <span className={cat.criticalCount > 0 ? 'text-red-700 font-semibold' : 'text-app-muted-fg'}>
                            {cat.criticalCount} crit. · {cat.stoppedCount} arrêt
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Impact Summary Row */}
                  <div className="flex flex-wrap items-center gap-6 px-4 py-2.5 bg-app-muted border border-app-border rounded-md text-xs">
                    <span className="font-bold text-app-primary uppercase text-[11px]">
                      Impacts opérationnels recensés :
                    </span>
                    <span className="font-mono">
                      Retards planning : <strong>{model.impactTotals.delays}</strong>
                    </span>
                    <span className="font-mono">
                      Surcoûts / Finances : <strong>{model.impactTotals.costs}</strong>
                    </span>
                    <span className="font-mono">
                      Qualité technique : <strong>{model.impactTotals.quality}</strong>
                    </span>
                    <span className="font-mono text-red-700">
                      Arrêt de chantier : <strong>{model.impactTotals.stoppage}</strong>
                    </span>
                  </div>

                  {/* Detailed Flagged Sites Table */}
                  <div>
                    <h4 className="font-bold text-app-primary uppercase text-[11px] tracking-wider mb-2.5 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                      <span>
                        Registre détaillé des contraintes, écarts |TEP − TEF| &gt; 10 pts &amp; mesures correctives ({model.flaggedRows.length})
                      </span>
                    </h4>
                    {model.flaggedRows.length === 0 ? (
                      <p className="text-app-muted-fg py-4">
                        Aucune contrainte active ni écart TEP/TEF supérieur à 10 points sur ce périmètre.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-app-border rounded-md">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                              <th className="py-2 px-3 font-semibold">N° &amp; Ouvrage</th>
                              <th className="py-2 px-3 font-semibold">TEP / TEF (Écart)</th>
                              <th className="py-2 px-3 font-semibold">Contraintes &amp; Impacts</th>
                              <th className="py-2 px-3 font-semibold">Mesures correctives &amp; Responsable</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-app-border">
                            {model.flaggedRows.map((r) => (
                              <tr key={r.projectId} className="hover:bg-app-muted">
                                <td className="py-2.5 px-3 align-top">
                                  <span className="font-mono font-bold text-app-brand dark:text-app-accent mr-1.5">
                                    {r.matrixNumber}
                                  </span>
                                  <span className="font-semibold text-app-primary">{r.projectName}</span>
                                  <span className="block text-[11px] text-app-muted-fg mt-0.5">
                                    {r.province} · {r.territory} · {r.contractor}
                                  </span>
                                  <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
                                    <WorkStatusText status={r.currentStatus} />
                                    {r.hasCriticalConstraint && (
                                      <span className="font-semibold text-red-700">· CRITIQUE</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap align-top">
                                  <div>
                                    {r.currentTep}% / {r.currentTef}%
                                  </div>
                                  <div
                                    className={`font-bold mt-0.5 ${
                                      r.isGapAlert ? 'text-red-700' : 'text-app-secondary'
                                    }`}
                                  >
                                    {formatSignedGapFr(r.currentGap)}
                                  </div>
                                  {r.gapJustification && (
                                    <div className="font-sans text-[11px] text-app-muted-fg mt-1 max-w-[200px] whitespace-normal">
                                      {r.gapJustification}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-app-secondary align-top max-w-[280px]">
                                  <div className="font-medium text-app-primary">
                                    {r.latestConstraintsSummary || 'Écart TEP/TEF > 10 pts'}
                                  </div>
                                  <div className="text-[11px] text-app-muted-fg mt-0.5">
                                    Impact : {r.latestImpactsSummary}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-app-secondary align-top max-w-[280px]">
                                  <div>{r.correctiveMeasures}</div>
                                  {r.urgentActionsRequired && (
                                    <div className="text-[11px] text-red-800 font-medium mt-1">
                                      Urgence : {r.urgentActionsRequired}
                                    </div>
                                  )}
                                  <div className="text-[11px] text-app-muted-fg mt-0.5">
                                    Responsable : <strong className="text-app-secondary">{r.actionOwner}</strong>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: RECEPTIONS (RT / RP / RD) & CONTRACTUAL DEADLINES */}
              {activeTab === 'RECEPTIONS' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <KpiCell
                      label="Réception Technique (RT)"
                      value={`${model.kpis.rtOk} / ${model.kpis.totalProjects}`}
                      sub={`${formatPercentFr((model.kpis.rtOk / Math.max(1, model.kpis.totalProjects)) * 100, 1)}`}
                    />
                    <KpiCell
                      label="Réception Provisoire (RP)"
                      value={`${model.kpis.rpOk} / ${model.kpis.totalProjects}`}
                      sub={`${formatPercentFr((model.kpis.rpOk / Math.max(1, model.kpis.totalProjects)) * 100, 1)}`}
                    />
                    <KpiCell
                      label="Réception Définitive (RD)"
                      value={`${model.kpis.rdOk} / ${model.kpis.totalProjects}`}
                      sub={`${formatPercentFr((model.kpis.rdOk / Math.max(1, model.kpis.totalProjects)) * 100, 1)}`}
                    />
                    <KpiCell
                      label="Réceptions avec réserves"
                      value={String(model.kpis.receptionsWithReservesCount)}
                      sub="Levée de réserves à suivre"
                    />
                    <KpiCell
                      label="Échéances RD dépassées"
                      value={String(model.kpis.overdueDeadlineCount)}
                      sub={`Au ${formatDateFr(model.referenceDate)}`}
                    />
                  </div>

                  <div className="overflow-x-auto border border-app-border rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                          <th className="py-2 px-3 font-semibold">N° &amp; Ouvrage</th>
                          <th className="py-2 px-3 font-semibold">Échéance RD</th>
                          <th className="py-2 px-3 font-semibold">Réception Technique (RT)</th>
                          <th className="py-2 px-3 font-semibold">Réception Provisoire (RP)</th>
                          <th className="py-2 px-3 font-semibold">Réception Définitive (RD)</th>
                          <th className="py-2 px-3 font-semibold">Séquence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-app-border">
                        {model.rows.map((r) => (
                          <tr key={r.projectId} className="hover:bg-app-muted">
                            <td className="py-2 px-3">
                              <span className="font-mono font-bold text-app-brand dark:text-app-accent mr-1.5">
                                {r.matrixNumber}
                              </span>
                              <span className="font-semibold text-app-primary">{r.projectName}</span>
                              <span className="block text-[11px] text-app-muted-fg">
                                {r.province} · {r.territory} · TEP {r.currentTep}%
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono whitespace-nowrap">
                              <div className="text-app-primary">{formatDateFr(r.definitiveReceptionDeadline)}</div>
                              {r.receptions.rd.status === 'OK' ? (
                                <span className="text-[11px] font-semibold text-emerald-700">Clôturé (RD OK)</span>
                              ) : r.isDeadlineOverdue ? (
                                <span className="text-[11px] font-semibold text-red-700">
                                  Dépassée ({Math.abs(r.daysToDeadline ?? 0)} j)
                                </span>
                              ) : (
                                <span className="text-[11px] text-app-muted-fg">
                                  Dans {r.daysToDeadline ?? '—'} j
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-app-secondary">{formatReceptionCell(r.receptions.rt)}</td>
                            <td className="py-2 px-3 text-app-secondary">{formatReceptionCell(r.receptions.rp)}</td>
                            <td className="py-2 px-3 text-app-secondary">{formatReceptionCell(r.receptions.rd)}</td>
                            <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                              {r.receptionsCoherent ? (
                                <span className="text-emerald-700 font-semibold">OK</span>
                              ) : (
                                <span className="text-red-700 font-bold">ANOMALIE</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 5: DETAILED ANNEXES (MATRICE 21 COL / FEUILLE DE ROUTE 10 COL / REPORTS) */}
              {activeTab === 'ANNEXES' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex border border-app-border rounded-md overflow-hidden bg-app-muted">
                      {(
                        [
                          { id: 'MATRIX_21', label: `Matrice Unique — 21 col. (${model.rows.length})` },
                          { id: 'ROADMAP_10', label: `Annexe Terrain — Feuille de Route & Synthèse Multi-Chantiers (10 col.)` },
                          { id: 'REPORTS_LIST', label: `Fiches Terrain Incluses (${model.periodReports.length})` },
                        ] as { id: AnnexSubTabId; label: string }[]
                      ).map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setAnnexSubTab(sub.id)}
                          className={`px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                            annexSubTab === sub.id
                              ? 'bg-app-brand text-white'
                              : 'text-app-secondary hover:bg-app-muted'
                          }`}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-app-muted-fg flex items-center gap-1">
                      <Table2 className="w-3.5 h-3.5" />
                      <span>Structure officielle page 3 (BCECO / PDL-145T)</span>
                    </span>
                  </div>

                  {annexSubTab === 'MATRIX_21' && (
                    <div className="overflow-x-auto border border-app-border rounded-md">
                      <table className="w-max min-w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-app-brand text-white">
                            <th colSpan={9} className="py-1.5 px-3 font-semibold border-r border-blue-800">
                              {MATRICE_UNIQUE_BLOC1_LABEL}
                            </th>
                            <th colSpan={12} className="py-1.5 px-3 font-semibold bg-(--brand-navy-hover)">
                              {MATRICE_UNIQUE_BLOC2_LABEL}
                            </th>
                          </tr>
                          <tr className="bg-app-muted border-b border-app-border-strong text-app-secondary">
                            {MATRICE_UNIQUE_HEADERS.map((hdr, idx) => (
                              <th key={idx} className="py-2 px-2.5 font-semibold whitespace-nowrap border-r border-app-border last:border-r-0">
                                {idx + 1}. {hdr}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-app-border">
                          {model.rows.map((row) => {
                            const cells = consolidatedRowToMatrix21(row);
                            return (
                              <tr key={row.projectId} className="hover:bg-app-muted">
                                {cells.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`py-2 px-2.5 border-r border-app-border last:border-r-0 max-w-[220px] truncate ${
                                      cIdx === 0
                                        ? 'font-mono font-bold text-app-brand dark:text-app-accent'
                                        : cIdx >= 12 && cIdx <= 14
                                        ? 'font-mono text-right tabular-nums'
                                        : 'text-app-secondary'
                                    }`}
                                    title={String(cell)}
                                  >
                                    {cIdx === 12 || cIdx === 13
                                      ? `${cell} %`
                                      : cIdx === 14
                                      ? formatSignedGapFr(Number(cell))
                                      : String(cell)}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                          <tr className="bg-app-muted font-bold text-app-primary">
                            <td className="py-2 px-2.5 font-mono">TOTAL / CONTRÔLES</td>
                            <td className="py-2 px-2.5">{model.kpis.totalProjects} ouvrages</td>
                            <td className="py-2 px-2.5">{model.kpis.provincesCount} prov.</td>
                            <td className="py-2 px-2.5">{model.kpis.territoriesCount} terr.</td>
                            <td colSpan={5} className="py-2 px-2.5 text-app-secondary">
                              EP {model.byInfrastructureType[0].totalProjects} · CS {model.byInfrastructureType[1].totalProjects} · BA {model.byInfrastructureType[2].totalProjects}
                            </td>
                            <td colSpan={3} className="py-2 px-2.5">
                              {model.kpis.completed} ach. · {model.kpis.inProgress} cours · {model.kpis.stopped} arrêt
                            </td>
                            <td className="py-2 px-2.5 font-mono text-right">{formatPercentFr(model.kpis.averageTep, 1)}</td>
                            <td className="py-2 px-2.5 font-mono text-right">{formatPercentFr(model.kpis.averageTef, 1)}</td>
                            <td className="py-2 px-2.5 font-mono text-right">{formatSignedGapFr(model.kpis.averageGap)}</td>
                            <td colSpan={2} className="py-2 px-2.5">{model.kpis.criticalConstraintsCount} critiques</td>
                            <td className="py-2 px-2.5 font-mono">RT {model.kpis.rtOk}</td>
                            <td className="py-2 px-2.5 font-mono">RP {model.kpis.rpOk}</td>
                            <td className="py-2 px-2.5 font-mono">RD {model.kpis.rdOk}</td>
                            <td className="py-2 px-2.5">{passedChecksCount}/{model.validationChecks.length} OK</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                  {annexSubTab === 'ROADMAP_10' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50/60 border border-blue-200 rounded-md p-3">
                        <div>
                          <h4 className="font-bold text-app-brand dark:text-app-accent text-xs">
                            Annexe Terrain — Feuille de Route &amp; Synthèse Multi-Chantiers (10 colonnes)
                          </h4>
                          <p className="text-[11px] text-app-secondary mt-0.5">
                            Vue consolidée des chantiers visités lors de la mission, préservant strictement les codes et intitulés officiels.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={exportingKey !== null || model.rows.length === 0}
                          onClick={() => triggerExport('ROADMAP', { format: 'PDF', isRoadmap: true })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-app-brand rounded-md hover:bg-(--brand-navy-hover) disabled:opacity-50 cursor-pointer shadow-xs min-h-[36px]"
                        >
                          <FileText className="w-4 h-4 text-amber-400" />
                          <span>{exportingKey === 'ROADMAP' ? 'Génération…' : 'Télécharger la Feuille de Route PDF'}</span>
                        </button>
                      </div>

                      <div className="overflow-x-auto border border-app-border rounded-md">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-(--brand-navy-hover) text-white">
                              {FEUILLE_DE_ROUTE_10_HEADERS.map((h, i) => (
                                <th key={i} className="py-2 px-2.5 font-semibold whitespace-nowrap">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-app-border">
                            {model.rows.map((row) => {
                              const cells = consolidatedRowToRoadmap10(row);
                              return (
                                <tr key={row.projectId} className="hover:bg-app-muted">
                                  {cells.map((val, idx) => (
                                    <td
                                      key={idx}
                                      className={`py-2 px-2.5 align-top ${
                                        idx === 0
                                          ? 'font-mono font-bold text-app-brand dark:text-app-accent whitespace-nowrap'
                                          : idx === 5 || idx === 6
                                          ? 'font-mono text-right whitespace-nowrap'
                                          : 'text-app-secondary'
                                      }`}
                                    >
                                      {val}
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="text-[11px] text-app-muted-fg space-y-0.5">
                        <p>{FEUILLE_DE_ROUTE_FOOTNOTES[0]}</p>
                        <p>{FEUILLE_DE_ROUTE_FOOTNOTES[1]}</p>
                      </div>
                    </div>
                  )}

                  {annexSubTab === 'REPORTS_LIST' && (
                    <div className="overflow-x-auto border border-app-border rounded-md">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
                            <th className="py-2 px-3 font-semibold">Fiche &amp; Version</th>
                            <th className="py-2 px-3 font-semibold">Ouvrage</th>
                            <th className="py-2 px-3 font-semibold">Agent &amp; Période</th>
                            <th className="py-2 px-3 font-semibold">Statut validation</th>
                            <th className="py-2 px-3 font-semibold text-right">TEP / TEF / Écart</th>
                            <th className="py-2 px-3 font-semibold">Niveau &amp; Effectifs</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-app-border">
                          {model.periodReports.map((rep) => (
                            <tr key={rep.id} className="hover:bg-app-muted">
                              <td className="py-2 px-3 font-mono whitespace-nowrap">
                                <div className="font-semibold text-app-brand dark:text-app-accent">{rep.id}</div>
                                <div className="text-[11px] text-app-muted-fg">
                                  v{rep.version} · {formatDateFr(rep.collectionDate)}
                                </div>
                              </td>
                              <td className="py-2 px-3">
                                <span className="font-mono text-blue-800 mr-1">{rep.matrixNumber}</span>
                                <span className="font-semibold text-app-primary">{rep.identification.projectName}</span>
                                <span className="block text-[11px] text-app-muted-fg">
                                  [{INFRASTRUCTURE_TYPE_SHORT[rep.identification.infrastructureType]}] {rep.identification.province} · {rep.identification.territory}
                                </span>
                              </td>
                              <td className="py-2 px-3">
                                <div className="text-app-primary">{rep.agentName}</div>
                                <div className="text-[11px] font-mono text-app-muted-fg">
                                  {PERIODICITY_LABELS[rep.periodicity]} · {normalizeReportWeekCode(rep)} · {normalizeReportMonthKey(rep)}
                                </div>
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {rep.status === 'VALIDE' ? (
                                  <span className="font-semibold text-emerald-700">Validé Coordonnateur</span>
                                ) : (
                                  <span className="font-semibold text-amber-700">
                                    Non validé ({rep.status})
                                  </span>
                                )}
                                {rep.potentialDuplicateOf.length > 0 && (
                                  <span className="block text-[11px] text-red-700">
                                    Doublon potentiel ({rep.potentialDuplicateOf.join(', ')})
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                                <div>
                                  {rep.progress.currentTep}% / {rep.progress.currentTef}%
                                </div>
                                <div className="text-[11px] text-app-muted-fg">
                                  {formatSignedGapFr(rep.progress.tepTefGap)}
                                </div>
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-app-secondary">
                                <div>{formatExecutionStagesShort(rep.progress.executionStages)}</div>
                                <div>
                                  {(rep.progress.skilledWorkersCount || 0) + (rep.progress.laborersCount || 0)} pers.
                                </div>
                              </td>
                            </tr>
                          ))}
                          {model.periodReports.length === 0 && (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-app-muted-fg">
                                Aucune fiche terrain collectée sur cette période exacte (la matrice consolidée reflète le dernier état validé connu).
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* PANEL 4: ARCHIVE OF GENERATED OFFICIAL REPORTS WITH RE-DOWNLOAD */}
      <section className="ui-card overflow-hidden no-print">
        <div className="px-5 py-3.5 border-b border-app-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-app-brand" aria-hidden />
            <h3 className="text-sm font-bold text-app-primary">
              Historique &amp; Archives des Rapports Générés ({generatedReports.length})
            </h3>
          </div>
          <span className="text-[11px] text-app-muted-fg">Journalisés dans la piste d’audit</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-app-muted border-b border-app-border text-app-secondary uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-4 font-semibold">Date &amp; Auteur</th>
                <th className="py-2.5 px-3 font-semibold">Intitulé &amp; Filtres</th>
                <th className="py-2.5 px-3 font-semibold">Format &amp; Périmètre</th>
                <th className="py-2.5 px-3 font-semibold text-right">Instantané KPI</th>
                <th className="py-2.5 px-4 font-semibold text-right">Fichier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {generatedReports.map((rec) => (
                <tr key={rec.id} className="hover:bg-app-muted/80">
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <div className="font-mono text-app-primary">{formatDateTimeFr(rec.createdAt)}</div>
                    <div className="text-[11px] text-app-muted-fg">{rec.generatedByName}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-app-primary">{rec.title}</div>
                    <div className="text-[11px] text-app-muted-fg">
                      {PERIODICITY_LABELS[rec.periodicity]} · {rec.periodLabel} · {rec.filtersSummary}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="font-mono font-bold text-app-brand">{rec.format}</span>
                    <span className="block text-[11px] text-app-muted-fg">
                      {rec.dataScope === 'VALIDES_UNIQUEMENT' ? 'Validées uniquement' : 'Soumises + Validées'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="text-app-primary">
                      {rec.projectCount} ouv. · {rec.reportCount} fiches
                    </div>
                    <div className="text-[11px] text-app-muted-fg">
                      TEP {formatPercentFr(rec.averageTep, 1)} · TEF {formatPercentFr(rec.averageTef, 1)}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={downloadingArchiveId !== null}
                      onClick={() => handleRedownload(rec)}
                      className="ui-btn-secondary"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden />
                      <span>
                        {downloadingArchiveId === rec.id ? 'Téléchargement…' : 'Télécharger'}
                      </span>
                    </button>
                  </td>
                </tr>
              ))}
              {generatedReports.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-app-muted-fg">
                    Aucun rapport consolidé archivé pour le moment.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const KpiCell: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="ui-card p-3 shadow-none">
    <div className="ui-kpi-label text-[11px]">{label}</div>
    <div className="text-sm font-bold font-mono text-app-primary mt-1 tabular-nums">{value}</div>
    {sub && <div className="ui-kpi-meta mt-0.5 truncate" title={sub}>{sub}</div>}
  </div>
);

const PeriodSummaryTable: React.FC<{
  title: string;
  emptyLabel: string;
  rows: PeriodSummaryRow[];
  deltaHeader: string;
}> = ({ title, emptyLabel, rows, deltaHeader }) => (
  <div>
    <h4 className="font-bold text-app-primary uppercase text-[11px] tracking-wider mb-2.5">{title}</h4>
    {rows.length === 0 ? (
      <p className="text-app-muted-fg py-3">{emptyLabel}</p>
    ) : (
      <div className="overflow-x-auto border border-app-border rounded-md">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-app-muted border-b border-app-border text-app-secondary text-[11px]">
              <th className="py-2 px-3 font-semibold">Période</th>
              <th className="py-2 px-2.5 font-semibold text-right">Fiches (Val./Soum.)</th>
              <th className="py-2 px-2.5 font-semibold text-right">Ouvrages</th>
              <th className="py-2 px-2.5 font-semibold text-right">Achev./Cours/Arrêt</th>
              <th className="py-2 px-2.5 font-semibold text-right">TEP moy.</th>
              <th className="py-2 px-2.5 font-semibold text-right">TEF moy.</th>
              <th className="py-2 px-2.5 font-semibold text-right">Écart</th>
              <th className="py-2 px-2.5 font-semibold text-right">{deltaHeader} (TEP / TEF)</th>
              <th className="py-2 px-2.5 font-semibold text-right">RT/RP/RD</th>
              <th className="py-2 px-3 font-semibold text-right">Critiques</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-app-border font-mono tabular-nums">
            {rows.map((row) => {
              const dTep = formatDeltaBadge(row.tepDeltaVsPrev);
              const dTef = formatDeltaBadge(row.tefDeltaVsPrev);
              return (
                <tr key={row.periodKey} className="hover:bg-app-muted">
                  <td className="py-2 px-3 font-sans">
                    <div className="font-semibold text-app-primary">{row.label}</div>
                    <div className="text-[11px] font-mono text-app-muted-fg">{row.dateRange}</div>
                  </td>
                  <td className="py-2 px-2.5 text-right whitespace-nowrap">
                    <span className="font-semibold text-app-primary">{row.reportsCount}</span>
                    <span className="text-app-muted-fg ml-1 text-[11px]">
                      ({row.validatedCount}/{row.submittedCount})
                    </span>
                  </td>
                  <td className="py-2 px-2.5 text-right font-semibold">{row.uniqueProjectsCount}</td>
                  <td className="py-2 px-2.5 text-right">
                    {row.completedCount} / {row.inProgressCount} / {row.stoppedCount}
                  </td>
                  <td className="py-2 px-2.5 text-right font-semibold text-app-primary">
                    {formatPercentFr(row.averageTep, 1)}
                  </td>
                  <td className="py-2 px-2.5 text-right">{formatPercentFr(row.averageTef, 1)}</td>
                  <td className="py-2 px-2.5 text-right">{formatSignedGapFr(row.averageGap)}</td>
                  <td className="py-2 px-2.5 text-right whitespace-nowrap text-[11px]">
                    <span className={dTep.toneClass}>{dTep.text}</span>
                    <span className="text-app-border-strong mx-1">/</span>
                    <span className={dTef.toneClass}>{dTef.text}</span>
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    {row.rtOkCount}/{row.rpOkCount}/{row.rdOkCount}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <span className={row.criticalConstraintsCount > 0 ? 'text-red-700 font-bold' : 'text-app-muted-fg'}>
                      {row.criticalConstraintsCount}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
  </div>
);
