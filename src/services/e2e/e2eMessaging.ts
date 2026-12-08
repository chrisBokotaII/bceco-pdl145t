import {
  bytesToDataUrl,
  dataUrlToBytes,
  decryptBytes,
  decryptPayload,
  encryptBytes,
  encryptPayload,
  E2E_PREVIEW_PLACEHOLDER,
  isE2eCiphertext,
  type E2eAttachmentMeta,
  type E2ePlainPayload,
  type WrappedConversationKey,
  unwrapConversationKey,
  wrapConversationKeyForRecipient,
  importPublicKeySpki,
} from '../../domain/e2eCrypto';
import type { ChatMessage, ConversationSummary, MessageAttachment, UserProfile } from '../../types/domain';
import type { DataRepository, SendChatMessageInput } from '../repository/types';
import {
  cacheConversationKey,
  createAndCacheConversationKey,
  getCachedConversationKey,
  loadOrCreateIdentity,
} from './e2eKeyStore';

export { E2E_PREVIEW_PLACEHOLDER, isE2eCiphertext };

type KeyApi = {
  upsertPublicKey(spki: string): Promise<void>;
  getPublicKey(userId: string): Promise<string | null>;
  listConversationKeyWraps(
    conversationId: string
  ): Promise<Array<{ userId: string; wrap: WrappedConversationKey }>>;
  putConversationKeyWraps(
    conversationId: string,
    wraps: Array<{ userId: string; wrap: WrappedConversationKey }>
  ): Promise<void>;
};

function keyApiFromRepo(repository: DataRepository): KeyApi {
  return {
    upsertPublicKey: (spki) => repository.upsertMessagingPublicKey(spki),
    getPublicKey: (userId) => repository.getMessagingPublicKey(userId),
    listConversationKeyWraps: (conversationId) =>
      repository.listConversationKeyWraps(conversationId),
    putConversationKeyWraps: (conversationId, wraps) =>
      repository.putConversationKeyWraps(conversationId, wraps),
  };
}

export async function ensureE2eIdentity(
  currentUser: UserProfile,
  repository: DataRepository
): Promise<void> {
  const identity = await loadOrCreateIdentity(currentUser.id);
  await keyApiFromRepo(repository).upsertPublicKey(identity.publicKeySpki);
}

export async function ensureConversationE2eKey(
  currentUser: UserProfile,
  repository: DataRepository,
  conversation: Pick<ConversationSummary, 'id' | 'agentId' | 'coordinatorId'>
): Promise<CryptoKey> {
  const api = keyApiFromRepo(repository);
  await ensureE2eIdentity(currentUser, repository);

  const cached = await getCachedConversationKey(currentUser.id, conversation.id);
  if (cached) return cached;

  const identity = await loadOrCreateIdentity(currentUser.id);
  const wraps = await api.listConversationKeyWraps(conversation.id);
  const mine = wraps.find((w) => w.userId === currentUser.id);
  if (mine) {
    try {
      const key = await unwrapConversationKey(mine.wrap, identity.privateKey);
      await cacheConversationKey(currentUser.id, conversation.id, key);
      return key;
    } catch {
      /* local identity rotated — fall through and republish wraps */
    }
  }

  const peerId =
    currentUser.id === conversation.agentId ? conversation.coordinatorId : conversation.agentId;
  const peerSpki = await api.getPublicKey(peerId);
  if (!peerSpki) {
    throw new Error(
      'Chiffrement indisponible : le correspondant doit ouvrir la messagerie une fois pour activer les clés E2E.'
    );
  }

  const key = await createAndCacheConversationKey(currentUser.id, conversation.id);
  const peerPub = await importPublicKeySpki(peerSpki);
  const wrapForPeer = await wrapConversationKeyForRecipient(key, peerPub);
  const wrapForMe = await wrapConversationKeyForRecipient(key, identity.publicKey);
  await api.putConversationKeyWraps(conversation.id, [
    { userId: peerId, wrap: wrapForPeer },
    { userId: currentUser.id, wrap: wrapForMe },
  ]);
  return key;
}

export async function encryptOutgoingMessage(
  currentUser: UserProfile,
  repository: DataRepository,
  conversation: Pick<ConversationSummary, 'id' | 'agentId' | 'coordinatorId'>,
  input: SendChatMessageInput
): Promise<SendChatMessageInput> {
  const key = await ensureConversationE2eKey(currentUser, repository, conversation);
  const attachmentMetas: E2eAttachmentMeta[] = [];
  const encryptedAttachments: SendChatMessageInput['attachments'] = [];

  if (input.attachments?.length) {
    for (let i = 0; i < input.attachments.length; i++) {
      const att = input.attachments[i]!;
      const { bytes } = dataUrlToBytes(att.dataUrl);
      const { iv, ciphertext } = await encryptBytes(key, bytes);
      attachmentMetas.push({
        index: i,
        fileName: att.fileName,
        mimeType: att.mimeType,
        durationMs: att.durationMs ?? null,
        caption: att.caption ?? null,
        iv,
      });
      encryptedAttachments.push({
        fileName: `e2e-${i}.bin`,
        mimeType: 'application/octet-stream',
        dataUrl: bytesToDataUrl('application/octet-stream', ciphertext),
        durationMs: att.durationMs ?? null,
        caption: null,
      });
    }
  }

  const payload: E2ePlainPayload = {
    text: input.content || '',
    attachments: attachmentMetas.length ? attachmentMetas : undefined,
  };
  const content = await encryptPayload(key, payload);
  return {
    ...input,
    content,
    attachments: encryptedAttachments.length ? encryptedAttachments : undefined,
  };
}

