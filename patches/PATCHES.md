# Patch manifest — noodle-gallery-patches

Every patch in this repo, in apply order: what it touches upstream, why,
and how brittle it is. "Brittle" = how likely an upstream release is to
break it, and how we find out when it does.

The maintenance contract: **a patch that stops applying fails loudly** —
at `docker build` time, or in the patcher's exit code and logs. Nothing
in this repo fails silently. If a build goes green, the patches are in.

Upstream: `open-noodle/gallery` (the Noodle Gallery fork of Immich).
Pinned version: **v5.11.1**. Every path and selector below was read out
of the fork's source at that tag with `gh-fetch.py`, not guessed.

---

## 001 — Outlook Sunset theme

- **What:** sets the server's Custom CSS (`theme.customCss`) to
  `assets/outlook-sunset.css` — dark charcoal, white text, teal accents,
  the sunset-gradient stripe across the top, flower logo in the navbar.
- **Touches upstream files:** none. Custom CSS lives in the server's
  system config (database), not in any file, so there is nothing to
  COPY. The patch ships the CSS + an applier (`apply-theme.mjs`) inside
  the derived image, and a one-shot compose service runs the applier
  against the server API once the server is healthy.
- **Upstream surface it depends on** (verified in fork source v5.11.1):
  - `PUT /api/system-config` — `server/src/controllers/system-config.controller.ts`
    (`@Put()`, admin + `SystemConfigUpdate` permission)
  - `updateAdminConfig` — `server/src/services/system-config.service.ts`
  - the `theme.customCss` config field; auth via the `x-api-key` header
  - the applier GETs the full config, changes only `theme.customCss`,
    PUTs the full config back, then GETs again and compares — the same
    request shape the admin UI sends.
- **Brittleness: LOW.** The API and the config field are public,
  versioned surface. What to re-check on an upstream bump: the route,
  the field name, and that API keys still authenticate with `x-api-key`.
- **Failure mode:** the patcher exits 1 with the reason in its logs
  (`docker compose logs gallery-patcher`). The gallery itself still runs
  — it just keeps whatever theme it already had.
- **Detail:** `patches/001-outlook-sunset-theme/README.md`

## 002 — Logo swap

- **What:** replaces all 8 logo files in the built web client with
  Penny's art — the spirograph flower in the square slots, a lightened
  flower variant in the dark square slots, the stacked 1009 collage in
  the wide slots. This includes the login page, which Custom CSS
  cannot fully reach.
- **Touches upstream files:** 8 files in `/build/www/` inside the
  gallery-server image:
  `gallery-logo-mark.svg`, `gallery-logo-mark-dark.svg`,
  `gallery-logo-inline-light.svg`, `gallery-logo-inline-dark.svg`,
  `gallery-logo-stacked.svg`, `gallery-logo-stacked-dark.svg`,
  `gallery-loader.svg`, `gallery-loader-dark.svg`.
- **Why those paths are stable** (verified in fork source v5.11.1):
  - `web/src/lib/components/shared-components/Logo.svelte` builds the
    logo `src` from exactly these 8 root-relative filenames, chosen by
    variant (icon / inline / stacked / transparent) and light/dark.
  - The files live in `web/static/`, which SvelteKit copies **verbatim**
    into the build output — no content hashing (unlike the JS/CSS under
    `_app/immutable/assets/`, whose names change every build).
  - `server/Dockerfile` copies the web build into the server image at
    `/build/www` (`COPY --from=web /usr/src/app/web/build /build/www`).
  - All 8 files were confirmed present in `web/static/` at v5.11.1.
  - Login page usage verified in
    `web/src/lib/components/layouts/AuthPageLayout.svelte`: the blurred
    backdrop is `/gallery-logo-mark.svg`, and the card header is
    `<Logo variant="icon" transparent>` → the `gallery-loader*.svg`
    files. Both are covered by this patch.
- **Brittleness: LOW–MEDIUM.** Stable as long as upstream keeps the
  static-file layout and the Logo component's filename table. The
  Dockerfile checks all 8 files exist **before** overwriting any of
  them and fails the build with a named file if one is gone — so a
  breaking upstream change is a loud build failure, never a silent
  stock logo.
- **What to re-check on an upstream bump:** the 8 filenames in
  `Logo.svelte`, and the `/build/www` path in `server/Dockerfile`.
- **Detail:** `patches/002-logo-swap/README.md`

## 008 — Tombstone no-veto

- **What:** removes both tombstone read paths from the server's asset
  repository, so an upload can only be refused as a duplicate by a
  file that is actually in the library. The fork keeps a tombstone
  table (`asset_duplicate_checksum`) of checksums trashed during past
  duplicate-group resolutions, and both upload duplicate checks
  consulted it — `getByChecksums` (via `_getByChecksumsWithTombstones`,
  feeding `AssetMediaService.bulkUploadCheck`) and the
  `getUploadAssetIdByChecksum` fallback. A tombstone hit returned the
  trashed asset's id and the upload was refused — forever, until the
  kept asset was deleted. With this patch, `getByChecksums` queries
  the asset table only and `getUploadAssetIdByChecksum` returns
  undefined when no live asset matches. Tombstone WRITES are
  untouched (they become inert data). True byte-identical duplicates
  of files still in the library still dedupe — that is Penny's
  definition of a duplicate, and it is preserved.
