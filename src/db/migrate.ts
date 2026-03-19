import fs from 'fs';
import path from 'path';
import { getPool, closePool } from './pool';
import { logger } from '../utils/logger';

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

async function ensureMigrationsTable() {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function getAppliedMigrations(): Promise<string[]> {
  const pool = getPool();
  const result = await pool.query(
    'SELECT name FROM _migrations ORDER BY id ASC'
  );
  return result.rows.map((row) => row.name);
}

function getMigrationFiles(): string[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
    .sort();
}

async function migrateUp() {
  await ensureMigrationsTable();
  const applied = await getAppliedMigrations();
  const files = getMigrationFiles();
  const pool = getPool();

  let count = 0;
  for (const file of files) {
    const name = file.replace('.sql', '');
    if (applied.includes(name)) continue;

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
    logger.info(`Applying migration: ${name}`);

    await pool.query('BEGIN');
    try {
      await pool.query(sql);
      await pool.query('INSERT INTO _migrations (name) VALUES ($1)', [name]);
      await pool.query('COMMIT');
      count++;
    } catch (err) {
      await pool.query('ROLLBACK');
      logger.error(`Migration failed: ${name}`, { error: err });
      throw err;
    }
  }

  logger.info(count > 0 ? `Applied ${count} migration(s)` : 'No new migrations');
}

async function migrateDown() {
  await ensureMigrationsTable();
  const applied = await getAppliedMigrations();
  if (applied.length === 0) {
    logger.info('No migrations to rollback');
    return;
  }

  const last = applied[applied.length - 1];
  const downFile = `${last}.down.sql`;
  const downPath = path.join(MIGRATIONS_DIR, downFile);
  const pool = getPool();

  if (!fs.existsSync(downPath)) {
    throw new Error(`No down migration found: ${downFile}`);
  }

  const sql = fs.readFileSync(downPath, 'utf-8');
  logger.info(`Rolling back migration: ${last}`);

  await pool.query('BEGIN');
  try {
    await pool.query(sql);
    await pool.query('DELETE FROM _migrations WHERE name = $1', [last]);
    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK');
    logger.error(`Rollback failed: ${last}`, { error: err });
    throw err;
  }
}

async function main() {
  const direction = process.argv[2];
  try {
    if (direction === 'down') {
      await migrateDown();
    } else {
      await migrateUp();
    }
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  logger.error('Migration error', { error: err });
  process.exit(1);
});