export async function encryptEditedContent(
  currentUser: UserProfile,
  repository: DataRepository,
  conversation: Pick<ConversationSummary, 'id' | 'agentId' | 'coordinatorId'>,
  plainText: string
): Promise<string> {
  const key = await ensureConversationE2eKey(currentUser, repository, conversation);
  return encryptPayload(key, { text: plainText });
}

async function decryptAttachmentBlob(
  key: CryptoKey,
  att: MessageAttachment,
  meta: E2eAttachmentMeta | undefined,
  token: string | null
): Promise<MessageAttachment> {
  if (!meta || !token) {
    return {
      ...att,
      fileName: meta?.fileName || att.fileName,
      mimeType: meta?.mimeType || att.mimeType,
      durationMs: meta?.durationMs ?? att.durationMs,
      caption: meta?.caption ?? att.caption,
    };
  }
  const res = await fetch(att.contentUrl, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Pièce jointe chiffrée inaccessible.');
  const enc = await res.arrayBuffer();
  const plain = await decryptBytes(key, meta.iv, enc);
  const blob = new Blob([new Uint8Array(plain)], { type: meta.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  return {
    ...att,
    fileName: meta.fileName,
    mimeType: meta.mimeType,
    durationMs: meta.durationMs ?? null,
    caption: meta.caption ?? null,
    contentUrl: objectUrl,
    fileSize: plain.byteLength,
  };
}

export type DecryptedChatMessage = ChatMessage & { e2eDecrypted?: boolean; e2eError?: string };

export async function decryptIncomingMessages(
  currentUser: UserProfile,
  repository: DataRepository,
  conversation: Pick<ConversationSummary, 'id' | 'agentId' | 'coordinatorId'>,
  messages: ChatMessage[],
  sessionToken: string | null
): Promise<DecryptedChatMessage[]> {
  const needs = messages.some(
    (m) =>
      isE2eCiphertext(m.content) ||
      m.attachments?.some((a) => a.mimeType === 'application/octet-stream' && a.fileName.startsWith('e2e-'))
  );
  if (!needs) return messages;

  let key: CryptoKey;
  try {
    key = await ensureConversationE2eKey(currentUser, repository, conversation);
  } catch (err) {
    return messages.map((m) =>
      isE2eCiphertext(m.content)
        ? {
            ...m,
            content: '',
            e2eError: err instanceof Error ? err.message : 'Clé E2E indisponible.',
          }
        : m
    );
  }

  const out: DecryptedChatMessage[] = [];
  for (const m of messages) {
    if (m.deletedForEveryone) {
      out.push(m);
      continue;
    }
    if (!isE2eCiphertext(m.content) && !(m.attachments?.length && m.attachments[0]?.fileName.startsWith('e2e-'))) {
      out.push(m);
      continue;
    }
    try {
      if (!isE2eCiphertext(m.content)) {
        out.push({
          ...m,
          e2eError: 'Message chiffré incomplet (contenu manquant).',
        });
        continue;
      }
      const payload = await decryptPayload(key, m.content);
      const metas = payload.attachments || [];
      const attachments: MessageAttachment[] = [];
      for (let i = 0; i < (m.attachments?.length || 0); i++) {
        const att = m.attachments![i]!;
        const meta = metas.find((x) => x.index === i) || metas[i];
        attachments.push(await decryptAttachmentBlob(key, att, meta, sessionToken));
      }
      let replyTo = m.replyTo;
      if (replyTo && isE2eCiphertext(replyTo.content)) {
        try {
          const rp = await decryptPayload(key, replyTo.content);
          replyTo = { ...replyTo, content: rp.text };
        } catch {
          replyTo = { ...replyTo, content: E2E_PREVIEW_PLACEHOLDER };
        }
      }
      out.push({
        ...m,
        content: payload.text,
        attachments,
        replyTo,
        e2eDecrypted: true,
      });
    } catch (err) {
      out.push({
        ...m,
        content: '',
        attachments: [],
        e2eError: err instanceof Error ? err.message : 'Déciffrement impossible.',
      });
    }
  }
  return out;
}

export async function decryptConversationPreviews(
  currentUser: UserProfile,
  repository: DataRepository,
  conversations: ConversationSummary[]
): Promise<ConversationSummary[]> {
  // List preview stays opaque by design (server never has plaintext).
  // Replace placeholder only when we already cached a better local hint — skip for now.
  void currentUser;
  void repository;
  return conversations.map((c) =>
    c.lastMessagePreview === E2E_PREVIEW_PLACEHOLDER || c.lastMessagePreview === '🔒 Message chiffré'
      ? { ...c, lastMessagePreview: E2E_PREVIEW_PLACEHOLDER }
      : c
  );
}
