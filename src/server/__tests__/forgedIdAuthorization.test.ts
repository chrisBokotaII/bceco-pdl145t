/**
 * Forged-ID / IDOR HTTP authorization tests against the memory demo API.
 * Uses real Express sessions (Bearer tokens) — not mocks of requireAuth.
 */
import assert from 'node:assert/strict';
import { describe, it, before, after } from 'node:test';
import type { Server } from 'node:http';
import { createMemoryDemoApiApp } from '../../../server.ts';

const COORD_EMAIL = 'coordinateur.demo@pd145t.test';
const AGENT1_EMAIL = 'agent1.demo@pd145t.test';
const AGENT2_EMAIL = 'agent2.demo@pd145t.test';
const PASSWORD = 'Demo2026!';

let server: Server;
let baseUrl = '';

async function jsonFetch(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 200) };
  }
  return { status: res.status, body };
}

async function login(email: string): Promise<{ token: string; user: any }> {
  const { status, body } = await jsonFetch('/api/demo/auth/login', {
    method: 'POST',
    body: { email, password: PASSWORD },
  });
  assert.equal(status, 200, `login failed for ${email}: ${JSON.stringify(body)}`);
  assert.ok(body.token);
  assert.ok(body.user?.id);
  return { token: body.token, user: body.user };
}

