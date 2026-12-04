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

# --- Patch 011: PMS Gallery branding + build stamp ---------------------------
# The app is PMS Gallery now, and every build says which one it is.
# Recon against the pinned v5.11.1 web build (see
# patches/011-pms-branding/README.md for the full evidence):
#   * The name in the app chrome is an IMAGE — Logo.svelte renders one
#     of the 8 gallery-logo-*.svg files; there is no rendered text
#     wordmark to rename (the wide slots already carry Penny's art via
#     patch 002). The SVGs' letterforms are vector paths, not text.
#   * The only TEXT name the client renders is the page-title suffix:
#     the root layout (nodes/0) sets
#         document.title = `${page} - Noodle Gallery`
#     "Noodle Gallery" occurs exactly once in that file, and once in
#     the whole layout. That is the overlay target.
#   * manifest.json carries "name": "Noodle Gallery" (the PWA /
#     installed-app name) — a static file with a stable name, so it is
#     a cheap second overlay.
# The overlay chunk swaps the suffix to " - PMS Gallery · " + a
# placeholder token; the PMS_BUILD build-arg (computed by build.sh:
# YYYY.MM.DD.N, the date plus a per-day counter from .pms-build-state)
# is substituted into the placed chunk by the RUN below, so the tab
# title of every page reads e.g. "Photos - PMS Gallery · 2026.12.03.1"
# and Penny can tell at a glance which build she is looking at.
# Building any other way than build.sh/build.bat leaves PMS_BUILD
# empty and this section fails the build — on purpose.
ARG PMS_BUILD=
RUN set -eu; \
    if [ ! -s /build/www/_app/immutable/nodes/0.CJrSd8cS.js ]; then \
      echo "PATCH 011 FAILED: /build/www/_app/immutable/nodes/0.CJrSd8cS.js not found in the upstream image." >&2; \
      echo "Upstream rebuilt the web client and the root layout node has a new" >&2; \
      echo "content-hashed name. Re-locate the layout node (the one setting the" >&2; \
      echo "page title with the ' - Noodle Gallery' suffix) and regenerate the" >&2; \
      echo "overlay per patches/011-pms-branding/README.md." >&2; \
      exit 1; \
    fi; \
    if ! grep -q -e "- Noodle Gallery" /build/www/_app/immutable/nodes/0.CJrSd8cS.js; then \
      echo "PATCH 011 FAILED: the upstream layout node no longer carries the ' - Noodle Gallery' title suffix." >&2; \
      echo "Upstream changed how the page title is built. Re-check the title flow" >&2; \
      echo "against patches/011-pms-branding/README.md before regenerating the overlay." >&2; \
      exit 1; \
    fi; \
    if [ ! -s /build/www/manifest.json ]; then \
      echo "PATCH 011 FAILED: /build/www/manifest.json not found in the upstream image." >&2; \
      exit 1; \
    fi; \
    if ! grep -q '"name": "Noodle Gallery"' /build/www/manifest.json; then \
      echo "PATCH 011 FAILED: the upstream manifest.json no longer names the app 'Noodle Gallery'." >&2; \
      echo "Upstream renamed the app or restructured the manifest. Re-check" >&2; \
      echo "patches/011-pms-branding/README.md before regenerating the overlay." >&2; \
      exit 1; \
    fi; \
    echo "patch 011: upstream layout node + manifest found, still unpatched"
