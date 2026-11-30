import fs from 'node:fs';

const path = process.argv[2] || '.env.local';
if (!fs.existsSync(path)) {
  console.log('file=missing');
  process.exit(0);
}
const text = fs.readFileSync(path, 'utf8');
const m = text.match(/^DATABASE_URL=(.*)$/m);
const app = text.match(/^APP_ENV=(.*)$/m);
if (!m) {
  console.log('database_url=missing');
  console.log(`app_env=${(app?.[1] || 'unset').trim()}`);
  process.exit(0);
}
const value = m[1].trim().replace(/^"|"$/g, '');
console.log('database_url=present');
console.log(`len=${value.length}`);
console.log(`is_production_host=${value.includes('ep-weathered-moon-bbfpz0qa')}`);
console.log(`is_staging_host=${value.includes('ep-ancient-shape-bbuw0lyu')}`);
console.log(`app_env=${(app?.[1] || 'unset').trim()}`);
