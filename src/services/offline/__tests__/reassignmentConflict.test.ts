/**
 * Phase 3 — deterministic offline reassignment conflict.
 */
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { FieldReport, UserProfile } from '../../../types/domain.ts';
import type { DataRepository, SubmitReportResult } from '../../repository/types.ts';
import { offlineStorage } from '../indexedDb.ts';
import { runFullOfflineSynchronization } from '../syncEngine.ts';

const agentA = {
  id: 'USR-A',
  email: 'agent.a@example.test',
  fullName: 'Agent A',
  role: 'AGENT_TERRAIN',
  phone: '',
  functionTitle: 'Agent',
  provinceScope: 'Nord-Kivu',
  isActive: true,
  isDemoData: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as UserProfile;

function minimalReport(overrides: Partial<FieldReport> = {}): FieldReport {
  const now = new Date().toISOString();
  return {
    id: 'RPT-OFFLINE-A1',
    projectId: 'PRJ-1',
    matrixNumber: 'M-001',
    agentId: agentA.id,
    agentName: agentA.fullName,
    assignmentId: 'ASG-OLD',
    status: 'BROUILLON',
    syncStatus: 'EN_ATTENTE_SYNC',
    potentialDuplicateOf: [],
    version: 1,
    periodKey: '2026-11',
    periodicity: 'MENSUEL',
    collectionDate: '2026-11-29',
    currentTep: 40,
    currentTef: 35,
    identification: {
      periodicity: 'MENSUEL',
      weekNumber: '',
      month: '2026-11',
      collectionDate: '2026-11-29',
      matrixNumber: 'M-001',
      province: 'Nord-Kivu',
      territory: 'Goma',
      sectorChiefdom: 'A',
      infrastructureType: 'ECOLE_PRIMAIRE',
      projectName: 'Projet test',
      contractor: 'Entreprise',
      contractStatus: 'CONTRAT_ACTIF',
      startDate: '2025-01-01',
      definitiveReceptionDeadline: '2026-12-31',
      locality: 'Localité',
      gpsLat: '0',
      gpsLng: '0',
    },
    progress: {
      workStatus: 'EN_COURS',
      stoppageDate: '',
      executionStages: [],
      periodWorksExecuted: 'Travaux hors ligne',
      skilledWorkersCount: 1,
      laborersCount: 5,
      siteEngineerPresent: true,
      previousTep: 30,
      currentTep: 40,
      previousTef: 28,
      currentTef: 35,
      tepTefGap: 5,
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
      agentFullName: agentA.fullName,
      agentFunction: 'Agent',
      agentPhone: '',
      signatureDataUrl: '',
      signedAt: now,
    },
    reviews: [],
    versionHistory: [],
    createdAt: now,
    updatedAt: now,
    isDemoData: false,
    clientSubmissionId: 'SUB-STABLE-1',
    ...overrides,
  };
}

function mockRepo(opts: { submitImpl: () => Promise<SubmitReportResult> }): DataRepository {
  return {
    modeLabel: 'mock',
    bootstrap: async () => ({
      users: [],
      projects: [],
      assignments: [],
      reports: [],
      generatedReports: [],
      syncLogs: [],
      auditLogs: [],
    }),
    createAgent: async () => agentA,
    updateAgent: async () => agentA,
    importProjects: async () => [],
    createAssignments: async () => [],
    reassignAssignment: async () => {
      throw new Error('unused');
    },
    endAssignment: async () => {
      throw new Error('unused');
    },
    uploadPhoto: async () => ({
      photoId: 'P1',
      remoteUrl: 'data:image/jpeg;base64,aa',
      uploadedAt: new Date().toISOString(),
      deduplicated: false,
    }),
    submitReport: async () => opts.submitImpl(),
    reviewReport: async () => {
      throw new Error('unused');
    },
    recordGeneratedReport: async () => {
      throw new Error('unused');
    },
    recordSyncLog: async () => ({
      id: 'S1',
      userId: agentA.id,
      syncedCount: 0,
      failedCount: 0,
      conflictCount: 1,
      summary: 'conflict',
      createdAt: new Date().toISOString(),
    }),
    listConversations: async () => [],
    openConversation: async () => {
      throw new Error('unused');
    },
    listMessages: async () => [],
    sendMessage: async () => {
      throw new Error('unused');
    },
    markConversationRead: async () => ({ unreadCount: 0 }),
    getUnreadMessageCount: async () => 0,
    setConversationPresence: async () => undefined,
    getConversationPresence: async () => ({ state: 'idle' as const, updatedAt: null }),
    reactToMessage: async () => ({ ok: true, removed: false, emoji: '👍' }),
    pinMessage: async () => undefined,
    unpinMessage: async () => undefined,
    starMessage: async () => ({ starred: true }),
    editMessage: async () => {
      throw new Error('unused');
    },
    deleteMessage: async () => undefined,
    forwardMessage: async () => {
      throw new Error('unused');
    },
    listStarredMessages: async () => [],
    searchMessages: async () => ({ messages: [], nextBefore: null }),
    acknowledgeMessage: async () => undefined,
    markConversationUnread: async () => undefined,
    clearConversationForMe: async () => undefined,
    upsertMessagingPublicKey: async () => undefined,
    getMessagingPublicKey: async () => null,
    listConversationKeyWraps: async () => [],
    putConversationKeyWraps: async () => undefined,
  };
}

describe('offline reassignment conflict', () => {
  beforeEach(async () => {
    const queue = await offlineStorage.getSyncQueue(agentA.id);
    for (const item of queue) {
      await offlineStorage.removeSyncQueueItem(item.id);
    }
  });

  afterEach(async () => {
    const queue = await offlineStorage.getSyncQueue(agentA.id);
    for (const item of queue) {
      await offlineStorage.removeSyncQueueItem(item.id);
    }
  });

  it('preserves queue and does not accept submit after assignment lost (409-style)', async () => {
    const report = minimalReport();
    await offlineStorage.enqueueReportForSync(report, {
      clientSubmissionId: 'SUB-STABLE-1',
    });

    let submitCalls = 0;
    const repo = mockRepo({
      submitImpl: async () => {
        submitCalls += 1;
        throw new Error(
          'Affectation inactive ou réassignée sur le serveur. La fiche locale est conservée — contactez le Coordonnateur. (409)'
        );
      },
    });

    const summary = await runFullOfflineSynchronization(agentA, repo);
    assert.equal(summary.synced, 0);
    assert.equal(summary.conflicts >= 1, true);
    assert.equal(submitCalls, 1);

    const remaining = await offlineStorage.getSyncQueue(agentA.id);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0]?.id, report.id);
    assert.equal(remaining[0]?.conflictDetected, true);
    assert.equal(remaining[0]?.clientSubmissionId, 'SUB-STABLE-1');
    assert.match(String(remaining[0]?.conflictReason || remaining[0]?.lastError || ''), /affectation|conserv/i);
  });

  it('idempotent replay does not duplicate when server already has submission', async () => {
    const report = minimalReport({ status: 'SOUMIS', syncStatus: 'EN_ATTENTE_SYNC' });
    await offlineStorage.enqueueReportForSync(report, {
      clientSubmissionId: 'SUB-STABLE-1',
    });

    let submitCalls = 0;
    const repo = mockRepo({
      submitImpl: async () => {
        submitCalls += 1;
        return {
          report: { ...report, status: 'SOUMIS', syncStatus: 'SYNCHRONISE' },
          conflictDetected: false,
          duplicates: [],
          idempotentReplay: true,
        };
      },
    });

    const summary = await runFullOfflineSynchronization(agentA, repo);
    assert.equal(summary.synced, 1);
    assert.equal(summary.idempotentReplays, 1);
    assert.equal(submitCalls, 1);
    const remaining = await offlineStorage.getSyncQueue(agentA.id);
    assert.equal(remaining.length, 0);
  });
});
