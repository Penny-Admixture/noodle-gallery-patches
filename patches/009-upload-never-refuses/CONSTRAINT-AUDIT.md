# Constraint audit — the asset checksum uniqueness rule (2026-12-02)

**Question Penny asked:** dropping the database rule that forbids two
assets with the same checksum — so an upload can be a true second copy
("upload it twice") — what leans on that rule, and is dropping it safe?

**Method.** Every claim below is read out of the compiled server code
of the exact running version — the published
`ghcr.io/open-noodle/gallery-server:v5.11.1` image, pulled apart at
`~/workspace/gallery-008/rootfs` (server code under
`usr/src/app/server/dist/`). File paths below are relative to that
`dist/` folder. The fork's TypeScript source was not separately
cloned: the compiled JS plus the shipped schema/migrations are the
authoritative record of what actually runs, and both are complete in
the image. (TypeScript line numbers in the fork repo will differ
slightly from the compiled ones cited here.)

**Verdict up front: GO WITH CARE.** The rule is one unique index.
Exactly one code path truly depends on it (the upload error-recovery
path that killed patch 009), and that dependence disappears the
moment the index is gone — provided the index is dropped **before**
(or in the same maintenance step as) re-applying 009's repository
edits, never after. Storage is fully per-asset: two copies would be
two independent files, and deleting one cannot break the other. The
Duplicates utility does not use checksums at all. The real costs are
a permanent schema-drift warning in the startup log and a standing
caution at future version upgrades — both documented in §5.

---

## 1. The constraint

It is not a table constraint. It is a **unique index**, one of two
checksum indexes on the asset table:

| | Upload side (the one that matters) | Library side |
|---|---|---|
| Name | `UQ_assets_owner_checksum` | `UQ_assets_owner_library_checksum`, renamed by a later migration to `asset_ownerId_libraryId_checksum_idx` |
| Columns | `ownerId`, `checksum` | `ownerId`, `libraryId`, `checksum` |
| Partial condition | `WHERE "libraryId" IS NULL` | `WHERE "libraryId" IS NOT NULL` |
| Governs | Everything uploaded (web, mobile, shared-link) | External-library assets only |

Schema of record, `schema/tables/asset.table.js:190-199`:

```js
Index({
    name: ASSET_CHECKSUM_CONSTRAINT,
    columns: ['ownerId', 'checksum'],
    unique: true,
    where: '"libraryId" IS NULL',
}),
Index({
    columns: ['ownerId', 'libraryId', 'checksum'],
    unique: true,
    where: '"libraryId" IS NOT NULL',
}),
```

Creating DDL, `schema/migrations/1744910873969-InitialMigration.js:244-245`
(the table was later renamed `assets` → `asset`; the upload index kept
its name — `schema/migrations/1752267649968-StandardizeNames.js:286`
renames only the library index, and :564 re-states the upload index's
definition against the renamed table):

```sql
CREATE UNIQUE INDEX "UQ_assets_owner_library_checksum" ON "assets" ("ownerId", "libraryId", "checksum") WHERE ("libraryId" IS NOT NULL);
CREATE UNIQUE INDEX "UQ_assets_owner_checksum"        ON "assets" ("ownerId", "checksum")              WHERE ("libraryId" IS NULL);
```

The name the code checks for is a constant,
`utils/database.js:60-62`:

```js
export const ASSET_CHECKSUM_CONSTRAINT = 'UQ_assets_owner_checksum';
export const isAssetChecksumConstraint = (error) => error?.constraint_name === ASSET_CHECKSUM_CONSTRAINT;
```

Note what the partial condition means: the rule is **per owner**, and
only over non-library assets. The same file uploaded by two different
users was never blocked; the same file in an external library is a
different index (and, see §2c, a different kind of checksum entirely).

## 2. Everything that leans on it

### 2a. `isAssetChecksumConstraint` — definition and ALL callers

