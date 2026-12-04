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

## 010 — No client-side pre-hash (Penny, 2026-12-03)

- **What:** the web uploader no longer hashes files in the browser
  before uploading. Upstream's upload function (the upload-manager
  chunk, `_app/immutable/chunks/DSolfkhv.js` at v5.11.1) computed a
  full SHA-1 of every file in a web worker and called
  `POST /assets/bulk-upload-check` before the upload could start —
  minutes of stall on multi-GB files, for a verdict 008+009 already
  hardwire to "not a duplicate". The patch deletes that block; the
  file uploads immediately. **No server change:** the fork's server
  already computes the real SHA-1 itself while receiving the stream
  and stores it on the asset (see below), so checksums stay real.
- **Verified server flow** (compiled code in the pinned image,
  `/usr/src/app/server/dist/…`):
  - `middleware/file-upload.interceptor.js` —
    `FileUploadInterceptor.handleFile` updates a `createHash('sha1')`
    with every chunk while streaming `assetData` to disk and hands
    the digest to multer's file info.
  - `utils/asset.util.js` — `mapToUploadFile` passes `file.checksum`
    through; `services/asset-media.service.js` — `uploadAsset` stores
    `checksum: file.checksum, checksumAlgorithm: sha1File`.
  - `gallery/utils/upload-guard.js` — `getUploadError` rejects only
    when a client `x-immich-checksum` header is present AND
    mismatches the server digest. The web upload sends no such
    header (verified in the chunk: the FormData carries only
    fileCreatedAt / fileModifiedAt / isFavorite / assetData /
    optional visibility), so no rejection is possible and the server
    digest is authoritative.
  - `middleware/asset-upload.interceptor.js` — with no checksum
    header, the service's `getUploadAssetIdByChecksum` returns
    immediately and the upload proceeds.
- **Touches upstream files:** one file inside the gallery-server
  image: `/build/www/_app/immutable/chunks/DSolfkhv.js`, plus the
  deletion of its precompressed siblings `DSolfkhv.js.br` /
  `DSolfkhv.js.gz` (they hold the unpatched code; a static server
  negotiating precompressed variants falls back to the plain `.js`).
- **Delivery:** compiled-JS overlay, 008's mechanism with 002's
  pre-check: the Dockerfile first verifies the upstream chunk exists
  AND still contains the `assetBulkUploadCheckDto` call (so a renamed
  or reworked chunk fails the build instead of leaving the real chunk
  unpatched), then COPYs
  `patches/010-no-prehash-upload/overlay/DSolfkhv.js` over it, then
  guards: placed file non-empty, `PATCH 010` marker present,
  `assetBulkUploadCheckDto` absent, `.br`/`.gz` siblings removed.
  `build.sh` sha256-verifies the placed chunk inside the image and
  re-checks the siblings' absence. The `hashFile` helper stays
  defined and exported in the chunk (now uncalled by the uploader)
  so no other chunk's import can dangle; the `hash-file` worker file
  stays in the image, simply never spawned by the web uploader.
