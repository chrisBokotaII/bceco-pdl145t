/**
 * Read-only Staging readiness probe for messaging migration.
 * Never applies migrations. Aborts if Production host is detected.
 */
import { config } from 'dotenv';
import { neon } from '@neondatabase/serverless';

config({ path: '.env.local' });
config();

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error('no db url');
  process.exit(1);
}

const host = new URL(url.replace(/^postgresql:/, 'http:')).hostname;
console.log(`TARGET_HOST=${host}`);
if (host.includes('weathered-moon')) {
  console.error('REFUSING: production host');
  process.exit(2);
}
if (!host.includes('ancient-shape')) {
  console.error('Unexpected host (not staging ancient-shape)');
  process.exit(3);
}

const sql = neon(url);
const tables = await sql`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN ('conversations','messages','message_attachments','_drizzle_migrations')
  ORDER BY table_name
`;
console.log('tables=', JSON.stringify(tables));

const mig = await sql`
  SELECT id, applied_at FROM _drizzle_migrations ORDER BY applied_at
`;
console.log('migrations=', JSON.stringify(mig));
