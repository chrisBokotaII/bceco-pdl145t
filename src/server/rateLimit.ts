/**
 * Lightweight in-memory rate limiter for auth endpoints (per isolate / instance).
 * Suitable for Vercel function instances; not a global distributed limiter.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function checkRateLimit(opts: {
  key: string;
  limit: number;
  windowMs: number;
}): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const existing = buckets.get(opts.key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(opts.key, { count: 1, resetAt: now + opts.windowMs });
    return { ok: true };
  }
  if (existing.count >= opts.limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { ok: true };
}

/**
 * Client key for rate limiting.
 * Prefer Express `req.ip` (honours `trust proxy`) over raw X-Forwarded-For spoofing.
 */
export function clientKeyFromRequest(req: { ip?: string; headers: Record<string, unknown> }): string {
  if (req.ip && req.ip !== '::ffff:127.0.0.1') return req.ip;
  const vercel = req.headers['x-vercel-forwarded-for'];
  if (typeof vercel === 'string' && vercel.trim()) return vercel.split(',')[0]!.trim();
  const xf = req.headers['x-forwarded-for'];
  const forwarded = typeof xf === 'string' ? xf.split(',')[0]?.trim() : '';
  return forwarded || req.ip || 'unknown';
}
