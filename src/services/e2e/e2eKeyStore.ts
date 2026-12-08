import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  exportConversationKeyRaw,
  exportPrivateKeyJwk,
  exportPublicKeySpki,
  generateConversationKey,
  generateIdentityKeyPair,
  importConversationKeyRaw,
  importPrivateKeyJwk,
  importPublicKeySpki,
} from '../../domain/e2eCrypto';

interface E2eDb extends DBSchema {
  identity: {
    key: string; // userId
    value: {
      userId: string;
      publicKeySpki: string;
      privateKeyJwk: JsonWebKey;
      createdAt: string;
    };
  };
  conversationKeys: {
    key: string; // `${userId}::${conversationId}`
    value: {
      cacheKey: string;
      userId: string;
      conversationId: string;
      keyRawB64: string;
      updatedAt: string;
    };
  };
}

const DB_NAME = 'bceco_pdl145t_e2e_v1';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<E2eDb>> | null = null;

function getDb(): Promise<IDBPDatabase<E2eDb>> {
  if (!dbPromise) {
    dbPromise = openDB<E2eDb>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('identity')) {
          db.createObjectStore('identity', { keyPath: 'userId' });
        }
        if (!db.objectStoreNames.contains('conversationKeys')) {
          db.createObjectStore('conversationKeys', { keyPath: 'cacheKey' });
        }
      },
    });
  }
  return dbPromise;
}

export type LocalIdentity = {
  publicKeySpki: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
};

export async function loadOrCreateIdentity(userId: string): Promise<LocalIdentity> {
  const db = await getDb();
  const existing = await db.get('identity', userId);
  if (existing) {
    const privateKey = await importPrivateKeyJwk(existing.privateKeyJwk);
    const publicKey = await importPublicKeySpki(existing.publicKeySpki);
    return { publicKeySpki: existing.publicKeySpki, privateKey, publicKey };
  }
  const pair = await generateIdentityKeyPair();
  const publicKeySpki = await exportPublicKeySpki(pair.publicKey);
  const privateKeyJwk = await exportPrivateKeyJwk(pair.privateKey);
  await db.put('identity', {
    userId,
    publicKeySpki,
    privateKeyJwk,
    createdAt: new Date().toISOString(),
  });
  return { publicKeySpki, privateKey: pair.privateKey, publicKey: pair.publicKey };
}

function convCacheKey(userId: string, conversationId: string): string {
  return `${userId}::${conversationId}`;
}

export async function getCachedConversationKey(
  userId: string,
  conversationId: string
): Promise<CryptoKey | null> {
  const db = await getDb();
  const row = await db.get('conversationKeys', convCacheKey(userId, conversationId));
  if (!row) return null;
  return importConversationKeyRaw(row.keyRawB64);
}

export async function cacheConversationKey(
  userId: string,
  conversationId: string,
  key: CryptoKey
): Promise<void> {
  const db = await getDb();
  await db.put('conversationKeys', {
    cacheKey: convCacheKey(userId, conversationId),
    userId,
    conversationId,
    keyRawB64: await exportConversationKeyRaw(key),
    updatedAt: new Date().toISOString(),
  });
}

export async function createAndCacheConversationKey(
  userId: string,
  conversationId: string
): Promise<CryptoKey> {
  const key = await generateConversationKey();
  await cacheConversationKey(userId, conversationId, key);
  return key;
}
