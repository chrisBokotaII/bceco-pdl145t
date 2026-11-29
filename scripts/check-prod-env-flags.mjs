import fs from 'node:fs';

const path = process.argv[2] || '.tmp-prod-env';
const text = fs.readFileSync(path, 'utf8');
const get = (key) => {
  const re = new RegExp(`^${key}=(.*)$`, 'm');
  const m = text.match(re);
  if (!m) return '';
  return m[1].trim().replace(/^"|"$/g, '');
};

const url = get('DATABASE_URL');
let host = 'missing';
try {
  host = new URL(url).hostname;
} catch {
  host = 'parse_error';
}

console.log(`APP_ENV=${get('APP_ENV') || 'missing'}`);
console.log(`db_host=${host}`);
console.log(`has_blob=${get('BLOB_READ_WRITE_TOKEN') ? 'yes' : 'no'}`);
console.log(`has_session=${get('SESSION_SECRET') ? 'yes' : 'no'}`);
console.log(`has_staging_seed=${get('STAGING_SEED_SECRET') ? 'yes' : 'no'}`);
console.log(`has_demo_session=${get('DEMO_SESSION_SECRET') ? 'yes' : 'no'}`);
console.log(
  `prod_db_expected=${host.includes('ep-weathered-moon-bbfpz0qa') ? 'yes' : 'no'}`
);
