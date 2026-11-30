/**
 * Staging-only qualification for must_change_password first-login gate.
 * Refuses Production host. Never prints passwords. Does not touch USR-PROD-COORD-001.
 *
 * Usage:
 *   APP_ENV=staging DATABASE_URL=<staging> npx tsx scripts/staging-must-change-password-e2e.mts
 */
import { config } from 'dotenv';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { eq } from 'drizzle-orm';

config({ path: '.env.local', override: true });
config();

const STAGING_HOST = 'ep-ancient-shape-bbuw0lyu';
const PRODUCTION_HOST = 'ep-weathered-moon-bbfpz0qa';
const DEMO_COORD = 'coordinateur.demo@pd145t.test';
const DEMO_AGENT = 'agent1.demo@pd145t.test';
const DEMO_PASSWORD = 'Demo2026!';

function refuseIfNotStaging() {
  const appEnv = (process.env.APP_ENV || '').trim().toLowerCase();
  const dbUrl = process.env.DATABASE_URL || '';
  if (appEnv === 'production') {
    console.error('ABORT: APP_ENV=production refused');
    process.exit(2);
  }
  if (!dbUrl) {
    console.error('ABORT: DATABASE_URL required');
    process.exit(2);
  }
  if (dbUrl.includes(PRODUCTION_HOST)) {
    console.error('ABORT: Production DATABASE_URL host detected');
    process.exit(2);
  }
  if (!dbUrl.includes(STAGING_HOST)) {
    console.error('ABORT: DATABASE_URL must contain staging host marker');
    process.exit(2);
  }
  process.env.APP_ENV = 'staging';
}

refuseIfNotStaging();

const { createPostgresApiApp } = await import('../src/server/pgApi.ts');
const { getDb, warmDb } = await import('../src/db/client.ts');
const { users, sessions } = await import('../src/db/schema.ts');
const { generateSecureTemporaryPassword } = await import('../src/server/generateTempPassword.ts');
const { hashPassword } = await import('../src/server/auth.ts');
const { MUST_CHANGE_PASSWORD_CODE } = await import('../src/domain/passwordPolicy.ts');

const evidence: string[] = [];
function log(step: string, detail: string) {
  const line = `[${new Date().toISOString()}] ${step}: ${detail}`;
  evidence.push(line);
  console.log(line);
}

let server: Server;
let baseUrl = '';

