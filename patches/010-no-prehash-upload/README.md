# 010 — No client-side pre-hash (Penny, 2026-12-03)

**The problem.** Every web upload stalls before it starts. Verified in
the fork's built web client at v5.11.1: the uploader function in
`_app/immutable/chunks/DSolfkhv.js` (the upload manager chunk) does
this for every file, before uploading a single byte:

1. shows "hashing" in the upload panel,
2. spawns the `hash-file` web worker and computes a full SHA-1 of the
   file **in the browser** — on a multi-GB file that is minutes of
   reading the whole file from disk before the upload begins,
3. sends the checksum to `POST /assets/bulk-upload-check` and only
   starts the real upload when the answer comes back.

The verdict cannot change anything any more: patches 008+009 hardwire
the server-side lookups behind `bulkUploadCheck` to "not a
duplicate", so the round trip's only remaining effect is the stall.
And the checksum the client works so hard to produce is not even used
for the upload itself — the upload request that follows carries no
checksum header and no checksum form field (verified in the chunk:
the `FormData` holds `fileCreatedAt`, `fileModifiedAt`, `isFavorite`,
`assetData`, and optionally `visibility` — nothing else).

**The server already hashes server-side.** Also verified, in the
pinned image's compiled server code
(`/usr/src/app/server/dist/…`):

- `middleware/file-upload.interceptor.js` — `FileUploadInterceptor.handleFile`
  creates a `createHash('sha1')` for the `assetData` field and updates
  it with every chunk **while streaming the file to disk**, then hands
  `checksum` to multer's file info.
- `utils/asset.util.js` — `mapToUploadFile` passes `file.checksum`
  through.
- `services/asset-media.service.js` — `uploadAsset` stores it:
  `checksum: file.checksum, checksumAlgorithm: ChecksumAlgorithm.sha1File`.
- `gallery/utils/upload-guard.js` — `getUploadError` rejects an upload
  for checksum reasons **only** when the client sent an
  `x-immich-checksum` header AND it mismatches the server-computed
  digest. No header → no rejection, server digest wins.
- `middleware/asset-upload.interceptor.js` + the service's
  `getUploadAssetIdByChecksum`: with no checksum header the service
  returns immediately (`if (!checksum) return;`) and the upload
  proceeds.

So the correct fix is one-sided: **stop hashing in the browser.** The
server computes the real SHA-1 from the received bytes — exactly what
it already does — and stores it on the asset, so checksums,
integrity checks, and anything downstream of them keep working with
real values. This is Penny's ruling implemented literally: dedup
machinery stays, hashing moves server-side, upload never waits on it.

**The patch.** A compiled-JS overlay, same delivery as 008:
`overlay/DSolfkhv.js` is the v5.11.1 uploader chunk lifted out of the
published `ghcr.io/open-noodle/gallery-server:v5.11.1` image with ONE
edit — in the upload function, the whole pre-upload block

```
if(!C.isSharedLink){ …updateItem(…asset_hashing…); await tick();
  try{ checksum = await hashFile(file);
       {results:[result]} = await checkBulkUpload({…checksum…});
       if (result.action===Reject && result.assetId) p = {status: Duplicate, …};
  } catch { console.error(`Error calculating sha1 …`) } }
```

is deleted and replaced by a `PATCH 010` comment saying why. What
follows it — `if(!p){ …upload… }` — now runs unconditionally: the file
uploads immediately. (For shared-link uploads the block was already
skipped upstream; nothing changes there.)

Deliberately NOT removed: the `hashFile` helper itself (exported from
the chunk as `n`). It now has no call site in this chunk, but it stays
defined and exported so any other chunk importing it still resolves.
The `hash-file` worker file also stays in the image — it is simply
never spawned by the web uploader any more.

**Delivery details that matter:**

- The Dockerfile checks the target chunk **before** COPYing (patch
  002's pattern): the upstream file must exist AND still contain the
  `assetBulkUploadCheckDto` call. If upstream renamed the chunk or
  reworked the uploader, the build stops there — it never COPYs our
  file into a void and leaves the real chunk unpatched.
- After the COPY, guards verify the placed file is non-empty, carries
  the `PATCH 010` marker, and no longer contains
  `assetBulkUploadCheckDto`.
- The chunk ships with precompressed siblings (`DSolfkhv.js.br`,
  `DSolfkhv.js.gz`) holding the UNPATCHED code. The Dockerfile deletes
  them and guards their absence — a static server negotiating
  precompressed variants falls back to the plain `.js`, which is ours.
- `build.sh` sha256-verifies the placed chunk inside the built image
  and re-checks the siblings are gone.
- The service worker does not precache `_app/immutable` chunks
  (verified: no `immutable` reference in `service-worker.js`), so no
  service-worker staleness. A browser may still hold the old chunk in
  its HTTP cache — one hard refresh (Ctrl+F5) after deploying clears
  it.

**Interaction with 008/009.** None on the server: those patches are
untouched and still govern the API/CLI upload paths (the interceptor
pre-check and `bulkUploadCheck` for clients that DO send checksums —
e.g. the CLI and the mobile app, which this patch does not reach).
010 removes the web client's now-purposeless consumer of
`bulkUploadCheck`. If 009 were ever reverted, the web client would
upload without any duplicate pre-check — files would still never be
wrongly refused (the server-side flow accepts them), they just would
not be pre-screened; the server-computed checksum is stored either
way, so no data is lost.

**Brittleness: MEDIUM — version-exact.** The overlay is the v5.11.1
build of that one chunk with one edit; the chunk's content-hashed
filename alone guarantees it must be regenerated on every upstream
bump, never carried forward. Regeneration procedure: pull the new
gallery-server image, find the uploader chunk under
`/build/www/_app/immutable/chunks/` (the chunk that references
`assetBulkUploadCheckDto` and `workers/hash-file-…js`), lift it,
delete the pre-upload hash + bulkUploadCheck block from the upload
function (keep the `hashFile` helper defined), put the `PATCH 010`
marker comment where the block was, then verify: `node --check`
passes, a grep for `assetBulkUploadCheckDto` returns zero hits in the
overlay, and a byte-compare against the lifted original shows the
swap is the ONLY difference. Then update the chunk filename in this
README, the Dockerfile, `build.sh`, and `patches/PATCHES.md`.

**Failure mode:** the Dockerfile guards stop the build with a named
reason — the derived image is never produced with a half-applied or
stale 010.