Definition above (`utils/database.js:62`): it matches the Postgres
error's `constraint_name` against `UQ_assets_owner_checksum`. Exactly
three call sites in the whole server:

1. **`services/asset-media.service.js:158`** — the upload flow's
   error recovery. **This is the load-bearing one** (see §2c).
2. **`services/metadata.service.js:628`** — the motion-photo (Live
   Photo) extraction race guard (see §2c).
3. **`utils/database.js:34`** — the Kysely query logger *suppresses*
   error logging for this constraint (and two other expected-error
   kinds). Purely cosmetic: if the index is dropped, this branch
   simply never matches again.

### 2b. Lookups that assume at most one row per checksum

All in `repositories/asset.repository.js`:

- **`getByChecksum({ownerId, libraryId, checksum})`** (:434-443) —
  `limit(1)` + `executeTakeFirst()`. Used only by the motion-photo
  path (`services/metadata.service.js:603, 631`). A `limit(1)` lookup
  is *tolerant* of multiples — it returns one of them — so it does
  not break if duplicates exist; it just picks one.
- **`getUploadAssetIdByChecksum(ownerId, checksum)`** (:471-490) —
  `limit(1)` + `executeTakeFirst()` on live assets, then the
  tombstone fallback (removed by patch 008). Callers:
  the upload interceptor (`middleware/asset-upload.interceptor.js:25`),
  the service wrapper (`services/asset-media.service.js:23-31`), and
  the upload recovery path (`services/asset-media.service.js:159`).
  Also tolerant of multiples by construction (`limit(1)`).
- **`getByChecksums` / `_getByChecksumsWithTombstones`** (:444-470) —
  returns *all* matching rows; its only caller is
  `bulkUploadCheck` (`services/asset-media.service.js:212`), which
  builds a map keyed by checksum hex. With two live rows for one
  checksum the map would keep the last one — a display-level detail
  in a check that patch 009 bypasses anyway.
- **`findLivePhotoMatch`** (:492+) — matches on `livePhotoCID`, not
  checksum; `limit(1)`; unaffected.

**Upserts / ON CONFLICT on checksum:** none against the asset table.
Every `onConflict` in `asset.repository.js` targets `assetId` (files,
exif) or `(assetId, key)` (metadata). The only checksum-keyed
`onConflict` in the server is on the *tombstone table itself*
(`gallery/repositories/gallery-duplicate.repository.js:39-48`,
upserting on its `(ownerId, checksum)` primary key) — fork machinery,
independent of the asset index.

### 2c. Insert paths into the asset table

Every insert funnels through two repository methods —
`AssetRepository.create` (`repositories/asset.repository.js:273`,
single row) and `createAll` (:279, bulk). Exactly three callers:

