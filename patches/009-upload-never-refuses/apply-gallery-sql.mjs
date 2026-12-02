#!/usr/bin/env node
// Patch 009 — gallery SQL patcher (one-shot).
//
// Drops the database's one-copy rule for uploads and replaces it with
// a plain lookup index, so the same file can be uploaded twice:
//
//   DROP INDEX  "UQ_assets_owner_checksum"          (unique, the veto)
//   CREATE INDEX "IDX_assets_owner_checksum"        (same columns and
//     ON "assets" ("ownerId", "checksum")            partial condition,
//     WHERE ("libraryId" IS NULL)                    NOT unique)
//
// Why this exists: patch 009's repository edits alone broke uploads
// (see patches/009-upload-never-refuses/README.md and
// CONSTRAINT-AUDIT.md in the same folder). The upload flow inserts
// blind and relies on this unique index to detect duplicates; with
// the index present the repository must answer its lookups, and with
// the index gone the lookups can safely say "no duplicate" forever.
// The two halves ship together or not at all, and this service is
// what guarantees the order: docker-compose.patches.yml makes
// immich-server wait for this service to complete successfully
// before it starts.
//
// Idempotent: every run checks pg_indexes first, acts only on what
// is missing, then verifies the end state and fails loudly if it is
// not exactly: unique index ABSENT, plain index PRESENT. Safe on
// every `up`, and it re-applies itself after a database restore.
//
// Environment (same names as the gallery's own .env):
//   DB_HOSTNAME        default "database" (the compose service name)
//   DB_PORT            default 5432
//   DB_USERNAME        default "postgres"
//   DB_PASSWORD        required - read from the .env via compose
//   DB_DATABASE_NAME   default "immich"

import { createRequire } from 'node:module';

const require = createRequire('/usr/src/app/server/package.json');
let Client;
try {
  ({ Client } = require('pg'));
} catch {
  ({ Client } = await import('pg'));
}

const UNIQUE_INDEX = 'UQ_assets_owner_checksum';
const PLAIN_INDEX = 'IDX_assets_owner_checksum';

const config = {
  host: process.env.DB_HOSTNAME || 'database',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE_NAME || 'immich',
};

if (!config.password) {
  console.error('PATCH 009 FAILED: DB_PASSWORD is not set. The gallery-sql-patcher service needs the DB_* values from the .env next to docker-compose.yml (compose passes them through).');
  process.exit(1);
}

async function connectWithRetry() {
  let lastError;
  for (let attempt = 1; attempt <= 30; attempt++) {
    const client = new Client(config);
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      await client.end().catch(() => {});
      console.log(`patch 009: database not ready (attempt ${attempt}/30): ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw lastError;
}

const client = await connectWithRetry();
try {
  // No schema filter: index names are what matter here, and a
  // current_schema() filter can hide indexes from a connecting user
  // whose search_path differs from the app's.
  const { rows } = await client.query(
    'SELECT indexname FROM pg_indexes WHERE indexname = ANY($1)',
    [[UNIQUE_INDEX, PLAIN_INDEX]],
  );
  const present = new Set(rows.map((r) => r.indexname));

  if (present.has(UNIQUE_INDEX)) {
    console.log(`patch 009: dropping unique index ${UNIQUE_INDEX} (the one-copy rule)...`);
    await client.query(`DROP INDEX "${UNIQUE_INDEX}"`);
    console.log('patch 009: unique index dropped. No data was touched - an index is a lookup structure, not rows.');
  } else {
    console.log(`patch 009: unique index ${UNIQUE_INDEX} already absent - nothing to drop.`);
  }

  if (!present.has(PLAIN_INDEX)) {
    // The asset table's real name is discovered, not assumed: the
    // shipped migration DDL says "assets", but a live database
    // created by an earlier version can hold the same indexes on a
    // table named "asset" - and CREATE INDEX with the wrong name
    // dies with 'relation does not exist' (seen on Penny's PC,
    // 2026-12-02, after the drop itself had already succeeded).
    // A sibling checksum index that always exists names the table.
    const probe = await client.query(
      "SELECT tablename FROM pg_indexes WHERE indexname = 'asset_checksum_idx' OR indexname = 'asset_ownerId_libraryId_checksum_idx' LIMIT 1",
    );
    const tableName = probe.rows[0]?.tablename;
    if (!tableName) {
      console.error('PATCH 009 FAILED: could not discover the asset table name from pg_indexes (no sibling checksum index found). The unique index state is: ' + (present.has(UNIQUE_INDEX) ? 'still present' : 'already dropped') + '. Nothing else was changed.');
      process.exit(1);
    }
    console.log(`patch 009: creating plain lookup index ${PLAIN_INDEX} on table "${tableName}"...`);
    await client.query(
      `CREATE INDEX IF NOT EXISTS "${PLAIN_INDEX}" ON "${tableName}" ("ownerId", "checksum") WHERE ("libraryId" IS NULL)`,
    );
    console.log('patch 009: plain index in place - checksum lookups stay fast, duplicates stay allowed.');
  } else {
    console.log(`patch 009: plain index ${PLAIN_INDEX} already present.`);
  }

  const check = await client.query(
    'SELECT indexname FROM pg_indexes WHERE indexname = ANY($1)',
    [[UNIQUE_INDEX, PLAIN_INDEX]],
  );
  const endState = new Set(check.rows.map((r) => r.indexname));
  if (endState.has(UNIQUE_INDEX) || !endState.has(PLAIN_INDEX)) {
    console.error(`PATCH 009 FAILED: unexpected end state. ${UNIQUE_INDEX} present: ${endState.has(UNIQUE_INDEX)}; ${PLAIN_INDEX} present: ${endState.has(PLAIN_INDEX)}. Expected: unique absent, plain present.`);
    process.exit(1);
  }
  console.log('patch 009: verified - one-copy rule is gone, plain lookup index is in place. Uploads may duplicate freely.');
} finally {
  await client.end();
}
