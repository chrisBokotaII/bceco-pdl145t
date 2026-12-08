import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decryptBytes,
  decryptPayload,
  encryptBytes,
  encryptPayload,
  exportPublicKeySpki,
  generateConversationKey,
  generateIdentityKeyPair,
  importPublicKeySpki,
  isE2eCiphertext,
  unwrapConversationKey,
  wrapConversationKeyForRecipient,
} from '../e2eCrypto.ts';

describe('e2eCrypto', () => {
  it('round-trips text payload', async () => {
    const key = await generateConversationKey();
    const wire = await encryptPayload(key, { text: 'Bonjour terrain' });
    assert.equal(isE2eCiphertext(wire), true);
    const plain = await decryptPayload(key, wire);
    assert.equal(plain.text, 'Bonjour terrain');
  });

  it('wraps conversation key for peer ECDH', async () => {
    const bob = await generateIdentityKeyPair();
    const convKey = await generateConversationKey();
    const wrapped = await wrapConversationKeyForRecipient(convKey, bob.publicKey);
    const opened = await unwrapConversationKey(wrapped, bob.privateKey);
    const wire = await encryptPayload(opened, { text: 'secret' });
    const again = await decryptPayload(convKey, wire);
    assert.equal(again.text, 'secret');
  });

  it('encrypts attachment bytes', async () => {
    const key = await generateConversationKey();
    const raw = new TextEncoder().encode('voice-bytes');
    const { iv, ciphertext } = await encryptBytes(key, raw);
    const plain = await decryptBytes(key, iv, ciphertext);
    assert.equal(new TextDecoder().decode(plain), 'voice-bytes');
  });

  it('exports and imports SPKI', async () => {
    const pair = await generateIdentityKeyPair();
    const spki = await exportPublicKeySpki(pair.publicKey);
    const imported = await importPublicKeySpki(spki);
    assert.equal(imported.type, 'public');
  });
});
