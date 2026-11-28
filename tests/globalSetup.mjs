// Vitest global setup: boots a real, throwaway Postgres 16 instance (via
// embedded-postgres - no Docker required) for the integration test suite,
// runs the actual migrations and seeders against it, and tears it down
// afterwards. Tests exercise the real Sequelize models against a real
// Postgres server, not a mock.
import path from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import dotenv from 'dotenv';
import { createLocalPostgres, ensureDatabase } from '../scripts/local-db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(serverRoot, '.env.test') });

const dataDir = path.join(serverRoot, '.test-pgdata');
const port = Number(process.env.DB_PORT);
const user = process.env.DB_USER;
const password = process.env.DB_PASSWORD;
const databaseName = process.env.DB_NAME;

const sequelizeCliEntry = path.join(serverRoot, 'node_modules', 'sequelize-cli', 'lib', 'sequelize');

function runCli(args) {
  execFileSync(process.execPath, [sequelizeCliEntry, ...args], {
    cwd: serverRoot,
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'inherit',
  });
}

export async function setup() {
  console.log('[test-db] Starting embedded Postgres for the test suite...');
  const pg = await createLocalPostgres({ dataDir, port, user, password, persistent: false });
  await ensureDatabase(pg, databaseName);

  console.log('[test-db] Running migrations...');
  runCli(['db:migrate']);

  console.log('[test-db] Running seeders...');
  runCli(['db:seed:all']);

  console.log('[test-db] Ready.');

  return async function teardown() {
    console.log('[test-db] Stopping embedded Postgres and discarding test data...');
    await pg.stop();
  };
}
