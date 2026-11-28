#!/usr/bin/env node
// Local-dev Postgres without Docker. Equivalent of `docker compose up` for
// machines that don't have Docker installed. Reads connection details from
// .env (falling back to .env.example's defaults) so the rest of the app
// (migrations, seeders, API server) just works unmodified.
//
// Usage: npm run db:local   (from /server)
// Stop with Ctrl+C - data persists in server/.devdata/pg between runs.
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createLocalPostgres, ensureDatabase } from './local-db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(serverRoot, '.env') });
dotenv.config({ path: path.join(serverRoot, '.env.example') });

const dataDir = path.join(serverRoot, '.devdata', 'pg');
const port = Number(process.env.DB_PORT || 5432);
const user = process.env.DB_USER || 'dineflow';
const password = process.env.DB_PASSWORD || 'dineflow_dev_password';
const databaseName = process.env.DB_NAME || 'dineflow_dev';

async function main() {
  console.log(`[dev-db] Starting embedded Postgres 16 on port ${port} (data dir: ${dataDir}) ...`);
  const pg = await createLocalPostgres({ dataDir, port, user, password, persistent: true });
  await ensureDatabase(pg, databaseName);
  console.log(`[dev-db] Postgres is up. Database "${databaseName}" ready.`);
  console.log('[dev-db] Connection: postgres://' + user + ':***@localhost:' + port + '/' + databaseName);
  console.log('[dev-db] Leave this running, then in another terminal run:');
  console.log('           npm run db:migrate && npm run db:seed && npm run dev');
  console.log('[dev-db] Press Ctrl+C to stop.');

  const shutdown = async () => {
    console.log('\n[dev-db] Stopping Postgres...');
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[dev-db] Failed to start:', err);
  process.exit(1);
});
