/**
 * One-off: create the first production coordinator (non-demo).
 * Usage:
 *   PROD_ADMIN_EMAIL=coord@example.com PROD_ADMIN_PASSWORD='...' PROD_ADMIN_NAME='...' \
 *   DATABASE_URL=... tsx scripts/seed-production-admin.ts
 */
import { config } from 'dotenv';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/db/client.ts';
import { users } from '../src/db/schema.ts';
import { hashPassword } from '../src/server/auth.ts';
import { generateUniqueId } from '../src/domain/formatters.ts';
import { isDemoEmail } from '../src/server/env.ts';

config({ path: '.env.local' });
config();

async function main() {
  const email = String(process.env.PROD_ADMIN_EMAIL ?? '')
    .trim()
    .toLowerCase();
  const password = String(process.env.PROD_ADMIN_PASSWORD ?? '');
  const fullName = String(process.env.PROD_ADMIN_NAME ?? 'Coordonnateur BCECO').trim();

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL required');
  }
  if (!email || !password || password.length < 10) {
    throw new Error('PROD_ADMIN_EMAIL and PROD_ADMIN_PASSWORD (>=10 chars) required');
  }
  if (isDemoEmail(email)) {
    throw new Error('Demo emails (@pd145t.test) are forbidden in production admin seed');
  }

  const db = getDb();
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) {
    console.log('User already exists:', existing[0].id, existing[0].email);
    return;
  }

  const now = new Date();
  const id = generateUniqueId('USR');
  await db.insert(users).values({
    id,
    email,
    fullName,
    role: 'COORDINATEUR',
    phone: '',
    functionTitle: 'Coordonnateur PDL-145T',
    provinceScope: 'National',
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
      isActive: true,
      isDemoData: false,
      createdAt: now,
      updatedAt: now,
    });
  console.log('Created production coordinator:', { id, email, fullName, mustChangePassword: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
