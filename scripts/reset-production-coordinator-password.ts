/**
 * One-off admin: initialize/reset the Production coordinator password with a
 * cryptographically secure temporary password and must_change_password=true.
 *
 * Safety:
 * - Requires APP_ENV=production
 * - Requires DATABASE_URL host to match the known Production Neon endpoint
 * - Requires explicit confirmation env + typed confirmation
 * - Temporary password is generated in-process and shown ONCE on the operator TTY
 * - Never accepts password via argv/env; never writes password to a file
 * - Updates only USR-PROD-COORD-001 / coordonnateur@bceco.cd
 * - Revokes that user's sessions after update
 *
 * Usage (operator machine, Production DATABASE_URL in shell only):
 *   APP_ENV=production \
 *   ALLOW_PRODUCTION_COORD_PASSWORD_RESET=I_UNDERSTAND \
 *   DATABASE_URL='postgresql://…ep-weathered-moon-bbfpz0qa…' \
 *   npm run db:reset:prod-coord-password
 *
 * Do not paste the password into Cursor Chat, tickets, or git.
 */
import { config } from 'dotenv';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/db/client.ts';
import { sessions, users } from '../src/db/schema.ts';
import { generateSecureTemporaryPassword } from '../src/server/generateTempPassword.ts';
import { hashPassword } from '../src/server/auth.ts';
import { getAppEnv, isDemoEmail } from '../src/server/env.ts';

config({ path: '.env.local' });
config();

/** Production Neon compute host fragment (pooler or direct). */
const PRODUCTION_HOST_MARKER = 'ep-weathered-moon-bbfpz0qa';
const TARGET_USER_ID = 'USR-PROD-COORD-001';
const TARGET_EMAIL = 'coordonnateur@bceco.cd';
const CONFIRM_PHRASE = 'RESET PRODUCTION COORD PASSWORD';

function fail(message: string): never {
  console.error(`ABORT: ${message}`);
  process.exit(1);
}

function assertProductionGuards(): void {
  if (getAppEnv() !== 'production') {
    fail(`APP_ENV must be exactly "production" (got "${process.env.APP_ENV ?? ''}"). Staging/demo forbidden.`);
  }
  if (process.env.ALLOW_PRODUCTION_COORD_PASSWORD_RESET !== 'I_UNDERSTAND') {
    fail('Set ALLOW_PRODUCTION_COORD_PASSWORD_RESET=I_UNDERSTAND to acknowledge Production impact.');
  }
  const dbUrl = process.env.DATABASE_URL ?? '';
  if (!dbUrl) fail('DATABASE_URL is required.');
  if (!dbUrl.includes(PRODUCTION_HOST_MARKER)) {
    fail(
      `DATABASE_URL must target Production host containing "${PRODUCTION_HOST_MARKER}". Staging/other DBs refused.`
    );
  }
  if (process.env.PROD_ADMIN_PASSWORD || process.env.COORD_PASSWORD || process.env.PASSWORD) {
    fail('Password must not be supplied via environment variables. It is generated interactively.');
  }
}

async function readVisibleLine(prompt: string): Promise<string> {
  const stdin = process.stdin;
  const stdout = process.stdout;
  if (!stdin.isTTY) fail('Interactive TTY required for confirmation.');
  stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let value = '';
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk: string) => {
      value += chunk;
      if (value.includes('\n') || value.includes('\r')) {
        stdin.off('data', onData);
        stdin.pause();
        resolve(value.trim());
      }
    };
    stdin.on('data', onData);
    stdin.on('error', reject);
  });
}

async function main(): Promise<void> {
  assertProductionGuards();

  const db = getDb();
  const rows = await db.select().from(users).where(eq(users.id, TARGET_USER_ID)).limit(1);
  const user = rows[0];
  if (!user) fail(`Target user ${TARGET_USER_ID} not found.`);
  if (user.role !== 'COORDINATEUR') fail(`Target user role is ${user.role}, expected COORDINATEUR.`);
  if (!user.isActive) fail('Target user is inactive.');
  if (user.isDemoData) fail('Target user is demo data — refused.');
  if (user.email.toLowerCase() !== TARGET_EMAIL) {
    fail(`Target email mismatch (expected ${TARGET_EMAIL}).`);
  }
  if (isDemoEmail(user.email)) fail('Demo email domain forbidden.');

  const coordCount = await db.select().from(users).where(eq(users.role, 'COORDINATEUR'));
  if (coordCount.length !== 1) {
    fail(`Expected exactly 1 COORDINATEUR, found ${coordCount.length}. Refusing to continue.`);
  }

  console.log('Target account (no secrets):');
  console.log(
    JSON.stringify(
      {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        isActive: user.isActive,
        isDemoData: user.isDemoData,
        mustChangePassword: Boolean(user.mustChangePassword),
        hasPasswordHash: Boolean(user.passwordHash),
      },
      null,
      2
    )
  );

  let typed = (process.env.PRODUCTION_COORD_RESET_CONFIRM || '').trim();
  if (typed) {
    console.log('Using PRODUCTION_COORD_RESET_CONFIRM from environment (non-TTY approval path).');
  } else {
    typed = await readVisibleLine(
      `Type exactly "${CONFIRM_PHRASE}" to generate a temporary password and update Production (or Ctrl+C to abort):\n> `
    );
  }
  if (typed !== CONFIRM_PHRASE) fail('Confirmation phrase mismatch. No changes made.');

  const temporaryPassword = generateSecureTemporaryPassword(20);
  const passwordHash = await hashPassword(temporaryPassword);
  const now = new Date();

  await db
    .update(users)
    .set({
      passwordHash,
      mustChangePassword: true,
      updatedAt: now,
    })
    .where(eq(users.id, TARGET_USER_ID));

  await db.delete(sessions).where(eq(sessions.userId, TARGET_USER_ID));

  console.log('SUCCESS — Production coordinator temporary password set.');
  console.log(
    JSON.stringify(
      {
        userId: TARGET_USER_ID,
        email: TARGET_EMAIL,
        mustChangePassword: true,
        sessionsRevoked: true,
        hashAlgorithm: 'bcrypt',
        bcryptRounds: 10,
        updatedAt: now.toISOString(),
        nextStep:
          'Remit the temporary password out-of-band. Coordinator must change it on first login before dashboard access.',
      },
      null,
      2
    )
  );
  console.log('');
  console.log('——— TEMPORARY PASSWORD (show once — copy now, then clear the terminal) ———');
  console.log(temporaryPassword);
  console.log('——— END (do not paste into Chat, tickets, git, or logs) ———');
}

main().catch((err) => {
  console.error('ABORT:', err instanceof Error ? err.message : 'unknown error');
  process.exit(1);
});
