export type AppEnv = 'production' | 'staging' | 'development';

/**
 * Strict environment detection.
 * - Exact `production` / `staging` / `development` only.
 * - `NODE_ENV=production` with unset APP_ENV → production (fail-closed for Vercel defaults).
 * - Unrecognised APP_ENV values throw (never silently become development).
 */
export function getAppEnv(): AppEnv {
  const appRaw = (process.env.APP_ENV || '').trim().toLowerCase();
  if (appRaw === 'production') return 'production';
  if (appRaw === 'staging') return 'staging';
  if (appRaw === 'development' || appRaw === 'dev' || appRaw === 'test') return 'development';
  if (appRaw) {
    throw new Error(
      `Invalid APP_ENV="${process.env.APP_ENV}". Allowed: production | staging | development.`
    );
  }
  const nodeRaw = (process.env.NODE_ENV || '').trim().toLowerCase();
  if (nodeRaw === 'production') return 'production';
  return 'development';
}

/** True for staging only (HTTP `/api/staging/seed`). */
export function isStagingLike(): boolean {
  return getAppEnv() === 'staging';
}

/** CLI demo seed allowed on staging or local development — never production. */
export function allowsDemoSeed(): boolean {
  const env = getAppEnv();
  return env === 'staging' || env === 'development';
}

export function isProduction(): boolean {
  return getAppEnv() === 'production';
}

export function isDemoEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith('@pd145t.test');
}

export function assertDatabaseConfigured(): void {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }
}

/**
 * Fail closed for production boot: no silent demo API, no missing Blob, no missing session secret.
 * Call from API app factory / server start — never log secret values.
 */
export function assertProductionRuntimeGuards(): void {
  if (!isProduction()) return;
  if (!process.env.DATABASE_URL) {
    throw new Error('PRODUCTION_GUARD: DATABASE_URL is required (memory demo adapter forbidden).');
  }
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error('PRODUCTION_GUARD: SESSION_SECRET must be set (≥32 characters).');
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error('PRODUCTION_GUARD: BLOB_READ_WRITE_TOKEN is required (private Blob only).');
  }
  if (process.env.STAGING_SEED_SECRET) {
    throw new Error('PRODUCTION_GUARD: STAGING_SEED_SECRET must be unset in production.');
  }
  if (process.env.DEMO_SESSION_SECRET) {
    throw new Error('PRODUCTION_GUARD: DEMO_SESSION_SECRET must be unset in production.');
  }
}