before(async () => {
  const app = createMemoryDemoApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no listen port');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('forged-ID authorization (memory demo HTTP)', () => {
  it('rejects unauthenticated access to bootstrap', async () => {
    const { status, body } = await jsonFetch('/api/demo/bootstrap');
    assert.equal(status, 401);
    assert.ok(body?.error);
    assert.equal(String(body.error).includes('password'), false);
  });

  it('agent cannot call coordinator-only routes (agents, export, review)', async () => {
    const agent = await login(AGENT1_EMAIL);
    const attempts = [
      jsonFetch('/api/demo/agents', { method: 'POST', token: agent.token, body: { email: 'x@y.z' } }),
      jsonFetch('/api/demo/reporting/export', {
        method: 'POST',
        token: agent.token,
        body: { format: 'CSV', filters: {} },
      }),
      jsonFetch('/api/demo/reports/RPT-FORGED/review', {
        method: 'POST',
        token: agent.token,
        body: { decision: 'VALIDE', comment: 'x' },
      }),
    ];
    const results = await Promise.all(attempts);
    for (const r of results) {
      assert.equal(r.status, 403, JSON.stringify(r.body));
    }
  });

  it('agent cannot forge agentId on report submit', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const boot = await jsonFetch('/api/demo/bootstrap', { token: agent1.token });
    assert.equal(boot.status, 200);
    const project = boot.body.projects?.[0];
    assert.ok(project?.id, 'agent1 needs an assigned project');

    const forged = await jsonFetch('/api/demo/reports', {
      method: 'POST',
      token: agent1.token,
      body: {
        report: {
          id: 'RPT-FORGED-AGENT',
          projectId: project.id,
          agentId: agent2.user.id,
          matrixNumber: project.matrixNumber,
          identification: {
            matrixNumber: project.matrixNumber,
            projectName: project.projectName,
            province: project.province,
            territory: project.territory,
            sectorChiefdom: project.sectorChiefdom,
            locality: project.locality,
            infrastructureType: project.infrastructureType,
            contractor: project.contractor,
            contractStatus: project.contractStatus,
            startDate: project.startDate,
            definitiveReceptionDeadline: project.definitiveReceptionDeadline,
            collectionDate: '2026-11-01',
            periodicity: 'MENSUELLE',
            month: '2026-11',
          },
          progress: {
            workStatus: 'EN_COURS',
            currentTep: 10,
            currentTef: 10,
            tepTefGap: 0,
            baselineTep: project.baselineTep,
            baselineTef: project.baselineTef,
            periodWorksExecuted: 'Travaux test autorisation',
            executionStages: project.latestExecutionStages || [],
            gapJustification: '',
          },
          constraints: {
            hasConstraints: false,
            isCritical: false,
            categories: [],
            technical: '',
            financial: '',
            logistical: '',
            socialEnvironmental: '',
            summary: '',
          },
          impacts: { summary: '', delayDays: 0, costImpact: '', qualityImpact: '' },
          receptions: {
            rt: { status: 'NON_EFFECTUEE', date: null, reserves: '', pvReference: '' },
            rp: { status: 'NON_EFFECTUEE', date: null, reserves: '', pvReference: '' },
            rd: { status: 'NON_EFFECTUEE', date: null, reserves: '', pvReference: '' },
            photos: [],
            attachments: [],
            observation: 'Test IDOR',
          },
          status: 'SOUMIS',
          syncStatus: 'EN_ATTENTE_SYNC',
          version: 1,
          reviews: [],
          potentialDuplicateOf: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
    });
    assert.equal(forged.status, 403);
    assert.match(String(forged.body?.error ?? ''), /agentId|identité|Usurpation/i);
  });

  it('agent cannot submit for an unassigned project id', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const boot2 = await jsonFetch('/api/demo/bootstrap', { token: agent2.token });
    const foreign = (boot2.body.projects as any[]).find(
      (p) => !(p.assignedAgentIds || []).includes(agent1.user.id)
    );
    // Prefer a project that is only on agent2
    const target =
      foreign ??
      (boot2.body.projects as any[]).find((p) => (p.assignedAgentIds || []).includes(agent2.user.id));
    assert.ok(target, 'need a project for agent2');

    // Confirm agent1 bootstrap does not include that project
    const boot1 = await jsonFetch('/api/demo/bootstrap', { token: agent1.token });
    const visible = (boot1.body.projects as any[]).some((p) => p.id === target.id);
    if (visible) {
      // Skip soft: seed may share assignments — try forged unknown project instead
      const unknown = await jsonFetch('/api/demo/reports', {
        method: 'POST',
        token: agent1.token,
        body: {
          report: {
            id: 'RPT-FORGED-PROJ',
            projectId: 'PRJ-DOES-NOT-EXIST',
            agentId: agent1.user.id,
            identification: { collectionDate: '2026-11-01', periodicity: 'MENSUELLE' },
            progress: { workStatus: 'EN_COURS', currentTep: 1, currentTef: 1, tepTefGap: 0, periodWorksExecuted: 'x', executionStages: [] },
            constraints: { hasConstraints: false, isCritical: false, categories: [], summary: '' },
            impacts: { summary: '' },
            receptions: {
              rt: { status: 'NON_EFFECTUEE' },
              rp: { status: 'NON_EFFECTUEE' },
              rd: { status: 'NON_EFFECTUEE' },
              photos: [],
              attachments: [],
              observation: 'x',
            },
            status: 'SOUMIS',
            version: 1,
            reviews: [],
            potentialDuplicateOf: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
      });
      assert.ok([403, 404].includes(unknown.status), `expected 403/404 got ${unknown.status}`);
      return;
    }

    const forged = await jsonFetch('/api/demo/reports', {
      method: 'POST',
      token: agent1.token,
      body: {
        syncFromOffline: false,
        report: {
          id: 'RPT-FORGED-UNASSIGNED',
          projectId: target.id,
          agentId: agent1.user.id,
          identification: {
            matrixNumber: target.matrixNumber,
            projectName: target.projectName,
            province: target.province,
            territory: target.territory,
            sectorChiefdom: target.sectorChiefdom,
            locality: target.locality,
            infrastructureType: target.infrastructureType,
            contractor: target.contractor,
            contractStatus: target.contractStatus,
            startDate: target.startDate,
            definitiveReceptionDeadline: target.definitiveReceptionDeadline,
            collectionDate: '2026-11-01',
            periodicity: 'MENSUELLE',
            month: '2026-11',
          },
          progress: {
            workStatus: 'EN_COURS',
            currentTep: 12,
            currentTef: 10,
            tepTefGap: 2,
            baselineTep: target.baselineTep,
            baselineTef: target.baselineTef,
            periodWorksExecuted: 'Tentative non autorisée',
            executionStages: target.latestExecutionStages || [],
            gapJustification: '',
          },
          constraints: {
            hasConstraints: false,
            isCritical: false,
            categories: [],
            technical: '',
            financial: '',
            logistical: '',
            socialEnvironmental: '',
            summary: '',
          },
          impacts: { summary: '', delayDays: 0, costImpact: '', qualityImpact: '' },
          receptions: {
            rt: { status: 'NON_EFFECTUEE', date: null, reserves: '', pvReference: '' },
            rp: { status: 'NON_EFFECTUEE', date: null, reserves: '', pvReference: '' },
            rd: { status: 'NON_EFFECTUEE', date: null, reserves: '', pvReference: '' },
            photos: [],
            attachments: [],
            observation: 'IDOR unassigned',
          },
          status: 'SOUMIS',
          syncStatus: 'EN_ATTENTE_SYNC',
          version: 1,
          reviews: [],
          potentialDuplicateOf: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
    });
    assert.equal(forged.status, 403);
  });

  it('agent cannot patch another user profile via forged identity (own token only)', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    // Profile endpoint always uses Bearer user — forging body userId must be ignored
    const res = await jsonFetch('/api/demo/account/profile', {
      method: 'PATCH',
      token: agent1.token,
      body: { userId: agent2.user.id, fullName: 'Hacker Name' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.id, agent1.user.id);
    assert.notEqual(res.body.user.id, agent2.user.id);
    // Agent2 name unchanged
    const me2 = await jsonFetch('/api/demo/auth/me', { token: agent2.token });
    assert.notEqual(me2.body.user.fullName, 'Hacker Name');
  });

  it('agent cannot download coordinator export / generated reports', async () => {
    const agent = await login(AGENT1_EMAIL);
    const preview = await jsonFetch('/api/demo/reporting/preview', {
      method: 'POST',
      token: agent.token,
      body: { filters: {} },
    });
    assert.equal(preview.status, 403);
    const dl = await jsonFetch('/api/demo/generated-reports/GEN-FAKE/download', {
      token: agent.token,
    });
    assert.equal(dl.status, 403);
  });

  it('coordinator can access coordinator routes; agent bootstrap is scoped', async () => {
    const coord = await login(COORD_EMAIL);
    const agent = await login(AGENT1_EMAIL);
    const cBoot = await jsonFetch('/api/demo/bootstrap', { token: coord.token });
    const aBoot = await jsonFetch('/api/demo/bootstrap', { token: agent.token });
    assert.equal(cBoot.status, 200);
    assert.equal(aBoot.status, 200);
    assert.ok((cBoot.body.projects?.length ?? 0) > (aBoot.body.projects?.length ?? 0));
    const exportRes = await jsonFetch('/api/demo/reporting/export', {
      method: 'POST',
      token: coord.token,
      body: { format: 'CSV', filters: {} },
    });
    assert.ok([200, 201].includes(exportRes.status), JSON.stringify(exportRes.body)?.slice?.(0, 200));
  });

  it('photo content rejects missing auth and forged photo ids', async () => {
    const anon = await jsonFetch('/api/demo/photos/PHO-DOES-NOT-EXIST/content');
    assert.ok([401, 404].includes(anon.status));
    const agent = await login(AGENT1_EMAIL);
    const other = await jsonFetch('/api/demo/photos/PHO-DOES-NOT-EXIST/content', {
      token: agent.token,
    });
    assert.ok([403, 404].includes(other.status));
  });
});
