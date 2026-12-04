# noodle-gallery-patches — derived image for Noodle Gallery (open-noodle/gallery).
#
# This is NOT a fork. The image starts FROM the real upstream gallery-server
# image and layers ONLY our patches on top. Our whole codebase is this repo:
# this Dockerfile, the patches/ folder, and the assets/ folder.
#
# Why gallery-server and not a separate web image: in this fork the web UI
# is built INTO the server image. Verified against open-noodle/gallery
# v5.11.1, server/Dockerfile:
#     COPY --from=web /usr/src/app/web/build /build/www
# so the built web client lives at /build/www, and the files from
# web/static/ land there verbatim — stable filenames, no content hashing.
# Penny's compose has no separate web service; the server serves the UI
# on port 2283. See patches/PATCHES.md for the full patch manifest.
#
# Bump the upstream version with:  ./build.sh vX.Y.Z
# (build.sh passes UPSTREAM_TAG through and re-tags the derived image.)

ARG UPSTREAM_TAG=v5.11.1
FROM ghcr.io/open-noodle/gallery-server:${UPSTREAM_TAG}

# --- Patch 002: logo swap ---------------------------------------------------
# Fail loudly if upstream moved or renamed any of the 8 logo files.
# A silent miss here is exactly the maintenance failure this repo exists
# to prevent: the build stops and says which file is gone.
RUN set -eu; \
    for f in gallery-logo-mark.svg gallery-logo-mark-dark.svg \
             gallery-logo-inline-light.svg gallery-logo-inline-dark.svg \
             gallery-logo-stacked.svg gallery-logo-stacked-dark.svg \
             gallery-loader.svg gallery-loader-dark.svg; do \
      if [ ! -f "/build/www/$f" ]; then \
        echo "PATCH 002 FAILED: /build/www/$f not found in the upstream image." >&2; \
        echo "Upstream changed the web layout. Re-check the path table in" >&2; \
        echo "web/src/lib/components/shared-components/Logo.svelte against" >&2; \
        echo "patches/002-logo-swap/README.md, then fix this Dockerfile." >&2; \
        exit 1; \
      fi; \
    done; \
    echo "patch 002: all 8 upstream logo files found in /build/www"

# Square slots -> the spirograph flower mark.
#   gallery-logo-mark.svg   navbar icon; also the login page's blurred
#                           backdrop (AuthPageLayout.svelte, verified).
#   gallery-loader.svg      login card logo (Logo variant="icon",
#                           transparent=true) and other loading states.
COPY assets/spirograph-flower-mark.svg /build/www/gallery-logo-mark.svg
COPY assets/spirograph-flower-mark.svg /build/www/gallery-loader.svg
# Dark square slots -> the lightened flower variant
# (assets/logo-mark-dark.svg: same art, fill #1E3CDC -> #8FB0FF, so the
# mark stays readable on dark chrome without any CSS filter).
COPY assets/logo-mark-dark.svg /build/www/gallery-logo-mark-dark.svg
COPY assets/logo-mark-dark.svg /build/www/gallery-loader-dark.svg
# Wide slots -> the stacked 1009 collage logo.
COPY assets/1009-collage-logo.svg /build/www/gallery-logo-stacked.svg
COPY assets/1009-collage-logo.svg /build/www/gallery-logo-stacked-dark.svg
COPY assets/1009-collage-logo.svg /build/www/gallery-logo-inline-light.svg
COPY assets/1009-collage-logo.svg /build/www/gallery-logo-inline-dark.svg

# --- Patch 001: Outlook Sunset theme ----------------------------------------
# Custom CSS lives in the server's system config (theme.customCss), not in
# a file, so it cannot be COPYed into place. Instead the CSS and its
# applier ship inside the image, and the one-shot gallery-patcher service
# (docker-compose.patches.yml) runs the applier against the server API
# once the server is healthy. See patches/001-outlook-sunset-theme/.
COPY assets/outlook-sunset.css /patches/outlook-sunset.css
COPY assets/gold-theme.css /patches/gold-theme.css
COPY patches/001-outlook-sunset-theme/apply-theme.mjs /patches/apply-theme.mjs
COPY patches/009-upload-never-refuses/apply-gallery-sql.mjs /patches/apply-gallery-sql.mjs
RUN set -eu; \
    test -s /patches/outlook-sunset.css; \
    test -s /patches/gold-theme.css; \
    test -s /patches/apply-theme.mjs; \
    test -s /patches/apply-gallery-sql.mjs; \
    echo "patch 001: theme CSS + applier in place at /patches"

