> **STATUS: IMPLEMENTED in final form, 2026-12-02** — Penny
> approved the change after the constraint audit
> (CONSTRAINT-AUDIT.md, same folder): the unique index
> UQ_assets_owner_checksum is dropped by the gallery-sql-patcher
> one-shot service and replaced with a plain lookup index, AND the
> repository edits below are live in the overlay. The two halves
> ship together, with immich-server gated on the SQL patcher at
> compose time. The revert notice under this one is the history of
> the first attempt (server half alone), kept for the record.

# 009 — Upload never refuses (Penny, 2026-12-02)

> **REVERTED 2026-12-02, hours after shipping.** On Penny's PC,
> every upload of a file already in the library failed with
> "Error: unable to upload file". The database itself has a unique
> constraint on asset checksums: a second copy cannot be inserted
> regardless of what the repository layer returns. The upload flow
> catches that constraint error and calls
> `getUploadAssetIdByChecksum` to find the existing asset and report
> a graceful DUPLICATE — this patch made that lookup always return
> undefined, so the recovery path treated it as a server error and
> threw a 500. Finn's miss: the caller search found the upload
> callers but did not check for a database-level constraint or the
> error-recovery caller. Delivering upload-it-twice requires
> dropping/altering that constraint — a schema change, bigger
> surgery, Penny's call. The overlay is back to patch 008 semantics
> (tombstones never veto; live duplicates dedupe gracefully, no
> errors). The original 009 design text follows, kept for the
> record.


**Penny's ruling, in her words' substance:** when she uploads
something, it uploads. No second-guessing, no "Duplicate" verdict she
can't inspect. If bit-for-bit copies exist, they can be reviewed
LATER and she can be asked then whether she wants them merged — and
sometimes she wants the file twice on purpose: a second copy is a
backup against a file getting damaged.

**The patch.** It extends patch 008 in the same compiled file
(`dist/repositories/asset.repository.js` in the gallery-server
image; the overlay lives in `patches/008-tombstone-no-veto/overlay/`
and carries both patches):

- `_getByChecksumsWithTombstones` returns an empty list. 008 had
  already removed the tombstone table from this path; 009 removes
  the live-asset check too, so `AssetMediaService.bulkUploadCheck`
  always reports no duplicates and the web uploader uploads
  everything it is given.
- `getUploadAssetIdByChecksum` returns undefined unconditionally.
  No existing asset — live or trashed — claims an upload, so every
  upload creates its own asset row and its own stored copy.

Both functions were verified by caller search to be used ONLY by
the upload path (the upload interceptor and asset-media service);
nothing else in the server depends on them.

**What still exists:** the Duplicates utility still groups
byte-identical assets and offers resolution — as a review screen
Penny can visit or ignore, which is the role she described. Resolving
a group there writes tombstones, which after 008+009 are inert data:
nothing reads them on any upload path.

**Costs, stated plainly:** a true duplicate takes real disk space
(its own stored copy, its own thumbnails). Both copies live on the
same drive, so this protects against a file going bad, not against
the drive itself dying — the off-site originals remain the backup
for that.

**Delivery:** the same derived-image build as 008 (`./build.sh` /
`build.bat`, then the compose `up`). The Dockerfile guard fails the
build if the placed file lacks the `PATCH 009` marker or references
the tombstone table.

**Brittleness:** same as 008 — the overlay is version-exact for
v5.11.1 and must be regenerated on an upstream bump.