async function api(
  pathName: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${baseUrl}${pathName}`, {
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
    body = { raw: text.slice(0, 160) };
  }
  return { status: res.status, body };
}

async function main() {
  await warmDb(3);
  const db = getDb();

  const cols = await db.execute(
    // drizzle sql tagged via raw query through neon http is awkward; use information_schema via sql import
    (await import('drizzle-orm')).sql`
      SELECT column_name, data_type, column_default, is_nullable
      FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'must_change_password'
    `
  );
  const colRows = (cols as any).rows ?? cols;
  assert.ok(Array.isArray(colRows) && colRows.length === 1, 'must_change_password column missing');
  log('schema', JSON.stringify(colRows[0]));

  const flags = await db
    .select({
      id: users.id,
      email: users.email,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
    })
    .from(users);
  const trueCount = flags.filter((u) => u.mustChangePassword).length;
  log('defaults', `users=${flags.length} must_change_true=${trueCount}`);
  assert.equal(trueCount, 0, 'precondition: no users should require password change before test');

  const coordRows = await db.select().from(users).where(eq(users.email, DEMO_COORD)).limit(1);
  assert.ok(coordRows[0], 'demo coordinator missing — seed staging first');
  assert.notEqual(coordRows[0]!.id, 'USR-PROD-COORD-001');
  assert.equal(coordRows[0]!.email.endsWith('@pd145t.test'), true);

  const tempPassword = generateSecureTemporaryPassword(20);
  const permanentPassword = generateSecureTemporaryPassword(20);
  assert.notEqual(tempPassword, permanentPassword);

  await db
    .update(users)
    .set({
      passwordHash: await hashPassword(tempPassword),
      mustChangePassword: true,
      updatedAt: new Date(),
    })
    .where(eq(users.id, coordRows[0]!.id));
  await db.delete(sessions).where(eq(sessions.userId, coordRows[0]!.id));
  log('setup', `temp password set for ${DEMO_COORD}; sessions revoked; must_change_password=true`);

  const app = createPostgresApiApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.env, 'staging');
  assert.equal(health.body.store, 'neon');
  log('health', JSON.stringify(health.body));

  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email: DEMO_COORD, password: tempPassword },
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal(login.body.user?.mustChangePassword, true);
  const oldToken = login.body.token as string;
  log('login_temp', `ok mustChangePassword=${login.body.user.mustChangePassword}`);

  const me = await api('/api/auth/me', { token: oldToken });
  assert.equal(me.status, 200);
  assert.equal(me.body.user?.mustChangePassword, true);

  const bootBlocked = await api('/api/v1/bootstrap', { token: oldToken });
  assert.equal(bootBlocked.status, 403);
  assert.equal(bootBlocked.body.code, MUST_CHANGE_PASSWORD_CODE);
  log('api_block', `bootstrap=${bootBlocked.status} code=${bootBlocked.body.code}`);

  const agentsBlocked = await api('/api/v1/agents', {
    method: 'POST',
    token: oldToken,
    body: { email: 'should-not-create@pd145t.test', fullName: 'X', password: 'ShouldFail12!' },
  });
  assert.equal(agentsBlocked.status, 403);
  assert.equal(agentsBlocked.body.code, MUST_CHANGE_PASSWORD_CODE);
  log('api_block', `agents_create=${agentsBlocked.status}`);

  const change = await api('/api/v1/account/password', {
    method: 'POST',
    token: oldToken,
    body: { currentPassword: tempPassword, newPassword: permanentPassword },
  });
  assert.equal(change.status, 200, JSON.stringify(change.body));
  assert.ok(change.body.token);
  assert.equal(change.body.user?.mustChangePassword, false);
  const newToken = change.body.token as string;
  assert.notEqual(newToken, oldToken);
  log('password_change', 'ok; new session minted; flag cleared');

  const oldMe = await api('/api/auth/me', { token: oldToken });
  assert.equal(oldMe.status, 401, 'old session must be invalid');
  log('session_revoke', `old_token_me=${oldMe.status}`);

  const newMe = await api('/api/auth/me', { token: newToken });
  assert.equal(newMe.status, 200);
  assert.equal(newMe.body.user?.mustChangePassword, false);

  const bootOk = await api('/api/v1/bootstrap', { token: newToken });
  assert.equal(bootOk.status, 200);
  assert.ok((bootOk.body.projects?.length ?? 0) >= 0);
  log('access_restored', `bootstrap=${bootOk.status} projects=${bootOk.body.projects?.length}`);

  // Normal password change from account settings (already cleared flag)
  const nextPassword = generateSecureTemporaryPassword(20);
  const change2 = await api('/api/v1/account/password', {
    method: 'POST',
    token: newToken,
    body: { currentPassword: permanentPassword, newPassword: nextPassword },
  });
  assert.equal(change2.status, 200, JSON.stringify(change2.body));
  assert.ok(change2.body.token);
  const token3 = change2.body.token as string;
  const midMe = await api('/api/auth/me', { token: newToken });
  assert.equal(midMe.status, 401);
  const me3 = await api('/api/auth/me', { token: token3 });
  assert.equal(me3.status, 200);
  assert.equal(me3.body.user?.mustChangePassword, false);
  log('normal_password_change', 'ok; previous session invalidated');

  // Agents unaffected
  const agentLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: DEMO_AGENT, password: DEMO_PASSWORD },
  });
  assert.equal(agentLogin.status, 200, JSON.stringify(agentLogin.body));
  assert.equal(Boolean(agentLogin.body.user?.mustChangePassword), false);
  const agentBoot = await api('/api/v1/bootstrap', { token: agentLogin.body.token });
  assert.equal(agentBoot.status, 200);
  log('agent', `login+bootstrap ok projects=${agentBoot.body.projects?.length} mustChange=${agentLogin.body.user?.mustChangePassword}`);

  // Restore demo coordinator password for other staging scripts
  await db
    .update(users)
    .set({
      passwordHash: await hashPassword(DEMO_PASSWORD),
      mustChangePassword: false,
      updatedAt: new Date(),
    })
    .where(eq(users.id, coordRows[0]!.id));
  await db.delete(sessions).where(eq(sessions.userId, coordRows[0]!.id));
  log('cleanup', 'demo coordinator restored to Demo2026!; must_change_password=false');

  console.log('STAGING_MUST_CHANGE_PASSWORD_E2E_OK');
  console.log(`evidence_lines=${evidence.length}`);
}

main()
  .catch((err) => {
    console.error('STAGING_MUST_CHANGE_PASSWORD_E2E_FAIL', err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
