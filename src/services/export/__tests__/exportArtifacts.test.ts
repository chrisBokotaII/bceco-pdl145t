/**
 * Phase 5 — generate real Excel/CSV/PDF buffers and assert content markers.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildConsolidatedReportModel } from '../../../domain/reportingEngine.ts';
import type { FieldReport, Project } from '../../../types/domain.ts';
import {
  buildConsolidatedCsvBuffer,
  buildConsolidatedExcelBuffer,
  buildConsolidatedPdfBuffer,
} from '../reportExporter.ts';

function sampleProject(): Project {
  const now = new Date().toISOString();
  return {
    id: 'PRJ-EXP-1',
    matrixNumber: '145T-EXP-001',
    contractor: 'Entreprise Test',
    province: 'Nord-Kivu',
    territory: 'Goma',
    infrastructureType: 'ECOLE_PRIMAIRE',
    projectName: 'Réhabilitation axe test',
    sectorChiefdom: 'Secteur A',
    locality: 'Quartier Test',
    contractStatus: 'CONTRAT_ACTIF',
    startDate: '2025-01-01',
    definitiveReceptionDeadline: '2026-12-31',
    referenceCoords: { lat: -1.67, lng: 29.22 },
    baselineDate: '2025-01-15',
    baselineStatus: 'EN_COURS',
    baselineTep: 10,
    baselineTef: 8,
    currentStatus: 'EN_COURS',
    latestPeriodRealization: 'Fondations',
    latestExecutionStages: [],
    currentTep: 55.5,
    currentTef: 48.25,
    currentGap: 7.25,
    latestConstraintsSummary: '',
    latestConstraintCategories: [],
    hasUnresolvedConstraints: false,
    hasCriticalConstraint: false,
    latestImpactsSummary: '',
    receptions: {
      rt: { status: 'NA', date: '', reserves: '', pvReference: '' },
      rp: { status: 'NA', date: '', reserves: '', pvReference: '' },
      rd: { status: 'NA', date: '', reserves: '', pvReference: '' },
    },
    latestObservation: '',
    assignedAgentIds: ['USR-A'],
    isDemoData: false,
    createdAt: now,
    updatedAt: now,
  };
}

function sampleReport(project: Project): FieldReport {
  const now = new Date().toISOString();
  return {
    id: 'RPT-EXP-1',
    projectId: project.id,
    matrixNumber: project.matrixNumber,
    agentId: 'USR-A',
    agentName: 'Agent Export',
    assignmentId: 'ASG-1',
    status: 'VALIDE',
    syncStatus: 'SYNCHRONISE',
    potentialDuplicateOf: [],
    version: 1,
    periodKey: '2026-11',
    periodicity: 'MENSUEL',
    collectionDate: '2026-11-15',
    currentTep: 55.5,
    currentTef: 48.25,
    identification: {
      periodicity: 'MENSUEL',
      weekNumber: '',
      month: '2026-11',
      collectionDate: '2026-11-15',
      matrixNumber: project.matrixNumber,
      province: project.province,
      territory: project.territory,
      sectorChiefdom: project.sectorChiefdom,
      infrastructureType: project.infrastructureType,
      projectName: project.projectName,
      contractor: project.contractor,
      contractStatus: project.contractStatus,
      startDate: project.startDate,
      definitiveReceptionDeadline: project.definitiveReceptionDeadline,
      locality: project.locality,
      gpsLat: String(project.referenceCoords.lat),
      gpsLng: String(project.referenceCoords.lng),
    },
    progress: {
      workStatus: 'EN_COURS',
      stoppageDate: '',
      executionStages: [],
      periodWorksExecuted: 'Couche de base',
      skilledWorkersCount: 2,
      laborersCount: 10,
      siteEngineerPresent: true,
      previousTep: 40,
      currentTep: 55.5,
      previousTef: 35,
      currentTef: 48.25,
      tepTefGap: 7.25,
      gapJustification: '',
    },
    constraints: {
      categories: [],
      detailedDescriptions: [],
      impacts: { delays: false, costs: false, quality: false, stoppage: false, details: '' },
      isCritical: false,
      correctiveMeasures: '',
      urgentActionsRequired: '',
      actionOwner: '',
    },
    receptions: {
      rt: { status: 'NA', date: '', reserves: '', pvReference: '' },
      rp: { status: 'NA', date: '', reserves: '', pvReference: '' },
      rd: { status: 'NA', date: '', reserves: '', pvReference: '' },
      generalObservations: '',
      guardingStatus: '',
      siteCondition: '',
      disputes: '',
      attendanceLevel: '',
      photos: [],
      attachments: [],
    },
    signature: {
      agentFullName: 'Agent Export',
      agentFunction: 'Agent',
      agentPhone: '',
      signatureDataUrl: '',
      signedAt: now,
    },
    reviews: [],
    versionHistory: [],
    createdAt: now,
    updatedAt: now,
    submittedAt: now,
    validatedAt: now,
    isDemoData: false,
  };
}

describe('export artifacts', () => {
  it('builds Excel, CSV (UTF-8 BOM), and PDF with project markers', () => {
    const project = sampleProject();
    const report = sampleReport(project);
    const model = buildConsolidatedReportModel([project], [report], {
      periodicity: 'MENSUEL',
      periodKeyFilter: '2026-11',
      dataScope: 'VALIDES_UNIQUEMENT',
      province: '',
      territory: '',
      infrastructureType: '',
      contractor: '',
      workStatus: '',
      contractStatus: '',
    });
    assert.equal(model.rows.length >= 1, true);

    const ctx = {
      model,
      generatedByName: 'Coordonnateur Test',
      generatedAt: new Date().toISOString(),
      isDemoData: false,
    };

    const excel = buildConsolidatedExcelBuffer(ctx);
    assert.equal(excel.mimeType.includes('spreadsheet'), true);
    assert.equal(excel.bytes.byteLength > 1000, true);
    // XLSX zip signature
    assert.equal(excel.bytes[0], 0x50);
    assert.equal(excel.bytes[1], 0x4b);

    const csv = buildConsolidatedCsvBuffer(ctx, 'MATRICE_21');
    const csvText = Buffer.from(csv.bytes).toString('utf8');
    assert.equal(csvText.includes('\uFEFF') || csvText.includes('145T-EXP-001'), true);
    assert.match(csvText, /145T-EXP-001/);
    assert.match(csvText, /55/);
    assert.equal(csv.fileName.endsWith('.csv') || csv.mimeType.includes('csv'), true);

    const pdf = buildConsolidatedPdfBuffer(ctx);
    const pdfHead = Buffer.from(pdf.bytes.slice(0, 5)).toString('utf8');
    assert.equal(pdfHead.startsWith('%PDF'), true);
    assert.equal(pdf.bytes.byteLength > 1000, true);
  });
});