# --- Patch 008: tombstone no-veto -------------------------------------------
# The fork's upload duplicate checks read a tombstone table
# (asset_duplicate_checksum): checksums of files trashed during past
# duplicate-group resolutions. A tombstone hit refuses a fresh upload
# as a "Duplicate" even though the file is NOT in the library. This
# patch removes both tombstone read paths from the compiled asset
# repository, so only a live asset can make an upload a duplicate.
# True byte-identical duplicates of files still in the library still
# dedupe. See patches/008-tombstone-no-veto/README.md.
#
# Delivery is a compiled-JS overlay, not a from-source build: the
# overlay file was lifted out of THIS pinned upstream image
# (dist/repositories/asset.repository.js from gallery-server v5.11.1),
# the two tombstone reads were removed from it, and the result was
# verified with `node --check` and a zero-hit grep for the tombstone
# table name. It is version-exact for v5.11.1 — on an upstream bump it
# must be regenerated, never carried forward blind (procedure in
# patches/PATCHES.md, entry 008).
#
# The upstream .js.map next to the target file is left stale on
# purpose: a source map only feeds stack traces, never execution, so
# the mismatch is harmless.
COPY patches/008-tombstone-no-veto/overlay/asset.repository.js /usr/src/app/server/dist/repositories/asset.repository.js
RUN set -eu; \
    if [ ! -s /usr/src/app/server/dist/repositories/asset.repository.js ]; then \
      echo "PATCH 008 FAILED: /usr/src/app/server/dist/repositories/asset.repository.js missing or empty after COPY." >&2; \
      exit 1; \
    fi; \
    if grep -q "asset_duplicate_checksum" /usr/src/app/server/dist/repositories/asset.repository.js; then \
      echo "PATCH 008 FAILED: the placed asset.repository.js still references asset_duplicate_checksum." >&2; \
      echo "The overlay in patches/008-tombstone-no-veto/overlay/ is stale or was" >&2; \
      echo "regenerated wrong. Re-check patches/008-tombstone-no-veto/README.md." >&2; \
      exit 1; \
    fi; \
    if ! grep -q "PATCH 009" /usr/src/app/server/dist/repositories/asset.repository.js; then \
      echo "PATCH 009 FAILED: the placed asset.repository.js lacks the PATCH 009 marker." >&2; \
      echo "The overlay must carry patches 008 and 009 together, and 009 is only" >&2; \
      echo "safe because the gallery-sql-patcher drops UQ_assets_owner_checksum" >&2; \
      echo "before the server starts. Re-check patches/009-upload-never-refuses/." >&2; \
      exit 1; \
    fi; \
    echo "patch 008+009: tombstone no-veto + upload-never-refuses overlay in place"

# --- Patch 010: no client-side pre-hash --------------------------------------
# The web uploader hashes every file in the browser (SHA-1, hash-file
# worker) and calls /assets/bulk-upload-check BEFORE the upload can
# start — minutes of stall on multi-GB files, for a verdict patches
# 008+009 already hardwired to "not a duplicate". Patch 010 removes
# that block from the compiled uploader chunk: the file uploads
# immediately, and the server computes the real SHA-1 itself while
# receiving the stream (FileUploadInterceptor.handleFile) and stores
# it on the asset. NO server change is needed — see
# patches/010-no-prehash-upload/README.md for the verified flow.
#
# Like 002, the pre-check runs BEFORE the COPY: if upstream renamed
# the chunk or reworked the uploader, the build stops here instead of
# COPYing our file into a void and leaving the real chunk unpatched.
RUN set -eu; \
    if [ ! -s /build/www/_app/immutable/chunks/DSolfkhv.js ]; then \
      echo "PATCH 010 FAILED: /build/www/_app/immutable/chunks/DSolfkhv.js not found in the upstream image." >&2; \
      echo "Upstream rebuilt the web client and the uploader chunk has a new" >&2; \
      echo "content-hashed name. Re-locate the uploader chunk (the one calling" >&2; \
      echo "assetBulkUploadCheckDto) and regenerate the overlay per" >&2; \
      echo "patches/010-no-prehash-upload/README.md." >&2; \
      exit 1; \
    fi; \
    if ! grep -q "assetBulkUploadCheckDto" /build/www/_app/immutable/chunks/DSolfkhv.js; then \
      echo "PATCH 010 FAILED: the upstream uploader chunk no longer contains the bulk-upload-check call." >&2; \
      echo "Upstream changed the web upload flow. Re-check the flow against" >&2; \
      echo "patches/010-no-prehash-upload/README.md before regenerating the overlay." >&2; \
      exit 1; \
    fi; \
    echo "patch 010: upstream uploader chunk found, still unpatched"
COPY patches/010-no-prehash-upload/overlay/DSolfkhv.js /build/www/_app/immutable/chunks/DSolfkhv.js
# The chunk ships with precompressed siblings (.br/.gz). They hold the
# UNPATCHED code, so they are removed: a static server that negotiates
# precompressed variants falls back to the plain .js, which is ours.
RUN set -eu; \
    if [ ! -s /build/www/_app/immutable/chunks/DSolfkhv.js ]; then \
      echo "PATCH 010 FAILED: /build/www/_app/immutable/chunks/DSolfkhv.js missing or empty after COPY." >&2; \
      exit 1; \
    fi; \
    if grep -q "assetBulkUploadCheckDto" /build/www/_app/immutable/chunks/DSolfkhv.js; then \
      echo "PATCH 010 FAILED: the placed DSolfkhv.js still calls bulk-upload-check." >&2; \
      echo "The overlay in patches/010-no-prehash-upload/overlay/ is stale or was" >&2; \
      echo "regenerated wrong. Re-check patches/010-no-prehash-upload/README.md." >&2; \
      exit 1; \
    fi; \
    if ! grep -q "PATCH 010" /build/www/_app/immutable/chunks/DSolfkhv.js; then \
      echo "PATCH 010 FAILED: the placed DSolfkhv.js lacks the PATCH 010 marker." >&2; \
      exit 1; \
    fi; \
    rm -f /build/www/_app/immutable/chunks/DSolfkhv.js.br /build/www/_app/immutable/chunks/DSolfkhv.js.gz; \
    if [ -e /build/www/_app/immutable/chunks/DSolfkhv.js.br ] || [ -e /build/www/_app/immutable/chunks/DSolfkhv.js.gz ]; then \
      echo "PATCH 010 FAILED: stale precompressed copies of the uploader chunk survived." >&2; \
      exit 1; \
    fi; \
    echo "patch 010: no-prehash overlay in place, stale precompressed copies removed"
