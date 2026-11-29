/**
 * Staging E2E against Neon Postgres API (loads .env.local).
 * Verifies login, assignment, report submit, reassignment conflict, review, exports + DB counts.
 *
 * Usage: npx tsx scripts/staging-e2e.mts
 * Requires: APP_ENV=staging, DATABASE_URL pointing at staging branch.
 * Does NOT use production. Does not print secrets.
 */
import { config } from 'dotenv';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';

config({ path: '.env.local', override: true });
config();

const APP_ENV = process.env.APP_ENV || '';
if (APP_ENV === 'production') {
  console.error('Refusing to run staging E2E with APP_ENV=production');
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL required for staging E2E');
  process.exit(2);
}

const { createPostgresApiApp } = await import('../src/server/pgApi.ts');
const { getDb, warmDb } = await import('../src/db/client.ts');
const { mintPhotoAccessToken } = await import('../src/server/photoAccess.ts');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACT_DIR = path.join(__dirname, '..', '.staging-e2e-artifacts');

const PASSWORD = 'Demo2026!';
const COORD = 'coordinateur.demo@pd145t.test';
const AGENT_A = 'agent1.demo@pd145t.test';
const AGENT_B = 'agent2.demo@pd145t.test';

let server: Server;
let baseUrl = '';
const evidence: string[] = [];

function log(step: string, detail: string) {
  const line = `[${new Date().toISOString()}] ${step}: ${detail}`;
  evidence.push(line);
  console.log(line);
}

