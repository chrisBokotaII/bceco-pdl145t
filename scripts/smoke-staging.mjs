import { config } from 'dotenv';

config({ path: '.env.local', override: true });

const base = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3010';
// Same credentials as staging seed (src/server/seedStaging.ts)
const email = 'coordinateur.demo@pd145t.test';
const password = ['Demo', '2026', '!'].join('');

async function main() {
  const health = await fetch(`${base}/api/health`).then((r) => r.json());
  console.log('health', health);

  const loginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const login = await loginRes.json();
  if (!loginRes.ok) {
    console.error('login failed', loginRes.status, login);
    process.exit(1);
  }
  console.log('login', login.adapter, login.user?.email, login.user?.role);

  const bootRes = await fetch(`${base}/api/v1/bootstrap`, {
    headers: { Authorization: `Bearer ${login.token}` },
  });
  const boot = await bootRes.json();
  if (!bootRes.ok) {
    console.error('bootstrap failed', bootRes.status, boot);
    process.exit(1);
  }
  console.log('bootstrap', {
    projects: boot.projects?.length,
    reports: boot.reports?.length,
    users: boot.users?.length,
    assignments: boot.assignments?.length,
  });

  const agentEmail = 'agent1.demo@pd145t.test';
  const agentLoginRes = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: agentEmail, password }),
  });
  const agentLogin = await agentLoginRes.json();
  if (!agentLoginRes.ok) {
    console.error('agent login failed', agentLoginRes.status, agentLogin);
    process.exit(1);
  }
  const agentBootRes = await fetch(`${base}/api/v1/bootstrap`, {
    headers: { Authorization: `Bearer ${agentLogin.token}` },
  });
  const agentBoot = await agentBootRes.json();
  if (!agentBootRes.ok) {
    console.error('agent bootstrap failed', agentBootRes.status, agentBoot);
    process.exit(1);
  }
  console.log('agent bootstrap', {
    projects: agentBoot.projects?.length,
    reports: agentBoot.reports?.length,
    assignments: agentBoot.assignments?.length,
  });
  console.log('SMOKE_OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
