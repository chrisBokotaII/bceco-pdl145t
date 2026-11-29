import { neon, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { sql as dsql } from 'drizzle-orm';
import * as schema from './schema.ts';

let cached: ReturnType<typeof drizzle<typeof schema>> | null = null;

/**
 * Free Neon endpoints with suspend_timeout_seconds=0 go idle quickly.
 * Root ConnectTimeoutError cause: cold/suspended compute + short client timeouts.
 * Use a long fetch budget and reuse HTTP connections when the driver supports it.
 */
neonConfig.fetchFunction = (url: string, options?: RequestInit) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  return fetch(url, { ...options, signal: ctrl.signal }).finally(() => clearTimeout(timer));
};

/** Pooled HTTP Neon client for serverless / Express handlers. */
export function getDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required for the Postgres-backed API.');
  }
  if (!cached) {
    const sql = neon(url);
    cached = drizzle(sql, { schema });
  }
  return cached;
}

/**
 * Bounded wake/ping for suspended Neon computes.
 * Safe for exports: SELECT-only; does not write or duplicate rows.
 */
export async function warmDb(maxAttempts = 5): Promise<{ ok: true; attempts: number } | { ok: false; error: unknown }> {
  const db = getDb();
  let lastErr: unknown;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      await db.execute(dsql`select 1 as ok`);
      return { ok: true, attempts: i + 1 };
    } catch (err) {
      lastErr = err;
      const delay = Math.min(20_000, 2_000 * 2 ** i);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  return { ok: false, error: lastErr };
}

function isTransientNeonError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.message} ${String((err as any).cause ?? '')}` : String(err);
  return /ConnectTimeout|fetch failed|ECONNRESET|ETIMEDOUT|AbortError|Timeout/i.test(msg);
}

/**
 * Bounded retry for Neon HTTP ops after compute suspend / transient fetch failures.
 * Callers must pass idempotent work (or accept safe re-execution). Max 4 attempts.
 */
export async function withDbRetry<T>(fn: () => Promise<T>, label = 'db'): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < 4; i++) {
    try {
      if (i > 0) await warmDb(2);
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientNeonError(err) || i === 3) break;
      const delay = Math.min(15_000, 1500 * 2 ** i);
      console.warn(`[neon-retry] ${label} attempt ${i + 1} failed; retry in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

export type AppDb = ReturnType<typeof getDb>;