async function api(
  pathName: string,
  opts: {
    method?: string;
    token?: string;
    body?: unknown;
    retries?: number;
    binary?: boolean;
  } = {}
): Promise<{ status: number; body: any; buffer?: Buffer; headers?: Headers }> {
  const retries = opts.retries ?? 0;
  let last: { status: number; body: any; buffer?: Buffer; headers?: Headers } = {
    status: 0,
    body: null,
  };
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${baseUrl}${pathName}`, {
        method: opts.method ?? (opts.body ? 'POST' : 'GET'),
        headers: {
          'Content-Type': 'application/json',
          ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      if (opts.binary) {
        const ab = await res.arrayBuffer();
        const buffer = Buffer.from(ab);
        last = { status: res.status, body: null, buffer, headers: res.headers };
        if (res.status < 500) return last;
      } else {
        const text = await res.text();
        let body: any = null;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = { raw: text.slice(0, 120) };
        }
        last = { status: res.status, body, headers: res.headers };
        if (res.status < 500) return last;
      }
    } catch (err) {
      last = { status: 0, body: { error: String(err) } };
    }
    if (attempt < retries) {
      await warmDb(2).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }
  return last;
}

function assertExportArtifact(
  format: 'EXCEL' | 'CSV' | 'PDF',
  buffer: Buffer,
  headers: Headers | undefined,
  expectedProvince: string,
  expectedMatrix: string
) {
  assert.ok(buffer.byteLength > 64, `${format}: empty artifact`);
  const fileName = headers?.get('X-Export-Filename') || `${format.toLowerCase()}-export`;
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const outPath = path.join(ARTIFACT_DIR, fileName.replace(/[^\w.\-]+/g, '_'));
  fs.writeFileSync(outPath, buffer);

  if (format === 'EXCEL') {
    // ZIP/OOXML magic
    assert.equal(buffer[0], 0x50, 'xlsx must start with PK');
    assert.equal(buffer[1], 0x4b, 'xlsx must start with PK');
  } else if (format === 'PDF') {
    assert.equal(buffer.subarray(0, 4).toString('ascii'), '%PDF', 'pdf magic');
  } else {
    // CSV UTF-8 BOM + content
    const text = buffer.toString('utf8');
    assert.ok(text.includes('SEP=') || text.includes(';') || text.includes(','), 'csv separators');
    assert.ok(
      text.includes(expectedMatrix) || text.includes(expectedProvince),
      `csv missing project markers (${expectedMatrix} / ${expectedProvince})`
    );
  }
  log(
    `export-artifact-${format}`,
    `bytes=${buffer.byteLength} file=${path.basename(outPath)} mime=${headers?.get('content-type') ?? 'n/a'}`
  );
}

async function login(email: string) {
  const { status, body } = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password: PASSWORD },
  });
  assert.equal(status, 200, `login ${email} → ${status} ${JSON.stringify(body)}`);
  return { token: body.token as string, user: body.user };
}

async function dbCount(table: string): Promise<number> {
  const db = getDb();
  let lastErr: unknown;
  for (let i = 0; i < 5; i++) {
    try {
      const rows = await db.execute(sql.raw(`select count(*)::int as c from ${table}`));
      const row = (rows as any).rows?.[0] ?? (rows as any)[0];
      return Number(row?.c ?? 0);
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 4000 * (i + 1)));
    }
  }
  throw lastErr;
}

function minimalReport(opts: {
  id: string;
  project: any;
  agentId: string;
  agentName: string;
  assignmentId?: string;
}) {
  const p = opts.project;
  const now = new Date().toISOString();
  const baseTep = Number(p.currentTep || 10);
  const tep = Math.min(99, baseTep + 1);
  // Keep |TEP−TEF| ≤ 10 unless we intentionally justify; prefer TEF near TEP for E2E.
  const tef = Math.min(99, Math.max(0, tep - 2));
  return {
    id: opts.id,
    projectId: p.id,
    assignmentId: opts.assignmentId,
    agentId: opts.agentId,
    agentName: opts.agentName,
    matrixNumber: p.matrixNumber,
    periodKey: '2026-11',
    periodicity: 'MENSUEL',
    collectionDate: '2026-11-28',
    currentTep: tep,
    currentTef: tef,
    identification: {
      periodicity: 'MENSUEL',
      weekNumber: '',
      month: '2026-11',
      collectionDate: '2026-11-28',
      matrixNumber: p.matrixNumber,
      province: p.province,
      territory: p.territory,
      sectorChiefdom: p.sectorChiefdom || 'Secteur',
      infrastructureType: p.infrastructureType,
      projectName: p.projectName,
      contractor: p.contractor,
      contractStatus: p.contractStatus,
      startDate: p.startDate,
      definitiveReceptionDeadline: p.definitiveReceptionDeadline,
      locality: p.locality || 'Localité E2E',
      gpsLat: String(p.referenceCoords?.lat ?? '-11.6'),
      gpsLng: String(p.referenceCoords?.lng ?? '27.4'),
    },
    progress: {
      workStatus: 'EN_COURS',
      stoppageDate: '',
      executionStages: p.latestExecutionStages?.length ? p.latestExecutionStages : ['TERRASSEMENT'],
      periodWorksExecuted: 'E2E staging: fondations et élévation maçonnerie contrôlées sur site.',
      skilledWorkersCount: 2,
      laborersCount: 8,
      siteEngineerPresent: true,
      previousTep: baseTep,
      currentTep: tep,
      previousTef: Math.max(0, tep - 3),
      currentTef: tef,
      tepTefGap: tep - tef,
      gapJustification:
        'Justification E2E : décalage de décaissement versus avancement physique observé sur le site.',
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
      generalObservations: 'E2E staging observation — conditions climatiques favorables.',
      guardingStatus: 'OK',
      siteCondition: 'Bon',
      disputes: 'Néant',
      attendanceLevel: 'Satisfaisant',
      photos: [],
      attachments: [],
    },
    signature: {
      agentFullName: opts.agentName,
      agentFunction: 'Agent de terrain',
      agentPhone: '0990000000',
      signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      signedAt: now,
    },
    status: 'SOUMIS',
    syncStatus: 'EN_ATTENTE_SYNC',
    version: 1,
    reviews: [],
    versionHistory: [],
    potentialDuplicateOf: [],
    clientSubmissionId: `e2e-${opts.id}`,
    createdAt: now,
    updatedAt: now,
    isDemoData: false,
  };
}

async function main() {
  const healthApp = createPostgresApiApp();
  await new Promise<void>((resolve) => {
    server = healthApp.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const warmed = await warmDb(6);
    if (!warmed.ok) throw warmed.error;
    log('neon-warm', `attempts=${warmed.attempts} blobConfigured=${Boolean(process.env.BLOB_READ_WRITE_TOKEN)}`);

    const health = await api('/api/health', { retries: 3 });
    assert.equal(health.status, 200);
    assert.equal(health.body.store, 'neon');
    log('health', `env=${health.body.env} store=${health.body.store}`);
    if (health.body.env === 'production') {
      throw new Error('Health reports production — abort');
    }

    const usersBefore = await dbCount('users');
    const projectsBefore = await dbCount('projects');
    log('db-baseline', `users=${usersBefore} projects=${projectsBefore}`);
    assert.ok(usersBefore >= 3, 'need seeded users');
    assert.ok(projectsBefore >= 3, 'need >=3 projects');

    // 1–3 logins
    const coord = await login(COORD);
    log('login-coord', `id=${coord.user.id} role=${coord.user.role}`);
    const agentA = await login(AGENT_A);
    log('login-agentA', `id=${agentA.user.id}`);
    const agentB = await login(AGENT_B);
    log('login-agentB', `id=${agentB.user.id}`);

    const bootA = await api('/api/v1/bootstrap', { token: agentA.token, retries: 3 });
    assert.equal(bootA.status, 200);
    assert.ok(bootA.body.projects?.length >= 1, 'agent A needs assignments');
    const activeAssignments = ((bootA.body.assignments as any[]) || []).filter(
      (a) => a.status === 'ACTIVE' && a.agentId === agentA.user.id
    );
    assert.ok(activeAssignments.length >= 1, 'agent A needs at least one ACTIVE assignment');
    const assignment = activeAssignments[0];
    const project = (bootA.body.projects as any[]).find((p) => p.id === assignment.projectId);
    assert.ok(project, 'assigned project missing from bootstrap');
    log('assign-visible', `project=${project.matrixNumber} assignment=${assignment.id}`);

    // Tiny JPEG for photo upload
    const jpegB64 = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
      0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08,
      0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
      0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20,
      0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27,
      0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
      0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x08, 0xff, 0xc4, 0x00, 0x14,
      0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x7f, 0xff, 0xd9,
    ]).toString('base64');
    const dataUrl = `data:image/jpeg;base64,${jpegB64}`;

    await warmDb(3);
    const photoId = `PHO-E2E-${Date.now().toString(36).toUpperCase()}`;
    const photoUp = await api('/api/v1/uploads/photos', {
      method: 'POST',
      token: agentA.token,
      body: {
        photoId,
        projectId: project.id,
        assignmentId: assignment?.id,
        dataUrl,
        mimeType: 'image/jpeg',
        fileName: 'e2e.jpg',
      },
      retries: 4,
    });
    log('photo-upload', `status=${photoUp.status} access=${photoUp.body?.access ?? 'n/a'} id=${photoUp.body?.photoId ?? 'n/a'}`);
    assert.ok([200, 201].includes(photoUp.status), JSON.stringify(photoUp.body));
    assert.ok(photoUp.body?.remoteUrl, 'remoteUrl required');
    assert.match(String(photoUp.body.remoteUrl), /\/api\/v1\/photos\//);
    assert.equal(String(photoUp.body.remoteUrl).startsWith('data:'), false);
    assert.equal(String(photoUp.body.remoteUrl).includes('blob.vercel-storage.com'), false);
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      assert.equal(photoUp.body?.access, 'private', 'expected private Blob access when token set');
    }

    const reportId = `RPT-E2E-${Date.now().toString(36).toUpperCase()}`;
    const report = minimalReport({
      id: reportId,
      project,
      agentId: agentA.user.id,
      agentName: agentA.user.fullName,
      assignmentId: assignment?.id,
    }) as any;
    if (photoUp.body?.photoId || photoId) {
      report.receptions.photos = [
        {
          id: photoUp.body?.photoId || photoId,
          caption: 'E2E',
          remoteUrl: photoUp.body?.remoteUrl,
          syncState: 'UPLOADED',
          takenAt: new Date().toISOString(),
        },
      ];
    }

    const submit = await api('/api/v1/reports', {
      method: 'POST',
      token: agentA.token,
      body: { report, clientSubmissionId: report.clientSubmissionId },
    });
    log('submit-report', `status=${submit.status} conflict=${submit.body?.conflictDetected}`);
    assert.ok([200, 201].includes(submit.status), JSON.stringify(submit.body)?.slice?.(0, 300));

    const reportsAfterSubmit = await dbCount('field_reports');
    log('db-after-submit', `field_reports=${reportsAfterSubmit}`);

    // Coordinator validates
    const review = await api(`/api/v1/reports/${reportId}/review`, {
      method: 'POST',
      token: coord.token,
      body: { decision: 'VALIDE', comment: 'E2E validation staging' },
    });
    log('validate', `status=${review.status}`);
    assert.equal(review.status, 200);

    // Reassign project A → agent B
    const bootC = await api('/api/v1/bootstrap', { token: coord.token, retries: 3 });
    assert.equal(bootC.status, 200, `coord bootstrap ${bootC.status}`);
    const activeAff = (bootC.body.assignments as any[] | undefined)?.find(
      (a) => a.projectId === project.id && a.status === 'ACTIVE' && a.agentId === agentA.user.id
    );
    assert.ok(activeAff, 'active assignment for agent A');
    const reassign = await api(`/api/v1/assignments/${activeAff.id}/reassign`, {
      method: 'POST',
      token: coord.token,
      body: { targetAgentId: agentB.user.id, notes: 'E2E reassignment drill' },
    });
    log('reassign', `status=${reassign.status}`);
    assert.ok([200, 201].includes(reassign.status), JSON.stringify(reassign.body));

    // Agent A tries offline-style sync after reassignment → conflict or 403
    const staleId = `RPT-E2E-STALE-${Date.now().toString(36).toUpperCase()}`;
    const stale = minimalReport({
      id: staleId,
      project,
      agentId: agentA.user.id,
      agentName: agentA.user.fullName,
      assignmentId: activeAff.id,
    });
    const conflictSubmit = await api('/api/v1/reports', {
      method: 'POST',
      token: agentA.token,
      body: { report: stale, syncFromOffline: true, clientSubmissionId: `e2e-stale-${staleId}` },
    });
    log(
      'post-reassign-submit',
      `status=${conflictSubmit.status} conflict=${conflictSubmit.body?.conflictDetected}`
    );
    assert.equal(conflictSubmit.status, 409, 'expected HTTP 409 after reassignment sync');
    assert.equal(conflictSubmit.body?.conflictDetected, true);

    // Agent B sees assignment
    const bootB = await api('/api/v1/bootstrap', { token: agentB.token });
    const bHas = (bootB.body.projects as any[]).some((p) => p.id === project.id);
    log('agentB-assignment', `hasProject=${bHas}`);
    assert.equal(bHas, true);

    // Keep Neon warm before heavy exports (SELECT-only; no duplicate writes)
    await warmDb(3);
    // Exports (retry — Neon free compute may suspend mid-suite)
    for (const format of ['EXCEL', 'CSV', 'PDF'] as const) {
      const exp = await api('/api/v1/reporting/export', {
        method: 'POST',
        token: coord.token,
        body: {
          format,
          params: {
            province: project.province || '',
            dataScope: 'VALIDES_UNIQUEMENT',
            periodicity: 'MENSUEL',
          },
        },
        retries: 5,
        binary: true,
      });
      log(`export-${format}`, `status=${exp.status} bytes=${exp.buffer?.byteLength ?? 0}`);
      assert.ok([200, 201].includes(exp.status), `${format}: status=${exp.status}`);
      assert.ok(exp.buffer, `${format}: missing body`);
      assertExportArtifact(format, exp.buffer!, exp.headers, project.province || '', project.matrixNumber);
    }

    // Agent cannot export
    const agentExport = await api('/api/v1/reporting/export', {
      method: 'POST',
      token: agentA.token,
      body: { format: 'CSV', filters: {} },
    });
    assert.equal(agentExport.status, 403);
    log('export-agent-denied', '403 OK');

    // Photo unauthenticated denied + signed token checks
    if (photoUp.body?.photoId) {
      const pid = String(photoUp.body.photoId);
      const anon = await api(`/api/v1/photos/${pid}/content`);
      assert.ok([401, 403].includes(anon.status));
      log('photo-anon', `status=${anon.status}`);

      await warmDb(2);
      const okTok = mintPhotoAccessToken(pid, agentA.user.id, 60_000);
      const okGet = await api(`/api/v1/photos/${pid}/content?t=${encodeURIComponent(okTok)}`, {
        binary: true,
        retries: 5,
      });
      assert.equal(okGet.status, 200, 'valid signed token must retrieve photo');
      assert.ok((okGet.buffer?.byteLength ?? 0) > 10, 'photo bytes required');
      log('photo-signed-ok', `status=200 bytes=${okGet.buffer!.byteLength}`);

      await warmDb(3);
      const badTok = mintPhotoAccessToken(pid, agentA.user.id, 60_000).replace(/\.[^.]+$/, '.deadbeef');
      const badGet = await api(`/api/v1/photos/${pid}/content?t=${encodeURIComponent(badTok)}`, {
        retries: 3,
      });
      assert.ok([401, 403].includes(badGet.status), `invalid token → ${badGet.status}`);
      log('photo-signed-invalid', `status=${badGet.status}`);

      const expired = mintPhotoAccessToken(pid, agentA.user.id, -1000);
      const expGet = await api(`/api/v1/photos/${pid}/content?t=${encodeURIComponent(expired)}`, {
        retries: 3,
      });
      assert.ok([401, 403].includes(expGet.status), `expired token → ${expGet.status}`);
      log('photo-signed-expired', `status=${expGet.status}`);

      // Unauthorized agent B without assignment to photo's original project may still have
      // assignment after reassignment — use forged foreign user token bound to wrong user.
      const otherTok = mintPhotoAccessToken(pid, 'USR-DOES-NOT-EXIST', 60_000);
      const otherGet = await api(`/api/v1/photos/${pid}/content?t=${encodeURIComponent(otherTok)}`, {
        retries: 3,
      });
      assert.ok([401, 403].includes(otherGet.status), `foreign user token → ${otherGet.status}`);
      log('photo-signed-foreign-user', `status=${otherGet.status}`);

      // Live private Blob URL: metadata path only via DB; client must never receive raw URL.
      // Prove provider deny by attempting anonymous GET on any vercel blob host if present in DB.
      await warmDb(3);
      const db = getDb();
      const photoRows = await db.execute(
        sql`select blob_url from photos where id = ${pid} limit 1`
      );
      const blobUrl = String(
        (photoRows as any).rows?.[0]?.blob_url ?? (photoRows as any)[0]?.blob_url ?? ''
      );
      if (blobUrl.startsWith('http') && blobUrl.includes('blob.vercel-storage.com')) {
        const direct = await fetch(blobUrl, { method: 'GET' });
        assert.ok(
          [401, 403, 404].includes(direct.status),
          `raw Blob URL must not be anonymously readable (got ${direct.status})`
        );
        log('blob-direct-anon', `status=${direct.status} private=true`);
      } else if (process.env.BLOB_READ_WRITE_TOKEN) {
        assert.ok(
          blobUrl.startsWith('http') || blobUrl.includes('vercel-storage'),
          `expected private blob storage URL in DB, got scheme=${blobUrl.slice(0, 24)}`
        );
      }
    }

    log('RESULT', 'PASS');
    console.log('\n--- E2E EVIDENCE ---');
    for (const line of evidence) console.log(line);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((err) => {
  console.error('STAGING E2E FAIL', err);
  process.exit(1);
});
