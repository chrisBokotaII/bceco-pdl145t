/**
 * End-to-end messaging crypto (Web Crypto — ECDH P-256 + HKDF + AES-256-GCM).
 * Server only ever sees ciphertext and public keys.
 */

export const E2E_PREFIX = 'BCECO-E2E:v1:';
export const E2E_PREVIEW_PLACEHOLDER = 'Message chiffré';

export type E2eAttachmentMeta = {
  index: number;
  fileName: string;
  mimeType: string;
  durationMs?: number | null;
  caption?: string | null;
  iv: string;
};

export type E2ePlainPayload = {
  text: string;
  attachments?: E2eAttachmentMeta[];
};

export type E2eWirePackage = {
  iv: string;
  ct: string;
};

export type WrappedConversationKey = {
  ephemeralPublicKey: string;
  iv: string;
  ciphertext: string;
};

function bytesToBase64(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]!);
  return btoa(s);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Narrow for WebCrypto BufferSource under TS 5.x ArrayBufferLike. */
function asBufferSource(bytes: Uint8Array): BufferSource {
  return bytes as unknown as BufferSource;
}

export function isE2eCiphertext(content: string | null | undefined): boolean {
  return typeof content === 'string' && content.startsWith(E2E_PREFIX);
}

export function encodeWirePackage(pkg: E2eWirePackage): string {
  return `${E2E_PREFIX}${bytesToBase64(new TextEncoder().encode(JSON.stringify(pkg)))}`;
}

export function decodeWirePackage(content: string): E2eWirePackage {
  if (!isE2eCiphertext(content)) throw new Error('Contenu non chiffré E2E.');
  const raw = new TextDecoder().decode(base64ToBytes(content.slice(E2E_PREFIX.length)));
  const parsed = JSON.parse(raw) as E2eWirePackage;
  if (!parsed?.iv || !parsed?.ct) throw new Error('Paquet E2E invalide.');
  return parsed;
}

export async function generateIdentityKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
}

export async function exportPublicKeySpki(publicKey: CryptoKey): Promise<string> {
  const spki = await crypto.subtle.exportKey('spki', publicKey);
  return bytesToBase64(spki);
}

export async function importPublicKeySpki(spkiB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki',
    asBufferSource(base64ToBytes(spkiB64)),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
}

export async function exportPrivateKeyJwk(privateKey: CryptoKey): Promise<JsonWebKey> {
  return crypto.subtle.exportKey('jwk', privateKey);
}

export async function importPrivateKeyJwk(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
}

export async function generateConversationKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function exportConversationKeyRaw(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', key);
  return bytesToBase64(raw);
}

export async function importConversationKeyRaw(rawB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    asBufferSource(base64ToBytes(rawB64)),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

async function hkdfAesGcmKey(sharedBits: ArrayBuffer, info: string): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: new TextEncoder().encode(info),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function wrapConversationKeyForRecipient(
  conversationKey: CryptoKey,
  recipientPublicKey: CryptoKey
): Promise<WrappedConversationKey> {
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: recipientPublicKey },
    ephemeral.privateKey,
    256
  );
  const wrapKey = await hkdfAesGcmKey(shared, 'bceco-e2e-wrap-v1');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = await crypto.subtle.exportKey('raw', conversationKey);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: asBufferSource(iv) }, wrapKey, raw);
  return {
    ephemeralPublicKey: await exportPublicKeySpki(ephemeral.publicKey),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ct),
  };
}

export async function unwrapConversationKey(
  wrapped: WrappedConversationKey,
  myPrivateKey: CryptoKey
): Promise<CryptoKey> {
  const ephPub = await importPublicKeySpki(wrapped.ephemeralPublicKey);
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: ephPub },
    myPrivateKey,
    256
  );
  const wrapKey = await hkdfAesGcmKey(shared, 'bceco-e2e-wrap-v1');
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBufferSource(base64ToBytes(wrapped.iv)) },
    wrapKey,
    asBufferSource(base64ToBytes(wrapped.ciphertext))
  );
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptPayload(
  conversationKey: CryptoKey,
  payload: E2ePlainPayload
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = new TextEncoder().encode(JSON.stringify(payload));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv) },
    conversationKey,
    pt
  );
  return encodeWirePackage({ iv: bytesToBase64(iv), ct: bytesToBase64(ct) });
}

export async function decryptPayload(
  conversationKey: CryptoKey,
  wire: string
): Promise<E2ePlainPayload> {
  const pkg = decodeWirePackage(wire);
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBufferSource(base64ToBytes(pkg.iv)) },
    conversationKey,
    asBufferSource(base64ToBytes(pkg.ct))
  );
  const parsed = JSON.parse(new TextDecoder().decode(pt)) as E2ePlainPayload;
  return { text: parsed.text ?? '', attachments: parsed.attachments };
}

export async function encryptBytes(
  conversationKey: CryptoKey,
  data: ArrayBuffer | Uint8Array
): Promise<{ iv: string; ciphertext: ArrayBuffer }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv) },
    conversationKey,
    asBufferSource(buf)
  );
  return { iv: bytesToBase64(iv), ciphertext: ct };
}

export async function decryptBytes(
  conversationKey: CryptoKey,
  ivB64: string,
  ciphertext: ArrayBuffer | Uint8Array
): Promise<ArrayBuffer> {
  const buf = ciphertext instanceof Uint8Array ? ciphertext : new Uint8Array(ciphertext);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: asBufferSource(base64ToBytes(ivB64)) },
    conversationKey,
    asBufferSource(buf)
  );
}

export function dataUrlToBytes(dataUrl: string): { mimeType: string; bytes: Uint8Array } {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) throw new Error('data URL invalide.');
  const mimeType = m[1] || 'application/octet-stream';
  const isB64 = Boolean(m[2]);
  const data = m[3] || '';
  if (isB64) return { mimeType, bytes: base64ToBytes(data) };
  return { mimeType, bytes: new TextEncoder().encode(decodeURIComponent(data)) };
}

export function bytesToDataUrl(mimeType: string, bytes: ArrayBuffer | Uint8Array): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}
