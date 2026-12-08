/**
 * Agent ↔ Coordinator messaging authorization & integrity tests (memory demo API).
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

describe('messaging authorization & integrity', () => {
  it('Test A — Agent A cannot access Agent B conversation or messages', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const coord = await login(COORD_EMAIL);

    const open1 = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    assert.ok(open1.status === 200 || open1.status === 201);
    const conv1 = open1.body.conversation.id;

    const send1 = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: `cmg-a1-${Date.now()}`, content: 'Bonjour coordinateur' },
    });
    assert.ok(send1.status === 200 || send1.status === 201);

    const open2 = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent2.token,
      body: {},
    });
    assert.ok(open2.status === 200 || open2.status === 201);
    assert.notEqual(open2.body.conversation.id, conv1);

    const forgeRead = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      token: agent2.token,
    });
    assert.equal(forgeRead.status, 404);

    const forgeSend = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      method: 'POST',
      token: agent2.token,
      body: { clientMessageId: 'cmg-a2-forge', content: 'intrusion' },
    });
    assert.equal(forgeSend.status, 404);

    // Agent cannot open a conversation as another agent
    const forgeOpen = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: { agentId: agent2.user.id },
    });
    assert.equal(forgeOpen.status, 403);

    void coord;
  });

  it('Test B — Coordinator can list, initiate, and reply', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const coord = await login(COORD_EMAIL);

    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: coord.token,
      body: { agentId: agent1.user.id },
    });
    assert.ok(open.status === 200 || open.status === 201);
    const convId = open.body.conversation.id;
    assert.equal(open.body.conversation.agentId, agent1.user.id);
    assert.equal(open.body.conversation.coordinatorId, coord.user.id);

    const reply = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: coord.token,
      body: { clientMessageId: `cmg-coord-${Date.now()}`, content: 'Bien reçu, merci.' },
    });
    assert.ok(reply.status === 200 || reply.status === 201);
    assert.equal(reply.body.message.senderRole, 'COORDINATEUR');

    const list = await jsonFetch('/api/demo/messages/conversations', { token: coord.token });
    assert.equal(list.status, 200);
    assert.ok(list.body.conversations.some((c: any) => c.id === convId));
  });

  it('Test C — Conversation is always one Agent + one Coordinator (no agent-to-agent)', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    assert.ok(open.status === 200 || open.status === 201);
    assert.equal(open.body.conversation.agentId, agent1.user.id);
    assert.ok(open.body.conversation.coordinatorId);
    assert.notEqual(open.body.conversation.agentId, open.body.conversation.coordinatorId);
  });

  it('Test D — Idempotent clientMessageId prevents duplicates; order preserved', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    const dup1 = `cmg-dup-1-${Date.now()}`;
    const dup2 = `cmg-dup-2-${Date.now()}`;
    const first = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: dup1, content: 'Premier' },
    });
    assert.ok(first.status === 200 || first.status === 201);
    assert.equal(first.body.idempotentReplay, false);

    const replay = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: dup1, content: 'Premier' },
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.idempotentReplay, true);
    assert.equal(replay.body.message.id, first.body.message.id);

    await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: dup2, content: 'Second' },
    });

    const hist = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: agent1.token,
    });
    assert.equal(hist.status, 200);
    const texts = hist.body.messages.map((m: any) => m.content);
    const i1 = texts.lastIndexOf('Premier');
    const i2 = texts.lastIndexOf('Second');
    assert.ok(i1 >= 0 && i2 > i1);
    assert.equal(hist.body.messages.filter((m: any) => m.clientMessageId === dup1).length, 1);
  });

  it('Test E — Unread count and read status', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const coord = await login(COORD_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: `cmg-unread-${Date.now()}`, content: 'Pour lecture' },
    });

    const unreadBefore = await jsonFetch('/api/demo/messages/unread-count', { token: coord.token });
    assert.equal(unreadBefore.status, 200);
    assert.ok(unreadBefore.body.unreadCount >= 1);

    const mark = await jsonFetch(`/api/demo/messages/conversations/${convId}/read`, {
      method: 'POST',
      token: coord.token,
      body: {},
    });
    assert.equal(mark.status, 200);
    assert.equal(mark.body.unreadCount, 0);

    const unreadAfter = await jsonFetch('/api/demo/messages/unread-count', { token: coord.token });
    assert.ok(unreadAfter.body.unreadCount >= 0);
  });

  it('Test B2 — Coordinator cannot access another coordinator conversation by forged id', async () => {
    // Single demo coordinator: agent opens with that coordinator; forged unknown id → 404
    const agent1 = await login(AGENT1_EMAIL);
    const coord = await login(COORD_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    assert.ok(open.status === 200 || open.status === 201);
    const missing = await jsonFetch('/api/demo/messages/conversations/THR-DOES-NOT-EXIST/messages', {
      token: coord.token,
    });
    assert.equal(missing.status, 404);
  });

  it('Test F — Client-supplied senderId/senderRole cannot override session', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    const forged = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: {
        clientMessageId: `cmg-forge-sender-${Date.now()}`,
        content: 'Tentative usurpation',
        senderId: agent2.user.id,
        senderRole: 'COORDINATEUR',
      },
    });
    assert.equal(forged.status, 201);
    assert.equal(forged.body.message.senderId, agent1.user.id);
    assert.equal(forged.body.message.senderRole, 'AGENT_TERRAIN');
    assert.notEqual(forged.body.message.senderId, agent2.user.id);
    assert.notEqual(forged.body.message.senderRole, 'COORDINATEUR');
  });

  it('Test H — Delivery ticks: SENT until recipient sync, then DELIVERED, READ only after mark-read', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const coord = await login(COORD_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;
    const cmg = `cmg-ticks-${Date.now()}`;

    const sent = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: cmg, content: 'Statut ticks' },
    });
    assert.ok(sent.status === 200 || sent.status === 201);
    assert.equal(sent.body.message.deliveryStatus, 'SENT');
    assert.equal(sent.body.message.readAt, null);

    // Sender polling must NOT fabricate DELIVERED
    const senderHist = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: agent1.token,
    });
    const own = senderHist.body.messages.find((m: any) => m.clientMessageId === cmg);
    assert.equal(own.deliveryStatus, 'SENT');

    // Recipient device sync acknowledgement
    const recipHist = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: coord.token,
    });
    assert.equal(recipHist.status, 200);

    const afterDeliver = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: agent1.token,
    });
    const delivered = afterDeliver.body.messages.find((m: any) => m.clientMessageId === cmg);
    assert.equal(delivered.deliveryStatus, 'DELIVERED');
    assert.ok(delivered.deliveredAt);

    await jsonFetch(`/api/demo/messages/conversations/${convId}/read`, {
      method: 'POST',
      token: coord.token,
      body: {},
    });

    const afterRead = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: agent1.token,
    });
    const read = afterRead.body.messages.find((m: any) => m.clientMessageId === cmg);
    assert.equal(read.deliveryStatus, 'READ');
    assert.ok(read.readAt);
  });

  it('Test I — Typing/recording presence is ephemeral and never stored as messages', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const coord = await login(COORD_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    const setTyping = await jsonFetch(`/api/demo/messages/conversations/${convId}/presence`, {
      method: 'POST',
      token: agent1.token,
      body: { state: 'typing' },
    });
    assert.equal(setTyping.status, 200);

    const peerSees = await jsonFetch(`/api/demo/messages/conversations/${convId}/presence`, {
      token: coord.token,
    });
    assert.equal(peerSees.status, 200);
    assert.equal(peerSees.body.state, 'typing');

    const setRec = await jsonFetch(`/api/demo/messages/conversations/${convId}/presence`, {
      method: 'POST',
      token: agent1.token,
      body: { state: 'recording' },
    });
    assert.equal(setRec.status, 200);
    const peerRec = await jsonFetch(`/api/demo/messages/conversations/${convId}/presence`, {
      token: coord.token,
    });
    assert.equal(peerRec.body.state, 'recording');

    await jsonFetch(`/api/demo/messages/conversations/${convId}/presence`, {
      method: 'POST',
      token: agent1.token,
      body: { state: 'idle' },
    });
    const idle = await jsonFetch(`/api/demo/messages/conversations/${convId}/presence`, {
      token: coord.token,
    });
    assert.equal(idle.body.state, 'idle');

    const hist = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: agent1.token,
    });
    assert.ok(
      !hist.body.messages.some(
        (m: any) =>
          String(m.content || '').includes('écrire') || String(m.content || '').includes('enregistrer')
      )
    );
  });

  it('Test J — Voice note accepted; unauthorized audio denied', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    // Minimal valid WebM EBML header bytes
    const webmHeader = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00]);
    const dataUrl = `data:audio/webm;base64,${webmHeader.toString('base64')}`;

    const voice = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: {
        clientMessageId: `cmg-voice-${Date.now()}`,
        content: '',
        messageType: 'VOICE',
        attachments: [
          { fileName: 'note.webm', mimeType: 'audio/webm', dataUrl, durationMs: 1200 },
        ],
      },
    });
    assert.equal(voice.status, 201);
    assert.equal(voice.body.message.messageType, 'VOICE');
    assert.equal(voice.body.message.deliveryStatus, 'SENT');
    const attId = voice.body.message.attachments[0].id;
    assert.equal(voice.body.message.attachments[0].durationMs, 1200);

    const forbidden = await jsonFetch(`/api/demo/messages/attachments/${attId}/content`, {
      token: agent2.token,
    });
    assert.equal(forbidden.status, 404);

    const allowed = await jsonFetch(`/api/demo/messages/attachments/${attId}/content`, {
      token: agent1.token,
    });
    assert.equal(allowed.status, 200);
  });

  it('Test L — Urgent flag, acknowledgement and conversation search', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const coord = await login(COORD_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    const urgent = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: {
        clientMessageId: `cmg-urgent-${Date.now()}`,
        content: 'Instruction urgente de chantier',
        isUrgent: true,
        requiresAcknowledgement: true,
      },
    });
    assert.equal(urgent.status, 201);
    assert.equal(urgent.body.message.isUrgent, true);
    assert.equal(urgent.body.message.requiresAcknowledgement, true);
    assert.equal(urgent.body.message.acknowledgement?.pendingForMe, false);

    const forCoord = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      token: coord.token,
    });
    const msg = forCoord.body.messages.find((m: any) => m.id === urgent.body.message.id);
    assert.ok(msg?.acknowledgement?.pendingForMe);

    const ackForbidden = await jsonFetch(`/api/demo/messages/${urgent.body.message.id}/acknowledge`, {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    assert.equal(ackForbidden.status, 403);

    const ack = await jsonFetch(`/api/demo/messages/${urgent.body.message.id}/acknowledge`, {
      method: 'POST',
      token: coord.token,
      body: {},
    });
    assert.equal(ack.status, 200);
    assert.ok(ack.body.acknowledgedAt);

    const search = await jsonFetch(
      `/api/demo/messages/conversations/${convId}/search?q=${encodeURIComponent('urgente')}`,
      { token: coord.token }
    );
    assert.equal(search.status, 200);
    assert.ok(search.body.messages.some((m: any) => m.id === urgent.body.message.id));

    const inbox = await jsonFetch('/api/demo/messages/conversations', { token: coord.token });
    const summary = inbox.body.conversations.find((c: any) => c.id === convId);
    assert.equal(summary?.hasUrgent, true);
  });

  it('Test K — Reply, react, pin, star, edit, delete and forward privacy', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const coord = await login(COORD_EMAIL);

    const open1 = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const conv1 = open1.body.conversation.id;

    const open2 = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent2.token,
      body: {},
    });
    const conv2 = open2.body.conversation.id;

    const root = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: { clientMessageId: `cmg-root-${Date.now()}`, content: 'Message source' },
    });
    assert.equal(root.status, 201);
    const rootId = root.body.message.id;

    const reply = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      method: 'POST',
      token: coord.token,
      body: {
        clientMessageId: `cmg-reply-${Date.now()}`,
        content: 'Réponse coord',
        replyToMessageId: rootId,
      },
    });
    assert.equal(reply.status, 201);
    assert.equal(reply.body.message.replyToMessageId, rootId);
    assert.equal(reply.body.message.replyTo?.id, rootId);

    const react = await jsonFetch(`/api/demo/messages/${rootId}/react`, {
      method: 'POST',
      token: coord.token,
      body: { emoji: '👍' },
    });
    assert.equal(react.status, 200);
    assert.equal(react.body.removed, false);

    const reactDup = await jsonFetch(`/api/demo/messages/${rootId}/react`, {
      method: 'POST',
      token: coord.token,
      body: { emoji: '👍' },
    });
    assert.equal(reactDup.status, 200);
    assert.equal(reactDup.body.removed, true);

    await jsonFetch(`/api/demo/messages/${rootId}/react`, {
      method: 'POST',
      token: coord.token,
      body: { emoji: '❤️' },
    });

    const pin = await jsonFetch(`/api/demo/messages/${rootId}/pin`, {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    assert.equal(pin.status, 200);

    const starA = await jsonFetch(`/api/demo/messages/${rootId}/star`, {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    assert.equal(starA.status, 200);
    assert.equal(starA.body.starred, true);

    const starsA = await jsonFetch('/api/demo/messages/stars', { token: agent1.token });
    assert.equal(starsA.status, 200);
    assert.ok(starsA.body.stars.some((s: any) => s.messageId === rootId));

    const starsB = await jsonFetch('/api/demo/messages/stars', { token: agent2.token });
    assert.equal(starsB.status, 200);
    assert.ok(!starsB.body.stars.some((s: any) => s.messageId === rootId));

    const editForeign = await jsonFetch(`/api/demo/messages/${rootId}`, {
      method: 'PATCH',
      token: coord.token,
      body: { content: 'piratage' },
    });
    assert.equal(editForeign.status, 403);

    const editOwn = await jsonFetch(`/api/demo/messages/${rootId}`, {
      method: 'PATCH',
      token: agent1.token,
      body: { content: 'Message source modifié' },
    });
    assert.equal(editOwn.status, 200);
    assert.ok(editOwn.body.message.editedAt);

    const hist = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      token: agent1.token,
    });
    const enriched = hist.body.messages.find((m: any) => m.id === rootId);
    assert.equal(enriched.pinned, true);
    assert.equal(enriched.starredByMe, true);
    assert.ok(enriched.reactions.some((r: any) => r.emoji === '❤️' && r.count === 1));

    const agentForward = await jsonFetch(`/api/demo/messages/${rootId}/forward`, {
      method: 'POST',
      token: agent1.token,
      body: { targetConversationId: conv2, clientMessageId: `cmg-fwd-a-${Date.now()}` },
    });
    assert.equal(agentForward.status, 403);

    const coordMsg = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      method: 'POST',
      token: coord.token,
      body: { clientMessageId: `cmg-coord-${Date.now()}`, content: 'Note du coordonnateur' },
    });
    assert.equal(coordMsg.status, 201);

    const forwardOk = await jsonFetch(`/api/demo/messages/${coordMsg.body.message.id}/forward`, {
      method: 'POST',
      token: coord.token,
      body: { targetConversationId: conv2, clientMessageId: `cmg-fwd-c-${Date.now()}` },
    });
    assert.equal(forwardOk.status, 201);
    assert.equal(forwardOk.body.message.conversationId, conv2);
    assert.ok(forwardOk.body.message.forwardedFromMessageId);

    const forwardAgentOwned = await jsonFetch(`/api/demo/messages/${rootId}/forward`, {
      method: 'POST',
      token: coord.token,
      body: { targetConversationId: conv2, clientMessageId: `cmg-fwd-bad-${Date.now()}` },
    });
    assert.equal(forwardAgentOwned.status, 403);

    const deleteForeign = await jsonFetch(`/api/demo/messages/${rootId}/delete`, {
      method: 'POST',
      token: coord.token,
      body: { scope: 'everyone' },
    });
    assert.equal(deleteForeign.status, 403);

    const deleteMe = await jsonFetch(`/api/demo/messages/${rootId}/delete`, {
      method: 'POST',
      token: agent1.token,
      body: { scope: 'me' },
    });
    assert.equal(deleteMe.status, 200);

    const afterDelete = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      token: agent1.token,
    });
    assert.ok(!afterDelete.body.messages.some((m: any) => m.id === rootId));

    const peerStillSees = await jsonFetch(`/api/demo/messages/conversations/${conv1}/messages`, {
      token: coord.token,
    });
    assert.ok(peerStillSees.body.messages.some((m: any) => m.id === rootId));
  });

  it('Test G — Attachment access requires conversation membership; bad types rejected', async () => {
    const agent1 = await login(AGENT1_EMAIL);
    const agent2 = await login(AGENT2_EMAIL);
    const open = await jsonFetch('/api/demo/messages/conversations', {
      method: 'POST',
      token: agent1.token,
      body: {},
    });
    const convId = open.body.conversation.id;

    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const withAtt = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: {
        clientMessageId: `cmg-att-${Date.now()}`,
        content: '',
        messageType: 'IMAGE',
        attachments: [{ fileName: 'x.png', mimeType: 'image/png', dataUrl: tinyPng }],
      },
    });
    assert.equal(withAtt.status, 201);
    const attId = withAtt.body.message.attachments[0].id;

    const forbidden = await jsonFetch(`/api/demo/messages/attachments/${attId}/content`, {
      token: agent2.token,
    });
    assert.equal(forbidden.status, 404);

    const allowed = await jsonFetch(`/api/demo/messages/attachments/${attId}/content`, {
      token: agent1.token,
    });
    assert.equal(allowed.status, 200);

    const badType = await jsonFetch(`/api/demo/messages/conversations/${convId}/messages`, {
      method: 'POST',
      token: agent1.token,
      body: {
        clientMessageId: `cmg-bad-${Date.now()}`,
        content: '',
        attachments: [
          {
            fileName: 'x.exe',
            mimeType: 'application/octet-stream',
            dataUrl: 'data:application/octet-stream;base64,AAAA',
          },
        ],
      },
    });
    assert.equal(badType.status, 400);
  });
});
