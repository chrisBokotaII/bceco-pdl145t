import { config } from 'dotenv';

config({ path: '.env.local' });
config();

import { seedStagingDemoData } from '../src/server/seedStaging.ts';

const counts = await seedStagingDemoData();
console.log('Staging seed complete:', counts);