1. **Web / mobile / shared-link upload** —
   `AssetMediaService.uploadAsset` (`services/asset-media.service.js:110`).
   **Catch-the-constraint, no check-first.** The service inserts the
   asset row blind; the surrounding `catch` (:150-175) checks
   `isAssetChecksumConstraint(error)` (:158), then calls
   `getUploadAssetIdByChecksum` (:159) to find the existing asset and
   return a graceful `DUPLICATE` — and if that lookup finds nothing,
   it logs `Error locating duplicate for checksum constraint` and
   throws `InternalServerErrorException`. That is precisely the 500
   Penny hit under patch 009: the index fired, the lookup had been
   disabled, the recovery path concluded corruption.
   Two *pre*-checks exist but are advisory: the upload interceptor
   (header checksum → `DUPLICATE` short-circuit before the file is
   even read) and `bulkUploadCheck` (the client's pre-flight). The
   insert itself relies on the database.
   *If the index is dropped:* the insert simply succeeds. The catch
   branch becomes unreachable for duplicates (the error it matches
   can no longer occur), and 009's disabled lookup is never called
   on this path. This is why order matters (§6).
2. **External-library import** —
   `LibraryService.handleSyncFiles` (`services/library.service.js:207`,
   via `createAll`). Library assets carry a `libraryId`, so they fall
   under the *other* index — and their "checksum" is not a content
   hash at all: `processEntity` (:297-312) sets
   `checksum = sha1("path:" + assetPath)` (`ChecksumAlgorithm.sha1Path`).
   The library index therefore enforces one asset per
   (owner, library, **path**), not per content. Dropping the upload
   index does not touch library behavior in any way.
3. **Motion-photo video extraction** —
   `MetadataService` (`services/metadata.service.js:603-631`).
   **Check-first, catch as race guard.** It looks up
   `getByChecksum` first; only if absent does it insert the hidden
   motion-video asset (:608); if the insert throws the checksum
   constraint (a concurrent extraction won the race), it catches
   (:628), re-fetches (:631), and carries on with the existing asset.
   *If the index is dropped:* the catch never fires; two *simultaneous*
   extractions of the same motion photo could both insert, leaving an
   extra hidden motion asset. Rare, benign, self-limiting (extraction
   is per-asset and normally runs once) — noted for completeness, not
   a blocker.

There is no separate sync-endpoint insert path: mobile sync uploads
go through the same `uploadAsset`; delta sync is read-only.

### 2d. The fork's duplicate machinery

- **Tombstone writes** (`gallery/repositories/gallery-duplicate.repository.js`):
  `createChecksumTombstones` inserts `(assetId, ownerId, checksum)`
  rows for trashed assets when a duplicate group is resolved (called
  from the fork's resolve hook, `gallery/utils/duplicate-resolve.js:4`,
  invoked at `services/duplicate.service.js:128`). The tombstone
  table has its **own** primary key `(ownerId, checksum)`
  (`schema/migrations-gallery/1775100000000-AddAssetDuplicateChecksum.js`)
  — it does not depend on the asset index. After patch 008 nothing
  reads tombstones on an upload path, so the writes are inert either
  way; dropping the asset index changes nothing here.
- Nothing in the fork machinery assumes one live asset per checksum;
  its grouping is by `duplicateId`, which brings us to §4.

## 3. Storage — two copies are two independent files

**Originals.** An upload is written to disk *before* any asset row
exists, under a fresh random UUID name:
`middleware/file-upload.interceptor.js:98` assigns
`file.uuid = randomUUID()`, and
`AssetMediaService.getUploadFilename` (`services/asset-media.service.js:60-68`)
returns `${file.uuid}${extension}`, in a folder nested by that UUID
(:70-77). The checksum plays no part in the path. Two uploads of the
same bytes → two UUIDs → two files.

- If a remote (S3) write backend is configured,
  `moveUploadToBackend` (`gallery/utils/backend-media-server.js:195-205`)
  re-keys the original to `upload/<ownerId>/…/<asset.id><ext>` —
  per-**asset-id**. On a plain disk install (Penny's) it is a no-op
  and the UUID path stands.
- If the **storage template** is enabled, originals are later moved
  to a template path built from the original filename
  (`services/storage-template.service.js:119, 149, 210-300`). On a
  name collision the mover appends `+1`, `+2`, … in a loop (:285-300)
  — the "taken" test is pure existence, disk or S3
  (`gallery/utils/storage-template-s3.js:21-37`), with no checksum
  sharing. So even templated, the second copy lands as
  `name+1.jpg`, a real second file. (Whether Penny's install has the
  template enabled is a config value in her database — unverified
  here, and immaterial: both branches end at independent files.)

**Thumbnails / previews / encoded video.**
`cores/storage.core.js:57-63`: filenames are
`${asset.id}_${fileType}.${format}` and `${asset.id}.mp4`, nested by
the first four characters of the asset id (`getNestedPath`, :260-264).
Per-asset-id again.

**Deletion.** Asset deletion queues file deletions for that asset's
own recorded paths. Since no two assets ever share a path (UUID,
asset-id, or `+N`-suffixed template name), **deleting one copy cannot
delete or corrupt the other copy's file.** The backup-against-damage
property Penny wants is real at the file level. (Both copies still
live on the same drive — this protects against a file going bad, not
against the drive dying; the off-site originals remain the answer to
that, as noted in the 009 README.)

## 4. The Duplicates utility with two live copies

The utility **does not group by checksum at all.** Detection
(`services/duplicate.service.js:254-301`) runs a background job per
asset that searches for *visually similar* assets by CLIP embedding
distance (`repositories/duplicate.repository.js:130-155`:
`smart_search.embedding <=> embedding`, distance ≤ a configured
maximum, same owner/type, not stacked/deleted) and stamps the group
with a shared `duplicateId` (:302-319, `duplicate.repository.js:156-163`).
Listing groups (`duplicate.repository.js:30-63`) is by `duplicateId`
with a `json_array_length > 1` filter.

Consequences with the index dropped:

- Two byte-identical copies have embedding distance 0, so they are
  grouped and presented in the Duplicates review — **exactly the
  "ask me later" flow Penny described**, with no code change.
- Nothing in grouping, listing, or cleanup
  (`cleanupSingletonGroups`, :64-81) assumes one live asset per
  checksum; groups of 2+ are the normal case the utility exists for.
- Resolve (`services/duplicate.service.js:68-189`) keeps/trashes the
  assets Penny picks; the fork's hook writes tombstones for the
  trashed ones, which after patch 008 cannot veto anything.

One honest caveat: duplicate *detection* requires the ML duplicate
detection feature to be enabled and embeddings to exist
(`handleSearchDuplicates` skips otherwise). If Penny ever runs the
gallery without the ML container, the review queue simply stays
empty — uploads are unaffected either way.

## 5. Upgrade risk

How migrations run at v5.11.1: at startup the server runs only
*unapplied* migrations (`repositories/database.repository.js:339-360`,
Kysely migrator over the upstream set plus the fork's gallery ledger),
then calls `checkSchemaDrift()` (`services/database.service.js`
initialization, ~:98-118), which compares the code schema against the
live database (`getSchemaDrift`, `database.repository.js:250-270`).

- **Nothing at runtime recreates the index.** Applied migrations are
  never re-run; in the shipped set, the only post-creation mentions
  of this index are `migration_overrides` bookkeeping updates, not
  DDL re-execution.
- **The drift check is warn-only.** A dropped index shows up as a
  drift item (the diff is configured `indexes: { ignoreExtra: true }`
  — extra indexes are ignored, a *missing* one is reported) and the
  server logs `Schema drift detected`-style warnings and starts
  anyway. Expect one warning block in the startup log forever after;
  that is the visible price. (The same drift is what
  `immich-admin schema-check` reports, `services/cli.service.js:42`.)
- **A future version bump is the real risk, and it is specific:**
  if a future release ships a migration that *changes* this index
  (recreates it with different columns/predicate), its
  `CREATE UNIQUE INDEX` would **fail on a database that now contains
  duplicate rows**, and the migration run would error — the upgrade
  would stall until the duplicates were merged or the migration
  worked around. Conversely a future migration that drops/renames it
  without `IF EXISTS` would fail because it is already gone. Neither
  can be verified from v5.11.1 materials — future migrations do not
  exist yet. This aligns with Penny's instinct: **pin v5.11.1 and
  treat any future bump as a deliberate, reviewed event**, checking
  the new migration list for this index name before applying it.
  The patches project's version-exact discipline (008's overlay is
  already v5.11.1-only) points the same way.

## 6. The change itself (only if Penny says go)

**Step 1 — the database (one maintenance moment, ~seconds):**

```sql
-- The veto:
DROP INDEX IF EXISTS "UQ_assets_owner_checksum";

-- Keep checksum lookups fast on a large library (getByChecksum,
-- getUploadAssetIdByChecksum, bulk checks all filter on exactly
-- these columns with the same partial predicate):
CREATE INDEX IF NOT EXISTS "IDX_asset_owner_checksum"
    ON "asset" ("ownerId", "checksum")
    WHERE ("libraryId" IS NULL);
```

Dropping a unique index cannot corrupt data — no rows change; only
the enforcement and one access path are replaced. The plain index
keeps the lookup performance the unique index was also providing.
The library-side index (`asset_ownerId_libraryId_checksum_idx`) is
**left alone**: it governs path-hashed library assets, a different
mechanism Penny has no quarrel with.

**Step 2 — the repository layer:** re-apply patch 009's two edits to
the overlay (the exact code that failed — it failed because the
index still existed, not because the edits were wrong):

- `_getByChecksumsWithTombstones` returns `[]` (bulk pre-check never
  rejects), and
- `getUploadAssetIdByChecksum` returns `undefined` unconditionally
  (the interceptor never short-circuits an upload as DUPLICATE).

**Order is the whole ballgame:** Step 1 must land **before** the 009
overlay serves traffic. With 008 live + index dropped, behavior is
the graceful old dedupe (no errors possible — the recovery path's
error can no longer occur, and its lookup still works). With 009
live + index present, uploads of in-library files 500 (proven on
Penny's PC). No other code change is required: `getByChecksum`
(motion photos), the tombstone writes, and the Duplicates utility
all behave correctly with duplicates present, per §2–§4.

**Durable delivery, in the patches project's existing pattern:**
a second one-shot service beside `gallery-patcher` in
`docker-compose.patches.yml` — call it `gallery-sql-patcher` — using
the derived server image (which contains Node and the same
`postgres` client library the server itself connects with), running
a small script that, on every `up`:

1. Connects with the same `DB_*` environment the server uses.
2. Checks `pg_index` / `pg_indexes` for `UQ_assets_owner_checksum`;
   drops it only if present, and logs loudly either way
   (`PATCH 009-SQL: unique index present, dropping` /
   `…already absent`).
3. Ensures `IDX_asset_owner_checksum` exists (`CREATE INDEX IF NOT
   EXISTS`).
4. Verifies both end-state facts and exits non-zero with a clear
   message if the end state is not what it should be — the repo's
   fail-loudly contract.

Idempotent and safe on every `up`, including after a database
restore (a restored/fresh database would have the unique index
again; the one-shot removes it before it can veto anything, and
because it runs alongside the server start, the runbook step is:
`up` first with the SQL patcher, confirm its log line, then the 009
overlay is already in the same derived image — see the ordering note
above; in practice the compose `up` that introduces both should be
done while Penny is not mid-upload, and verified with one test
re-upload of an in-library file).

**Not touched, deliberately:** the `migration_overrides` row for
this index. No reader for that table exists in the shipped server
outside the migration files themselves; its consumer is the fork's
migration-generation tooling. Deleting the row might or might not
influence a future generated migration — **unverified** — and the
safe posture is to leave bookkeeping we don't fully understand
exactly as it is, and to gate future upgrades on a human review of
the migration list instead (§5).

## Unverified items (flagged, not guessed)

- Fork TypeScript sources were not cloned; all evidence is the
  compiled JS + shipped migrations of the exact running image.
- Whether Penny's install has the storage template enabled, and
  whether she uses external libraries or an S3 backend — config
  facts on her PC. The audit covers every branch; the verdict is
  the same on all of them.
- How library scan decides which paths are "new" upstream of
  `createAll` was not fully traced; what is verified is that library
  checksums are path hashes, so content duplication is not what the
  library index governs.
- `psql` availability inside the server image was not checked; the
  proposed one-shot uses the Node `postgres` client that ships with
  the server, which is present by construction.
- Future-version migration behavior cannot be verified from
  v5.11.1 materials; §5 states the risk from the mechanism, not
  from a seen future migration.
