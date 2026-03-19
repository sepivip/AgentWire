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
  const error = err instanceof Error ? err : new Error(String(err));
  logger.error('Seed error', { message: error.message, stack: error.stack });
  process.exit(1);
});
