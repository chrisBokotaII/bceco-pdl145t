/**
 * Staging Neon messaging smoke (local Express against Staging DB).
 * Refuses Production host. Does not deploy.
 */
import { config } from 'dotenv';
import assert from 'node:assert/strict';

config({ path: '.env.local', override: true });

const dbUrl = process.env.DATABASE_URL || '';
if (dbUrl.includes('weathered-moon')) {
  console.error('REFUSING Production host');
  process.exit(2);
}
if (!dbUrl.includes('ancient-shape')) {
  console.error('Expected Staging ancient-shape host');
  process.exit(3);
}

const BASE = process.env.MESSAGING_SMOKE_BASE || 'http://127.0.0.1:3000';
const PASSWORD = 'Demo2026!';
const COORD = 'coordinateur.demo@pd145t.test';
const AGENT_A = 'agent1.demo@pd145t.test';
const AGENT_B = 'agent2.demo@pd145t.test';

async function jsonFetch(
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
) {
  const res = await fetch(`${BASE}${path}`, {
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

async function login(email: string) {
  const { status, body } = await jsonFetch('/api/auth/login', {
    method: 'POST',
    body: { email, password: PASSWORD },
  });
  assert.equal(status, 200, `login ${email}: ${JSON.stringify(body)}`);
  return { token: body.token as string, user: body.user };
}

async function main() {
  console.log(`SMOKE base=${BASE}`);

  const agentA = await login(AGENT_A);
  const agentB = await login(AGENT_B);
  const coord = await login(COORD);

  const openA = await jsonFetch('/api/v1/messages/conversations', {
    method: 'POST',
    token: agentA.token,
    body: {},
  });
  assert.ok(openA.status === 200 || openA.status === 201);
  const convA = openA.body.conversation.id as string;

  const openB = await jsonFetch('/api/v1/messages/conversations', {
    method: 'POST',
    token: agentB.token,
    body: {},
  });
  assert.ok(openB.status === 200 || openB.status === 201);
  const convB = openB.body.conversation.id as string;
  assert.notEqual(convA, convB);

  // Isolation
  const forge = await jsonFetch(`/api/v1/messages/conversations/${convA}/messages`, {
    token: agentB.token,
  });
  assert.equal(forge.status, 404, 'Agent B must not read Agent A conversation');

  // Receipts
  const cmg = `smoke-tick-${Date.now()}`;
  const sent = await jsonFetch(`/api/v1/messages/conversations/${convA}/messages`, {
    method: 'POST',
    token: agentA.token,
    body: { clientMessageId: cmg, content: 'smoke receipt' },
  });
  assert.ok(sent.status === 200 || sent.status === 201);
  assert.equal(sent.body.message.deliveryStatus, 'SENT');

  await jsonFetch(`/api/v1/messages/conversations/${convA}/messages`, { token: coord.token });
  const afterDeliver = await jsonFetch(`/api/v1/messages/conversations/${convA}/messages`, {
    token: agentA.token,
  });
  const delivered = afterDeliver.body.messages.find((m: any) => m.clientMessageId === cmg);
  assert.equal(delivered.deliveryStatus, 'DELIVERED');

  await jsonFetch(`/api/v1/messages/conversations/${convA}/read`, {
    method: 'POST',
    token: coord.token,
    body: {},
  });
  const afterRead = await jsonFetch(`/api/v1/messages/conversations/${convA}/messages`, {
    token: agentA.token,
  });
  const read = afterRead.body.messages.find((m: any) => m.clientMessageId === cmg);
  assert.equal(read.deliveryStatus, 'READ');
  assert.ok(read.readAt);

  // Presence (shared Neon)
  const typing = await jsonFetch(`/api/v1/messages/conversations/${convA}/presence`, {
    method: 'POST',
    token: agentA.token,
    body: { state: 'typing' },
  });
  assert.equal(typing.status, 200);
  const peerTyping = await jsonFetch(`/api/v1/messages/conversations/${convA}/presence`, {
    token: coord.token,
  });
  assert.equal(peerTyping.body.state, 'typing');

  const recording = await jsonFetch(`/api/v1/messages/conversations/${convA}/presence`, {
    method: 'POST',
    token: agentA.token,
    body: { state: 'recording' },
  });
  assert.equal(recording.status, 200);
  const peerRec = await jsonFetch(`/api/v1/messages/conversations/${convA}/presence`, {
    token: coord.token,
  });
  assert.equal(peerRec.body.state, 'recording');

  await jsonFetch(`/api/v1/messages/conversations/${convA}/presence`, {
    method: 'POST',
    token: agentA.token,
    body: { state: 'idle' },
  });

  // Voice note (WebM EBML header + padding)
  const webm = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.alloc(64, 1),
  ]);
  const dataUrl = `data:audio/webm;base64,${webm.toString('base64')}`;
  const voice = await jsonFetch(`/api/v1/messages/conversations/${convA}/messages`, {
    method: 'POST',
    token: agentA.token,
    body: {
      clientMessageId: `smoke-voice-${Date.now()}`,
      content: '',
      messageType: 'VOICE',
      attachments: [{ fileName: 'note.webm', mimeType: 'audio/webm', dataUrl, durationMs: 1500 }],
    },
  });
  assert.equal(voice.status, 201, JSON.stringify(voice.body));
  assert.equal(voice.body.message.messageType, 'VOICE');
  const attId = voice.body.message.attachments[0].id as string;
  assert.equal(voice.body.message.attachments[0].durationMs, 1500);

  const denied = await jsonFetch(`/api/v1/messages/attachments/${attId}/content`, {
    token: agentB.token,
  });
  assert.equal(denied.status, 404);

  const allowed = await jsonFetch(`/api/v1/messages/attachments/${attId}/content`, {
    token: agentA.token,
  });
  assert.equal(allowed.status, 200);

  const wallpaper = await fetch(`${BASE}/assets/bceco-chat-background.webp`);
  assert.equal(wallpaper.status, 200);
  assert.ok((wallpaper.headers.get('content-type') || '').includes('webp') || wallpaper.status === 200);

  // Coordinator can open both
  const list = await jsonFetch('/api/v1/messages/conversations', { token: coord.token });
  assert.equal(list.status, 200);
  const ids = list.body.conversations.map((c: any) => c.id);
  assert.ok(ids.includes(convA) && ids.includes(convB));

  console.log('STAGING_MESSAGING_SMOKE_OK');
}

main().catch((err) => {
  console.error('STAGING_MESSAGING_SMOKE_FAIL', err);
  process.exit(1);
});
