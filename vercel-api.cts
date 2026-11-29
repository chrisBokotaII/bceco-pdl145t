import { config } from 'dotenv';

config({ path: '.env.local', override: true });
config();

import { createApiApp } from './server';

/** Bundled by `npm run build:api` into `api/index.js` (CJS) for Vercel. */
export = createApiApp();
