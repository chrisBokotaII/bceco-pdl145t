/**
 * Safe orphan photo cleanup (metadata + optional Blob delete).
 * Dry-run by default. Pass --apply to delete.
 *
 * Criteria: report_id IS NULL AND uploaded_at older than ORPHAN_DAYS (default 7).
 */
import { config } from 'dotenv';
import { and, eq, isNull, lt } from 'drizzle-orm';
import { del } from '@vercel/blob';
import { getDb } from '../src/db/client.ts';
import { photos } from '../src/db/schema.ts';

config({ path: '.env.local' });
config();

const apply = process.argv.includes('--apply');
const days = Number(process.env.ORPHAN_DAYS || 7);
const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

async function main() {
  const db = getDb();
  const orphans = await db
    .select()
    .from(photos)
    .where(and(isNull(photos.reportId), lt(photos.uploadedAt, cutoff)));

  console.log(`Found ${orphans.length} orphan photo(s) older than ${days} day(s). apply=${apply}`);
  for (const row of orphans) {
    console.log(`- ${row.id} agent=${row.agentId} uploaded=${row.uploadedAt.toISOString()}`);
    if (!apply) continue;
    if (process.env.BLOB_READ_WRITE_TOKEN && row.blobUrl.startsWith('http')) {
      try {
        await del(row.blobUrl, { token: process.env.BLOB_READ_WRITE_TOKEN });
      } catch (err) {
        console.warn(`  blob delete failed for ${row.id}:`, err);
      }
    }
    await db.delete(photos).where(eq(photos.id, row.id));
  }
  if (apply) {
    console.log(`Deleted ${orphans.length} orphan row(s).`);
  } else {
    console.log('Dry-run only. Re-run with --apply to delete.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