- **Interaction with 008/009:** none on the server — untouched, and
  they still govern clients that DO send checksums (CLI, mobile app;
  the mobile app is out of this patch's reach, as always). 010 only
  removes the web client's consumer of `bulkUploadCheck`. If 009
  were reverted, web uploads would skip the duplicate pre-screen but
  still be accepted and still get a real server-computed checksum.
- **Brittleness: MEDIUM — version-exact.** The chunk filename is a
  content hash, so the overlay must be REGENERATED on every upstream
  bump, never carried forward. Regeneration procedure: pull the new
  gallery-server image, find the uploader chunk (the one referencing
  `assetBulkUploadCheckDto` and `workers/hash-file-…js`), lift it,
  delete the pre-upload hash + bulkUploadCheck block from the upload
  function, leave the `PATCH 010` marker comment in its place, then
  verify: `node --check` passes, grep for `assetBulkUploadCheckDto`
  returns zero hits, and a byte-compare against the lifted original
  shows the swap is the only difference. Update the chunk filename in
  the Dockerfile, `build.sh`, and this entry.
- **Failure mode:** the Dockerfile guards stop the build with a named
  reason — the derived image is never produced with a half-applied
  or stale 010. One soft edge: a browser may hold the old chunk in
  its HTTP cache after deploy — one hard refresh (Ctrl+F5) clears it
  (the service worker does not precache `_app/immutable`; verified).
- **Detail:** `patches/010-no-prehash-upload/README.md`;
  build record: `patches/010-no-prehash-upload/BUILD-NOTE.md`

## 011 — PMS Gallery branding + build stamp (Penny, 2026-12-03)

- **What:** the app carries Penny's name and its build number. Every
  page title reads `… - PMS Gallery · YYYY.MM.DD.N` (e.g.
  "Photos - PMS Gallery · 2026.12.03.1") — the stamp is Penny's
  format, the date with a dot number after it — and the PWA manifest
  names the app "PMS Gallery". Her reason: without the name and the
  build on the thing itself, you cannot tell what you are looking at.
- **Where the name lives** (recon against the pinned image's web
  build, `build/www/`):
  - The app chrome has NO text wordmark: the Logo component
    (`chunks/BOPc2P9K.js`) only switches an `<img>` between the 8
    `gallery-logo-*.svg` files, and the letterforms inside those
    SVGs are vector paths, not text. The wide slots already carry
    Penny's art via 002. Nothing stock-textual remains in the chrome.
  - The only rendered text name is the page-title suffix: the root
    layout node `_app/immutable/nodes/0.CJrSd8cS.js` sets
    `document.title = `${page} - Noodle Gallery`` — "Noodle Gallery"
    occurs exactly once in that file, and that file is the only
    node/entry file containing it. All other hits in the web build
    are translation strings in locale chunks and
    `.well-known/security.txt`.
  - `index.html` has no `<title>` element (runtime-set); its one
    "Noodle Gallery" is the `<noscript>` fallback, never rendered.
  - `manifest.json` (www root, stable name): `"name": "Noodle
    Gallery"`, `"short_name": "Gallery"` — the PWA name.
- **Touches upstream files:** two files inside the gallery-server
  image: `/build/www/_app/immutable/nodes/0.CJrSd8cS.js` and
  `/build/www/manifest.json`, plus the deletion of their
  precompressed siblings (`.br` / `.gz` — they hold the unpatched
  bytes).
- **Delivery:** two overlays + a build-time stamp.
  `patches/011-pms-branding/overlay/0.CJrSd8cS.js` is the lifted
  v5.11.1 layout node with the single edit `Noodle Gallery` →
  `PMS Gallery · __PMS_BUILD__` (plus a `PATCH 011` marker comment;
  the token occurs exactly once). `overlay/manifest.json` is the
  upstream manifest with `name`/`short_name` set to "PMS Gallery".
  `build.sh` computes the stamp `YYYY.MM.DD.N` (date + per-day
  counter persisted in `.pms-build-state` at the repo root; first
  build of a day is `.1`, same-day rebuilds bump; `CHECK_ONLY` never
  consumes a number) and passes it as the `PMS_BUILD` build-arg; the
  Dockerfile validates its shape and substitutes it into the placed
  node via `node -e`, asserting exactly one placeholder. A bare
  `docker build` without the arg fails this section loudly — the
  stamp only exists when build.sh computes it.
  The Dockerfile pre-checks both targets before COPYing (node exists
  + still carries ` - Noodle Gallery`; manifest exists + still
  carries `"name": "Noodle Gallery"`) and post-guards the placed
  files (placeholder gone, stamped title present, no `Noodle
  Gallery`, marker present, manifest renamed, siblings removed).
  `build.sh` sha256-verifies the placed manifest and grep-verifies
  the stamped node inside the built image.
- **Interaction with other patches:** 002 owns the logo images, 011
  owns the text name (title + manifest) — no overlap. Themes
  (001/012) do not touch the title. Nothing server-side changes.
- **Brittleness: MEDIUM — version-exact for the layout node; LOW for
  the manifest.** The node's content-hashed filename means the
  overlay is regenerated on every upstream bump, never carried
  forward. Regeneration procedure: pull the new gallery-server
  image, find the root layout node under `_app/immutable/nodes/`
  (the one setting the title with the ` - Noodle Gallery` suffix),
  lift it, swap the suffix to ` - PMS Gallery · ` + the placeholder
  token, prepend the `PATCH 011` marker (without spelling the token
  out), then verify: `node --check` passes, exactly one placeholder,
  zero `Noodle Gallery` hits, byte-compare shows the swap is the
  only difference. Rebuild the manifest overlay from the new
  upstream manifest's two name fields. Update the node filename in
  the Dockerfile, `build.sh`, and this entry.
- **Failure mode:** the Dockerfile guards stop the build with a named
  reason — the derived image is never produced with a half-applied,
  unstamped, or stale 011. One soft edge: a browser may hold the old
  layout node in its HTTP cache after deploy — one hard refresh
  (Ctrl+F5) clears it (the service worker does not precache
  `_app/immutable`; verified under 010).
- **Detail:** `patches/011-pms-branding/README.md`;
  build record: `patches/011-pms-branding/BUILD-NOTE.md`

## 012 — Theme pack: 10 new themes (Penny, 2026-12-03)

- **What:** ten more themes for the patch 001 applier, in
  `assets/themes/`: **Lavender Blush** (pale lavender with pink) and
  **Tan & Pink** (tan with pink) — Penny's two named picks —
  plus Rosewater, Peach Sorbet, Seafoam, **Glasshouse** (glassy
  layered blues over a deep blue near-black, the pack's
  glass/deep-blue-glow entry), Ultraviolet, Bubblegum Noir, Plum
  Velvet, and Mocha Rose. All in her taste family: pinks, lavender,
  tan, warm darks, deep blues. Every dark background is a deep
  tinted near-black in the theme's hue — **no pure black anywhere**
  (checked mechanically: no `#000`, no `0 0 0` triplet).
- **Structure:** every file is built on the exact structure of
  `assets/outlook-sunset.css` — same sections, selectors, and
  variable names in the same order; only color values (and the
  header/design comments) differ. Verified mechanically: with
  comments, colors, RGB triplets, and the data-URI normalized out,
  each file's skeleton is byte-identical to outlook-sunset's, and
  the logo data-URI is byte-identical in all 10. Each file is a
  complete light + dark pair, like 001's theme. The files were
  produced by a generator (`patches/012-theme-pack/gen-themes.py`,
  shipped with the patch) from 10 palettes; re-running it
  reproduces all 10 files with identical md5s.
- **Readability (computed, WCAG ratios):** main text 12.83:1 or
  better in light mode and 15.40:1 or better in dark mode across
  the pack (clears AAA 7:1 in both modes, all 10 themes); secondary
  (muted) text 4.92:1 or better light / 7.98:1 or better dark
  (clears AA 4.5:1 in both modes, all 10). Full table in the
  BUILD-NOTE.
- **Touches upstream files:** none. The themes are Custom CSS
  values, set through patch 001's existing applier and the
  server's public system-config API. The Dockerfile COPYs the 10
  files to `/patches/themes/` in the derived image with a RUN
  guard naming any missing file; `build.sh` pre-flight parses all
  10 (tinycss2 where available, brace balance otherwise, exact
  count enforced) and post-build verification checks the placed
  count and a combined sha256. The existing themes are untouched:
  outlook-sunset stays the applier's default, gold stays at
  `/patches/gold-theme.css`.
- **Switching:** set `GALLERY_THEME_CSS=/patches/themes/<name>.css`
  on the `gallery-patcher` service in
  `docker-compose.patches.yml`, re-run the patcher
  (`docker compose -f docker-compose.yml -f docker-compose.patches.yml run --rm gallery-patcher`),
  Ctrl+F5. Full steps, the one-off preview form, and the paths back
  to Outlook Sunset and gold are in
  `patches/012-theme-pack/README.md`. `docker-compose.patches.yml`
  itself is NOT changed by this patch — the variable is set when a
  theme is chosen.
- **Brittleness: LOW.** Pure CSS through 001's public surface; an
  upstream bump affects it only as it affects 001 (the
  system-config route and the fork's CSS variable names — re-check
  with 001). Glasshouse's note: it evokes the glass look with
  layered blues; true backdrop-blur translucency is not reachable
  through these variables and the theme does not claim it.
- **Failure mode:** a missing or corrupt theme file fails the
  build (Dockerfile guard / build.sh pre-flight); a bad theme path
  at switch time fails the patcher loudly (it cannot read the file)
  and the gallery keeps its previous theme. The pack is inert
  until a theme is selected.
- **Detail:** `patches/012-theme-pack/README.md`;
  build record: `patches/012-theme-pack/BUILD-NOTE.md`

## 013 — In-page build stamp (Penny, 2026-12-04)

- **What:** "PMS Gallery · YYYY.MM.DD.N" printed ON the page — a
  small pill hanging from the signature stripe at the top-right of
  the window, on every page, in every 001/012 theme and mode.
  Patch 011 put the name + stamp in the browser tab title and the
  PWA manifest only, and the page renders its name as an image
  (002's art), so 011 changed nothing Penny could see on the page
  — verified live 2026-12-04 against the running server (served
  manifest names the app "PMS Gallery"; the served layout node's
  title code reads ` - PMS Gallery · 2026.12.03.1`; the served
  index.html has no `<title>` element at all). 013 is the visible
  half of 011.
- **How:** every theme the 001 applier can serve (outlook-sunset +
  the 10 pack files) carries a final "Build stamp label" section:
  a `body::after` rule whose `content` holds the label text with a
  placeholder token, styled entirely from the theme's own tokens
  (chrome/text/border variables) so it is byte-identical in all 11
  files (012's skeleton invariant verified intact) and matches any
  theme/mode. Label contrast ≥ 9.85:1 in all 22 theme/mode
  combinations (WCAG AAA). The Dockerfile writes the `PMS_BUILD`
  build-arg — the same arg, from the same `.pms-build-state`
  source, that 011 substitutes into the title — to
  `/patches/pms-build.txt`; patch 001's applier (extended by this
  patch) reads the stamp from that file and substitutes it into
  the CSS before its compare/PUT/verify flow. One stamp, one
  source: tab title and in-page pill cannot disagree. The placed
  theme files keep the placeholder byte-for-byte, so 012's
  combined-sha256 verification stays exact — substitution happens
  at apply time, never in the image's theme files.
- **Touches upstream files:** none. The label lives entirely in
  `theme.customCss`, patch 001's sanctioned channel.
- **Failure mode:** placeholder missing from a placed theme file
  or a malformed stamp file → the Dockerfile guards stop the
  build naming the file; placeholder count ≠ 1 in a repo theme
  file → build.sh pre-flight step 2c fails; stamp file missing or
  malformed at apply time → the applier exits 1 and applies
  nothing (the raw placeholder can never reach the page).
  Post-build, build.sh verifies the stamp file's contents and the
  placeholder's presence in all 11 placed files.
- **Known limits:** the preserved gold theme predates 013 and
  carries no label (verbatim backup — the applier skips
  substitution for it; the tab title is still stamped). The pill
  is pointer-transparent and hides in the fullscreen asset
  viewer, like the stripe; a hand-pasted theme in Theme Settings
  would show the raw placeholder, because substitution is the
  applier's job (it re-runs on every stack start and repairs the
  value).
- **Brittleness: LOW.** No upstream file, no new upstream surface;
  an upstream bump affects 013 only as it affects 001 (the
  system-config route, and the fork keeping `body::before`/`::after`
  free in its own CSS).
- **Detail:** `patches/013-inpage-stamp/README.md`;
  build record: `patches/013-inpage-stamp/BUILD-NOTE.md`
  (includes the live Part A evidence for 011).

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
