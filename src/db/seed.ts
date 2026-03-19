import { getPool, closePool } from './pool';
import { logger } from '../utils/logger';

async function seed() {
  const pool = getPool();

  logger.info('Seeding database...');

  // Placeholder for seed data — will be populated in later tasks
  logger.info('No seed data to apply yet');

  await closePool();
}

seed().catch((err) => {
  logger.error('Seed error', { error: err });
  process.exit(1);
});