COPY patches/011-pms-branding/overlay/0.CJrSd8cS.js /build/www/_app/immutable/nodes/0.CJrSd8cS.js
COPY patches/011-pms-branding/overlay/manifest.json /build/www/manifest.json
# Substitute the build stamp, then guard everything. The precompressed
# siblings of both files hold the UNPATCHED bytes, so they are removed
# (same trap as patch 010): a static server negotiating precompressed
# variants falls back to the plain files, which are ours.
RUN set -eu; \
    case "$PMS_BUILD" in \
      [0-9][0-9][0-9][0-9].[0-9][0-9].[0-9][0-9].[0-9]*) ;; \
      *) echo "PATCH 011 FAILED: the PMS_BUILD build-arg is missing or not shaped YYYY.MM.DD.N (got '$PMS_BUILD')." >&2; \
         echo "Build via build.sh / build.bat — it computes the stamp from" >&2; \
         echo ".pms-build-state. A bare 'docker build' cannot stamp the image." >&2; \
         exit 1;; \
    esac; \
    PMS_BUILD="$PMS_BUILD" node -e 'const fs=require("fs");const p="/build/www/_app/immutable/nodes/0.CJrSd8cS.js";const stamp=process.env.PMS_BUILD;let s=fs.readFileSync(p,"utf8");const n=s.split("__PMS_BUILD__").length-1;if(n!==1){console.error("PATCH 011 FAILED: expected exactly 1 build-stamp placeholder in the placed layout node, found "+n+". The overlay in patches/011-pms-branding/overlay/ is stale or was regenerated wrong.");process.exit(1)}fs.writeFileSync(p,s.replace("__PMS_BUILD__",stamp));console.log("patch 011: build stamp "+stamp+" substituted into the layout node")'; \
    if [ ! -s /build/www/_app/immutable/nodes/0.CJrSd8cS.js ]; then \
      echo "PATCH 011 FAILED: /build/www/_app/immutable/nodes/0.CJrSd8cS.js missing or empty after COPY." >&2; \
      exit 1; \
    fi; \
    if grep -q "__PMS_BUILD__" /build/www/_app/immutable/nodes/0.CJrSd8cS.js; then \
      echo "PATCH 011 FAILED: the placed layout node still contains the build-stamp placeholder." >&2; \
      exit 1; \
    fi; \
    if grep -q "Noodle Gallery" /build/www/_app/immutable/nodes/0.CJrSd8cS.js; then \
      echo "PATCH 011 FAILED: the placed layout node still says 'Noodle Gallery'." >&2; \
      echo "The overlay in patches/011-pms-branding/overlay/ is stale or was" >&2; \
      echo "regenerated wrong. Re-check patches/011-pms-branding/README.md." >&2; \
      exit 1; \
    fi; \
    if ! grep -q "PATCH 011" /build/www/_app/immutable/nodes/0.CJrSd8cS.js; then \
      echo "PATCH 011 FAILED: the placed layout node lacks the PATCH 011 marker." >&2; \
      exit 1; \
    fi; \
    if ! grep -q -F "PMS Gallery · $PMS_BUILD" /build/www/_app/immutable/nodes/0.CJrSd8cS.js; then \
      echo "PATCH 011 FAILED: the placed layout node does not read 'PMS Gallery · $PMS_BUILD'." >&2; \
      exit 1; \
    fi; \
    if [ ! -s /build/www/manifest.json ]; then \
      echo "PATCH 011 FAILED: /build/www/manifest.json missing or empty after COPY." >&2; \
      exit 1; \
    fi; \
    if ! grep -q '"name": "PMS Gallery"' /build/www/manifest.json; then \
      echo "PATCH 011 FAILED: the placed manifest.json does not name the app 'PMS Gallery'." >&2; \
      exit 1; \
    fi; \
    if grep -q "Noodle Gallery" /build/www/manifest.json; then \
      echo "PATCH 011 FAILED: the placed manifest.json still says 'Noodle Gallery'." >&2; \
      exit 1; \
    fi; \
    rm -f /build/www/_app/immutable/nodes/0.CJrSd8cS.js.br /build/www/_app/immutable/nodes/0.CJrSd8cS.js.gz \
          /build/www/manifest.json.br /build/www/manifest.json.gz; \
    if [ -e /build/www/_app/immutable/nodes/0.CJrSd8cS.js.br ] || [ -e /build/www/_app/immutable/nodes/0.CJrSd8cS.js.gz ] || \
       [ -e /build/www/manifest.json.br ] || [ -e /build/www/manifest.json.gz ]; then \
      echo "PATCH 011 FAILED: stale precompressed copies of the layout node or manifest survived." >&2; \
      exit 1; \
    fi; \
    echo "patch 011: PMS Gallery branding + build stamp $PMS_BUILD in place, stale precompressed copies removed"

