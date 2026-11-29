import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { toUserProfile } from '../db/mappers.ts';
import { sessions, users } from '../db/schema.ts';
import type { UserProfile } from '../types/domain.ts';
import { generateUniqueId } from '../domain/formatters.ts';
import { isDemoEmail, isProduction } from './env.ts';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BCRYPT_ROUNDS = 10;
const GENERIC_AUTH_ERROR = 'Identifiants incorrects.';
/** Precomputed bcrypt of a fixed string — used only to equalise login timing on unknown emails. */
const TIMING_DUMMY_HASH = '$2b$10$k.3Cv/GlaEgdctOprfgD6.hMimWJeYDkqjlOGlpqztdnH0yFT.6Ce';

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

export function mintSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  const token = mintSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    id: generateUniqueId('SES'),
    userId,
    tokenHash: hashToken(token),
    expiresAt,
  });
  return { token, expiresAt };
}

export async function revokeSession(token: string): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Revoke every session for a user (e.g. after password change). */
export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function resolveUserFromBearer(authHeader: string | undefined): Promise<UserProfile | null> {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const db = getDb();
  const rows = await db
    .select({ user: users, session: sessions })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const row = rows[0];
  if (!row || !row.user.isActive) return null;
  if (isProduction() && (row.user.isDemoData || isDemoEmail(row.user.email))) return null;
  return toUserProfile(row.user);
}

/**
 * Email/password login. Failures use a generic message in production so callers
 * cannot distinguish missing users, bad passwords, demo blocks, or disabled accounts.
 */
export async function authenticateEmailPassword(
  emailRaw: string,
  password: string
): Promise<{ user: UserProfile; token: string } | { error: string; status: number }> {
  const email = emailRaw.trim().toLowerCase();
  const fail = (status = 401): { error: string; status: number } => ({
    status,
    error: GENERIC_AUTH_ERROR,
  });

  if (!email || !password) return fail();

  if (isProduction() && isDemoEmail(email)) {
    return fail(401);
  }

  const db = getDb();
  const found = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const row = found[0];
  // Constant-time-ish path: always bcrypt-compare (dummy hash when user missing).
  const hash = row?.passwordHash ?? TIMING_DUMMY_HASH;
  const ok = await verifyPassword(password, hash);
  if (!row || !ok) return fail();
  if (isProduction() && row.isDemoData) return fail();
  if (!row.isActive) return fail();

  const { token } = await createSession(row.id);
  return { user: toUserProfile(row), token };
}

export { GENERIC_AUTH_ERROR };
