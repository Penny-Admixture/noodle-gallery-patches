# BUILD NOTE — patch 010, no client-side pre-hash (2026-12-03)

Built on the VM against the real pinned artifacts. No Docker build
was run here (repo rule: static verification only on the VM); the PC
build is the deploy step at the bottom.

## Sources worked against

- The published `ghcr.io/open-noodle/gallery-server:v5.11.1` image,
  already pulled apart on this VM at `~/workspace/gallery-008/`
  (OCI layers + extracted rootfs, from patch 008's build). Every
  file named below was read from that rootfs — the actual shipped
  v5.11.1 code, not a guess and not the TypeScript source.
- Web build: `rootfs/build/www/` (45 MB).
- Server build: `rootfs/usr/src/app/server/dist/`.

## Recon findings — the v5.11.1 upload flow, exactly

Web side (`build/www/_app/immutable/chunks/`):

- `DSolfkhv.js` (5,786 bytes) is the upload-manager chunk. Its upload
  function (minified name `F`, called per file by the queue) built
  the `FormData`, then — for non-shared-link uploads — ran:
  `updateItem(… 'asset_hashing')` → `await tick()` →
  `checksum = await P(file)` → `checkBulkUpload({assets:[{id, checksum}]})`
  → if the result was Reject with an assetId, mark duplicate and skip
  the upload. A throw anywhere in that block was caught, logged
  (`Error calculating sha1 file=…`), and the upload proceeded anyway.
- `P(file)` spawns `new Worker('/_app/immutable/workers/hash-file-CeWQn_WI.js')`
  and resolves with the worker's SHA-1 of the entire file. That is
  the stall: the whole file is read and hashed in the browser before
  byte one of the upload.
- The bulk-upload-check call in `DSolfkhv.js` is the ONLY caller in
  the web build: `assetBulkUploadCheckDto` occurs in exactly two
  chunks — `CTOBVhHg.js` (the SDK function definition) and
  `DSolfkhv.js` (the call). `hash-file` is referenced only from
  `DSolfkhv.js`.
- The upload request itself (`POST /assets`, FormData) carries NO
  checksum — no header, no form field. Fields: `fileCreatedAt`,
  `fileModifiedAt`, `isFavorite`, `assetData`, optional `visibility`.
- `service-worker.js` contains no reference to `immutable` — the SW
  does not precache the app chunks.

Server side (`usr/src/app/server/dist/`):

- `middleware/file-upload.interceptor.js`, `handleFile`: for the
  `assetData` field it creates `createHash('sha1')`, updates it on
  every `data` chunk while `pipeline()` streams the file to disk,
  and on completion calls back with `{path, size, checksum}`. **The
  server already computes the checksum server-side, from the
  received bytes, at line rate.**
- `gallery/utils/upload-guard.js`, `getUploadError(head, digest, headers)`:
  returns `'Checksum mismatch'` ONLY if a client `x-immich-checksum`
  header exists AND differs from the server digest. Absent header →
  no error. (It also rejects Exiv2 metadata blobs by magic bytes —
  unrelated, untouched.)
- `utils/asset.util.js`, `mapToUploadFile`: `checksum: file.checksum`
  passes through. `services/asset-media.service.js`, `uploadAsset`:
  creates the asset with `checksum: file.checksum`,
  `checksumAlgorithm: ChecksumAlgorithm.sha1File`. The stored
  checksum is the server-computed one.
- `middleware/asset-upload.interceptor.js`: reads the checksum
  header and asks `AssetMediaService.getUploadAssetIdByChecksum`,
  whose first line is `if (!checksum) return;` — no header, no
  pre-check, straight to the upload. (With 008+009 live the
  repository lookup behind it returns nothing anyway.)

Conclusion: the patch is web-only. Removing the browser hash loses
nothing — its only consumer was a pre-check whose answer is already
hardwired, and the authoritative checksum was always the server's.

## What was changed

- **NEW** `patches/010-no-prehash-upload/overlay/DSolfkhv.js` — the
  lifted v5.11.1 chunk with the 348-char pre-upload block (hash +
  bulkUploadCheck + duplicate short-circuit) replaced by a
  `PATCH 010` explanatory comment. 6,048 chars vs the original 5,786.
  The `hashFile` helper remains defined/exported (uncalled).
- **NEW** `patches/010-no-prehash-upload/README.md` — patch doc.
- **NEW** this file.
- **Dockerfile** — patch 010 section appended: pre-COPY existence +
  still-unpatched check on the upstream chunk; COPY of the overlay;
  post-guards (non-empty, `PATCH 010` marker present,
  `assetBulkUploadCheckDto` absent); `rm` of `DSolfkhv.js.br` /
  `DSolfkhv.js.gz` with an absence guard.
- **build.sh** — overlay added to the pre-flight `required` list;
  post-build verification gains a sha256 check of the placed chunk
  inside the image plus an absence check for the `.br`/`.gz`
  siblings.
- **patches/PATCHES.md** — entry 010 (above the "Not patches"
  section), including the 008/009 interaction note.
- NOT changed: `docker-compose.patches.yml` (same derived image),
  `build.bat` (thin launcher over build.sh), patches 001/002/008/009,
  any server file.

## Verification (all on the VM, 2026-12-03)

- `node --check` on the overlay (parsed as ESM via a `.mjs` copy):
  PASS.
- Byte-compare overlay vs the lifted original: common prefix 4,545
  chars and common suffix 899 chars are byte-identical; the ONLY
  difference is the swapped region (original: the hash/bulk-check
  block; patched: the `PATCH 010` comment). PASS.
- Grep counts, original → patched: `assetBulkUploadCheckDto` 1 → 0;
  `asset_hashing` 1 → 0; `Error calculating sha1` 1 → 0;
  `PATCH 010` 0 → 1; `hash-file` 1 → 1 (helper retained, as designed).
  The remaining `await P…` match in the patched file is
  `await Promise.all` — the real `await P(file)` call is gone.
- Test-apply simulation in `/tmp/ngp010-sim`: recreated the target
  path with the original chunk + `.br`/`.gz`; the Dockerfile
  pre-check passed against the unpatched chunk; after COPYing the
  overlay, all post-guards passed (marker present, bulk-check string
  absent, siblings removed); the placed file passed `node --check`
  and sha256-matched the overlay byte for byte. PASS.
- `bash -n build.sh`: PASS. Dockerfile follows the repo's existing
  RUN-guard idiom (no Docker on the VM to parse it further — same
  standing limit as every patch in this repo).

## Deploy (Penny's PC — the exact steps)

In `C:\Users\llm_development\noodle-gallery`, with this repo updated
(git pull of noodle-gallery-patches):

1. `build.bat` (or `./build.sh` in Git Bash). Expect the new lines
   `patch 010: upstream uploader chunk found, still unpatched` and
   `patch 010: no-prehash overlay in place, stale precompressed
   copies removed` during the build, and in verification
   `ok: /build/www/_app/immutable/chunks/DSolfkhv.js` +
   `ok: patch 010 precompressed siblings absent`.
2. `docker compose -f docker-compose.yml -f docker-compose.patches.yml up -d`
3. In the browser: one hard refresh (Ctrl+F5) on the gallery tab, so
   the old uploader chunk leaves the HTTP cache.
4. Confirm: upload a multi-GB file. The upload panel should go
   straight to uploading with progress — no "hashing" pause first.
   Afterwards the asset has a normal checksum (visible via the API /
   asset details), computed by the server during the upload.

Rollback, if ever wanted: remove the patch 010 section from the
Dockerfile (or check out the previous commit of this repo), rebuild,
`up -d` — the upstream chunk and its `.br`/`.gz` come back with the
stock image.