# --- Patch 012: theme pack ---------------------------------------------------
# Ten more themes for the patch 001 applier, from assets/themes/:
# lavender-blush and tan-pink (Penny's two picks), rosewater,
# peach-sorbet, seafoam, glasshouse (the glassy deep-blue one),
# ultraviolet, bubblegum-noir, plum-velvet, mocha-rose. Each file is
# built on the exact structure of assets/outlook-sunset.css (same
# sections, selectors and variables — only the color values change),
# so the applier treats them exactly like the existing themes: set
# GALLERY_THEME_CSS=/patches/themes/<name>.css on the gallery-patcher
# service and re-run it. See patches/012-theme-pack/README.md.
# The existing themes are untouched: outlook-sunset stays the
# applier's default and gold stays at /patches/gold-theme.css.
COPY assets/themes/lavender-blush.css /patches/themes/lavender-blush.css
COPY assets/themes/tan-pink.css /patches/themes/tan-pink.css
COPY assets/themes/rosewater.css /patches/themes/rosewater.css
COPY assets/themes/peach-sorbet.css /patches/themes/peach-sorbet.css
COPY assets/themes/seafoam.css /patches/themes/seafoam.css
COPY assets/themes/glasshouse.css /patches/themes/glasshouse.css
COPY assets/themes/ultraviolet.css /patches/themes/ultraviolet.css
COPY assets/themes/bubblegum-noir.css /patches/themes/bubblegum-noir.css
COPY assets/themes/plum-velvet.css /patches/themes/plum-velvet.css
COPY assets/themes/mocha-rose.css /patches/themes/mocha-rose.css
RUN set -eu; \
    for f in lavender-blush tan-pink rosewater peach-sorbet seafoam \
             glasshouse ultraviolet bubblegum-noir plum-velvet mocha-rose; do \
      if [ ! -s "/patches/themes/$f.css" ]; then \
        echo "PATCH 012 FAILED: /patches/themes/$f.css missing or empty after COPY." >&2; \
        exit 1; \
      fi; \
    done; \
    echo "patch 012: all 10 theme-pack CSS files in place at /patches/themes"

# --- Patch 013: in-page build stamp ------------------------------------------
# Patch 011 stamps the build number into the browser TAB title and the
# PWA manifest — but the app chrome renders its name as an IMAGE (patch
# 002's art, already Penny's), so on the page itself nothing changed
# and the stamp stayed invisible where Penny actually looks. Verified
# live 2026-12-04: the running server serves the stamped title code
# and the PMS Gallery manifest; the page simply has no text name to
# show. Patch 013 prints "PMS Gallery · <stamp>" ON the page.
#
# Mechanism: every theme CSS the patch 001 applier can serve (001's
# outlook-sunset + the 012 pack) carries a stamp-label rule
# (body::after, a pill hanging from the signature stripe) whose text
# is a placeholder token. The applier substitutes the real stamp
# before it sets the Custom CSS — from the stamp file written HERE,
# out of the same PMS_BUILD build-arg patch 011 substituted into the
# layout node above (build.sh computes it from .pms-build-state).
# One stamp, one source: tab title and in-page label are the same
# string and cannot disagree. The theme files keep the placeholder
# byte-for-byte (build.sh's sha256 checks on them stay exact);
# substitution happens at apply time, never in the placed files.
# The preserved gold theme predates 013 and carries no label — the
# applier skips substitution for it. See
# patches/013-inpage-stamp/README.md.
RUN set -eu; \
    printf '%s\n' "$PMS_BUILD" > /patches/pms-build.txt; \
    if ! grep -qE '^[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[0-9]+$' /patches/pms-build.txt; then \
      echo "PATCH 013 FAILED: /patches/pms-build.txt does not hold a YYYY.MM.DD.N stamp (PMS_BUILD='$PMS_BUILD')." >&2; \
      echo "Build via build.sh / build.bat — it computes the stamp from" >&2; \
      echo ".pms-build-state. See patches/013-inpage-stamp/README.md." >&2; \
      exit 1; \
    fi; \
    if ! grep -q '__PMS_BUILD__' /patches/outlook-sunset.css; then \
      echo "PATCH 013 FAILED: /patches/outlook-sunset.css lacks the stamp-label placeholder." >&2; \
      echo "The patch 013 label section is missing from the default theme." >&2; \
      echo "Re-check patches/013-inpage-stamp/README.md." >&2; \
      exit 1; \
    fi; \
    for f in lavender-blush tan-pink rosewater peach-sorbet seafoam \
             glasshouse ultraviolet bubblegum-noir plum-velvet mocha-rose; do \
      if ! grep -q '__PMS_BUILD__' "/patches/themes/$f.css"; then \
        echo "PATCH 013 FAILED: /patches/themes/$f.css lacks the stamp-label placeholder." >&2; \
        echo "The patch 013 label section is missing from that theme." >&2; \
        echo "Re-check patches/013-inpage-stamp/README.md." >&2; \
        exit 1; \
      fi; \
    done; \
    echo "patch 013: stamp file /patches/pms-build.txt written ($PMS_BUILD); stamp-label placeholder present in all 11 theme files"
