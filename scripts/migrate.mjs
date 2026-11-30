/**
 * Apply versioned Drizzle SQL migrations sequentially.
 * Production: use DATABASE_URL_UNPOOLED only. Never truncate/drop/reset here.
 */
import { readdirSync, readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { neon } from '@neondatabase/serverless';

config({ path: '.env.local' });
config();

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL_UNPOOLED or DATABASE_URL required');
  process.exit(1);
}

const drizzleDir = resolve('drizzle');
const journalPath = resolve('drizzle/meta/_journal.json');
const appliedPath = resolve('drizzle/meta/_applied.json');

if (!existsSync(journalPath)) {
  console.error('Missing drizzle/meta/_journal.json — cannot migrate safely.');
  process.exit(1);
}

const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
const sql = neon(url);

await sql`
  CREATE TABLE IF NOT EXISTS "_drizzle_migrations" (
    "id" text PRIMARY KEY,
    "applied_at" timestamptz NOT NULL DEFAULT now()
  )
`;

const dbRows = await sql`SELECT id FROM "_drizzle_migrations"`;
const dbApplied = new Set(dbRows.map((r) => r.id));

const appliedLocal = existsSync(appliedPath)
  ? JSON.parse(readFileSync(appliedPath, 'utf8'))
  : { applied: [] };
const appliedSet = new Set([...(appliedLocal.applied || []), ...dbApplied]);

for (const entry of journal.entries || []) {
  const tag = entry.tag;
  if (!tag || dbApplied.has(tag)) {
    console.log(`skip ${tag} (already applied)`);
    continue;
  }
  const file = resolve(drizzleDir, `${tag}.sql`);
  if (!existsSync(file)) {
    console.error(`Missing migration file: ${file}`);
    process.exit(1);
  }
  const raw = readFileSync(file, 'utf8');
  // Strip full-line SQL comments so a leading "-- note" cannot swallow the DDL chunk.
  const withoutLineComments = raw
    .split(/\r?\n/)
    .filter((line) => !/^\s*--/.test(line))
    .join('\n');
  const statements = withoutLineComments
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  console.log(`→ applying ${tag} (${statements.length} statements)`);
  for (const statement of statements) {
    await sql.query(statement);
  }
  await sql`INSERT INTO "_drizzle_migrations" (id) VALUES (${tag}) ON CONFLICT DO NOTHING`;
  appliedSet.add(tag);
  dbApplied.add(tag);
  console.log(`✓ ${tag}`);
}

mkdirSync(resolve('drizzle/meta'), { recursive: true });
writeFileSync(
  appliedPath,
  JSON.stringify({ applied: [...appliedSet], updatedAt: new Date().toISOString() }, null, 2)
);

const sqlFiles = readdirSync(drizzleDir).filter((f) => f.endsWith('.sql'));
for (const f of sqlFiles) {
  const tag = f.replace(/\.sql$/, '');
  if (!(journal.entries || []).some((e) => e.tag === tag)) {
    console.warn(`Warning: ${f} is not listed in _journal.json and was not applied.`);
  }
}

console.log('Migrations complete.');
