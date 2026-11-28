// Shared helper for running a real local Postgres instance without Docker,
// using the `embedded-postgres` package (downloads/ships real Postgres
// binaries per-platform, including Windows). Used by:
//   - scripts/dev-db.mjs      (equivalent of `docker-compose up` for dev)
//   - tests/globalSetup.mjs   (spins up a throwaway Postgres for the test suite)
//
// This is a *fallback* for machines without Docker installed. When Docker is
// available, prefer `docker compose up` against docker/docker-compose.yml,
// which is the canonical way to run Postgres for this project.
import fs from 'fs';
import path from 'path';
import EmbeddedPostgres from 'embedded-postgres';

export async function createLocalPostgres({ dataDir, port, user, password, persistent }) {
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user,
    password,
    port,
    persistent,
    authMethod: 'password',
  });

  const alreadyInitialised = fs.existsSync(path.join(dataDir, 'PG_VERSION'));

  if (!alreadyInitialised) {
    await pg.initialise();
  }

  await pg.start();

  return pg;
}

export async function ensureDatabase(pg, databaseName) {
  try {
    await pg.createDatabase(databaseName);
  } catch (err) {
    // 42P04 = duplicate_database - fine, it already exists.
    if (!(err && err.code === '42P04')) {
      throw err;
    }
  }
}