- **Touches upstream files:** one file inside the gallery-server
  image: `/usr/src/app/server/dist/repositories/asset.repository.js`
  (the compiled form of `server/src/repositories/asset.repository.ts`).
- **Delivery:** a compiled-JS overlay in the derived image — no
  from-source build. The Dockerfile COPYs
  `patches/008-tombstone-no-veto/overlay/asset.repository.js` over the
  upstream file, then a RUN guard fails the build loudly if the
  placed file is missing/empty or still references
  `asset_duplicate_checksum`. The stale `.js.map` beside it is
  harmless: source maps feed stack traces only, never execution.
- **Brittleness: MEDIUM — version-exact.** The overlay file is the
  v5.11.1 build of that one file with two edits; it is exact for the
  pinned version and must be REGENERATED on every upstream bump,
  never carried forward. Regeneration procedure: pull the new
  gallery-server image, lift `dist/repositories/asset.repository.js`
  out of it, re-apply the two edits (delete the tombstone query from
  `_getByChecksumsWithTombstones` so it returns the asset-table query
  only; delete the tombstone fallback in
  `getUploadAssetIdByChecksum` so it returns undefined), then verify:
  `node --check` passes and a grep for `asset_duplicate_checksum`
  returns zero hits. If upstream restructured those functions, the
  source patch in `patches/008-tombstone-no-veto/` is the reference
  for what the edits must achieve.
- **Failure mode:** the Dockerfile guard stops the build with a named
  reason — the derived image is never produced with a half-applied
  or stale 008.
- **Detail:** `patches/008-tombstone-no-veto/README.md`

---

## 009 — Upload never refuses (Penny, 2026-12-02)

- **What:** uploads are never refused as duplicates — not for
  tombstoned files (008) and not for live ones either. Every upload
  creates its own asset, even a byte-identical copy of a file already
  in the library. Penny's ruling: sometimes she wants a file twice,
  and a second copy is a backup against file damage, not an error.
  Duplicate review is a later, separate, ask-first step (the
  Duplicates utility), never a gate at upload time.
- **Two halves, ship together or not at all:**
  1. **Database:** the unique index `UQ_assets_owner_checksum` on
     `assets ("ownerId", "checksum") WHERE "libraryId" IS NULL` —
     the one-copy rule — is dropped and replaced by a plain
     non-unique index `IDX_assets_owner_checksum` (same columns and
     condition) so checksum lookups stay fast. Dropping an index
     changes no rows. Delivered by the `gallery-sql-patcher`
     one-shot compose service
     (`patches/009-upload-never-refuses/apply-gallery-sql.mjs`):
     idempotent, checks `pg_indexes` first, verifies the end state,
     fails loudly otherwise, re-applies after a database restore.
     `immich-server` is gated on it
     (`service_completed_successfully`) so the index is always gone
     before the server takes an upload.
  2. **Server code:** the compiled-JS overlay (same file as 008,
     `patches/008-tombstone-no-veto/overlay/asset.repository.js`)
     makes `getByChecksums` return an empty list and
     `getUploadAssetIdByChecksum` return undefined unconditionally.
- **Why both halves:** the first 009 attempt shipped the server half
  alone and every already-in-library upload 500'd — the upload flow
  catches the unique-index violation and needs the repository lookup
  to report a graceful duplicate. With the index gone that recovery
  path never fires and the lookups can safely say "no duplicate"
  forever. Full story: `patches/009-upload-never-refuses/README.md`;
  full audit: `patches/009-upload-never-refuses/CONSTRAINT-AUDIT.md`.
- **Verified by the audit:** the constraint's only load-bearing
  dependent is that upload recovery path; storage is per-asset
  (fresh random filename per upload, per-asset thumbnails), so two
  copies are fully independent files — deleting one cannot break
  the other; the Duplicates utility does not group by checksum, so
  two live copies simply appear in its review queue unchanged.
- **Standing costs:** a true duplicate takes real disk space (its
  own copy + thumbnails); both copies live on the same drive, so
  this protects against a file going bad, not the drive dying; the
  server logs a schema-drift warning at startup (the index it
  expects is gone — harmless, warn-only); any future version bump
  must be hand-checked for `UQ_assets_owner_checksum` before it
  runs, because a migration recreating it would fail over duplicate
  data. The fork stays pinned at v5.11.1.
- **Brittleness:** the overlay is version-exact (008's rules); the
  SQL half is name-based and survives anything that keeps the index
  names meaningful.

## Not patches (and why)

- **Profile avatar picture** — already built into the app (open a photo
  → ••• → "Set as profile picture"). Nothing to patch.
- **Mobile app logo/theme** — web-side patches cannot reach the mobile
  app. Out of scope, permanently, for this repo.
- **Server behavior** — was true until 008: no patch touched the
  gallery-server code. Patch 008 (tombstone no-veto, above) is the
  first server-code change, delivered as a compiled-JS overlay in the
  derived image with its own entry here, its own loud failure, and
  its own re-check list — the standard this section always required.
