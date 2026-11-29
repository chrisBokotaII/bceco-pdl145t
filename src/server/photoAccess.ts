import crypto from 'node:crypto';
import { isProduction } from './env.ts';

function secret(): string {
  const primary = process.env.SESSION_SECRET;
  if (primary && primary.length >= 16) return primary;
  if (isProduction()) {
    throw new Error('PRODUCTION_GUARD: SESSION_SECRET required for photo access tokens.');
  }
  // Local/dev only — never used when APP_ENV=production.
  return process.env.STAGING_SEED_SECRET || 'dev-photo-access-secret';
}

/** Short-lived HMAC token so <img src> can load private photos without Bearer headers. */
export function mintPhotoAccessToken(photoId: string, userId: string, ttlMs = 15 * 60 * 1000): string {
  const exp = Date.now() + ttlMs;
  const payload = `${photoId}.${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyPhotoAccessToken(
  token: string,
  photoId: string
): { ok: true; userId: string } | { ok: false } {
  const parts = token.split('.');
  if (parts.length !== 4) return { ok: false };
  const [pid, userId, expStr, sig] = parts;
  if (pid !== photoId) return { ok: false };
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return { ok: false };
  const payload = `${pid}.${userId}.${expStr}`;
  let expected: string;
  try {
    expected = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  } catch {
    return { ok: false };
  }
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false };
  return { ok: true, userId };
}

export function signedPhotoContentPath(photoId: string, userId: string): string {
  const t = mintPhotoAccessToken(photoId, userId);
  return `/api/v1/photos/${encodeURIComponent(photoId)}/content?t=${encodeURIComponent(t)}`;
}
