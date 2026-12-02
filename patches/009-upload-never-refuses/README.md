# 009 — Upload never refuses (Penny, 2026-12-02)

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
