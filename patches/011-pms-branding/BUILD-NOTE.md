# BUILD NOTE — patch 011, PMS Gallery branding + build stamp (2026-12-03)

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

## Recon findings — where the name lives in v5.11.1, exactly

- **App chrome: image only.** The Logo component lives in
  `_app/immutable/chunks/BOPc2P9K.js`; it switches an `<img>` src
  between the 8 `gallery-logo-*.svg` files by variant and light/dark
  mode. No text wordmark is rendered beside it anywhere. Inside the
  upstream SVGs the letterforms are vector `<path>` elements —
  `grep -c '<text'` returns 0 for the inline and stacked logos, and
  no SVG contains the string "Noodle". The wide slots already carry
  Penny's collage art via patch 002 (the collage SVG likewise
  contains no "noodle" string — checked). There is no stock text
  name in the chrome to rename.
- **Page title: one string, one file.** `_app/immutable/nodes/
  0.CJrSd8cS.js` (the SvelteKit root layout node, 26,300 bytes) sets
  the title in an effect: `` r.title=`${(J.data.meta?.title||`Web`)??``} - Noodle Gallery` ``.
  Occurrence counts in that file: "Noodle Gallery" = 1, "Gallery" = 1.
  It is the ONLY file under `_app/immutable/nodes/` or `entry/`
  containing "Noodle Gallery". (`chunks/DsVVlKFF.js` also mentions
  `document.title`, but it only READS it, for a page-tree label.)
- **Everywhere else is not the app name:** the dozens of chunk hits
  are locale/translation chunks (the string embedded in translated
  onboarding/backup sentences — verified by context in several,
  including the count-1 chunks, which are Mongolian, Azerbaijani,
  German, Georgian, Macedonian language packs), plus
  `.well-known/security.txt` (2 hits, a contact file, never rendered).
- **`index.html`:** no `<title>` element at all (runtime-set, above);
  its one "Noodle Gallery" is the `<noscript>` fallback sentence.
  Not an overlay target.
- **`manifest.json`** (741 bytes, www root, stable name): `"name":
  "Noodle Gallery"`, `"short_name": "Gallery"` — the PWA name. It
  ships with `.br`/`.gz` precompressed siblings, like the chunks.
- **`/custom.css` is not a free channel:** `index.html` links it, but
  the server serves it from `AppController` (`Get('custom.css')`) —
  it is the theme.customCss value, patch 001's territory. Patch 011
  does not touch it.

## What was changed

- **NEW** `patches/011-pms-branding/overlay/0.CJrSd8cS.js` — the
  lifted v5.11.1 layout node with ONE edit: title suffix
  `Noodle Gallery` → `PMS Gallery · __PMS_BUILD__`, plus a
  `PATCH 011` marker comment prepended (287 bytes; the marker
  deliberately never spells the placeholder token, so the token's
  occurrence count in the file is exactly 1 — the one in the title).
  26,601 bytes vs the original 26,300.
- **NEW** `patches/011-pms-branding/overlay/manifest.json` — the
  upstream manifest with `"name"` and `"short_name"` set to
  `"PMS Gallery"`; everything else byte-identical.
- **NEW** `patches/011-pms-branding/README.md` — patch doc.
- **NEW** this file.
- **NEW** `.pms-build-state` (repo root) — the build-stamp counter
  state, one line, initialized to `2026.12.03.0` ("last stamp handed
  out"), so the first real build stamps `.1`.
- **Dockerfile** — patch 011 section appended: `ARG PMS_BUILD=`;
  pre-COPY guards (layout node exists + still carries
  ` - Noodle Gallery`; manifest exists + still carries
  `"name": "Noodle Gallery"`); COPY of both overlays; a stamp step
  that validates the `PMS_BUILD` shape with a shell `case`, then
  substitutes the placeholder via `node -e` (asserting exactly one
  placeholder), then post-guards (placeholder gone, placed node reads
  `PMS Gallery · <stamp>`, no `Noodle Gallery`, `PATCH 011` marker
  present, manifest renamed) and deletion of all four precompressed
  siblings with an absence guard.
- **build.sh** — the two overlay files added to the pre-flight
  `required` list; a new stamp section after the CHECK_ONLY exit
  (computes `YYYY.MM.DD.N` from the date + `.pms-build-state`,
  writes the new stamp back, passes `--build-arg PMS_BUILD=...`);
  post-build verification gains the manifest sha256 check, the
  layout-node grep checks (exact stamped title, stamp-shaped string,
  no placeholder, no `Noodle Gallery`), and the sibling-absence
  check.
- **patches/PATCHES.md** — entry 011 (above the "Not patches"
  section).
- NOT changed: `docker-compose.patches.yml` (same derived image),
  `build.bat` (thin launcher over build.sh), patches
  001/002/008/009/010, any server file, the theme CSS.

## Verification (all on the VM, 2026-12-03)

- `node --check` on the overlay node (parsed as ESM via a `.mjs`
  copy): PASS. Also PASS on the overlay AFTER a test stamp
  substitution.
- Byte-compare overlay vs the lifted original: the prepended marker
  aside, common prefix 25,144 chars and common suffix 1,139 chars
  are byte-identical; the ONLY difference is the swapped region
  (original: `Noodle Gallery`; overlay: `PMS Gallery ·
  __PMS_BUILD__`). PASS.
- Manifest byte-compare: common prefix 481 / suffix 226; the only
  differences are the two name fields. The overlay parses as valid
  JSON with name = short_name = "PMS Gallery". PASS.
- Grep counts on the node, original → overlay: `Noodle Gallery`
  1 → 0; `PMS Gallery` 0 → 3 (marker ×2 + title ×1);
  `__PMS_BUILD__` 0 → 1 (exactly one — the title); `PATCH 011`
  0 → 1.
- Test-apply simulation in `/tmp/ngp011-sim`: recreated both target
  paths from the genuine upstream files WITH their `.br`/`.gz`
  siblings; the Dockerfile pre-COPY guards passed against the
  unpatched files; after COPYing the overlays, the stamp step ran
  with the Dockerfile's own shape check + node one-liner logic
  (test stamp `2026.12.03.1`) and every post-guard passed —
  placeholder gone, placed title reads `` ` - PMS Gallery · 2026.12.03.1` ``,
  no `Noodle Gallery` in either file, manifest renamed, all four
  siblings removed. PASS.
- Negative tests in the same simulation: a malformed stamp (`BAD`)
  is rejected by the shape check; a second substitution attempt on
  an already-stamped file is refused by the node step (placeholder
  count 0 → exit 1). PASS.
- Stamp logic, exercised standalone with the exact block build.sh
  runs: last `2026.12.03.0` → `2026.12.03.1`; `.1` → `.2`;
  `.9` → `.10`; last `2026.12.02.7` with today 2026.12.03 →
  `2026.12.03.1`; empty, garbage, and non-numeric-suffix state files
  all fall back to `.1` without error. PASS.
- `bash -n build.sh`: PASS. `CHECK_ONLY=1 ./build.sh`: full
  pre-flight PASS with the new inputs, and it leaves
  `.pms-build-state` untouched (still `2026.12.03.0`) — check runs
  never consume a build number.
- Dockerfile follows the repo's existing RUN-guard idiom (no Docker
  on the VM to parse it further — same standing limit as every patch
  in this repo). NOT verified here: the real `docker build`, the
  in-image `node -e` run inside the gallery-server image itself
  (the same one-liner logic ran on the VM's node against the same
  file), and the rendered title in a browser. Those are the PC
  build + deploy below.

## Deploy (Penny's PC — the exact steps)

In `C:\Users\llm_development\noodle-gallery`, with this repo updated
(git pull of noodle-gallery-patches):

1. `cd C:\Users\llm_development\noodle-gallery-patches`, `git pull`,
   then `.\build.bat` (or `./build.sh` in Git Bash). Expect the line
   `patch 011 build stamp: 2026.12.03.1 (recorded in .pms-build-state)`
   (date/number vary with when the build runs), then during the
   Docker build `patch 011: upstream layout node + manifest found,
   still unpatched`, `patch 011: build stamp … substituted into the
   layout node`, and `patch 011: PMS Gallery branding + build stamp
   … in place, stale precompressed copies removed`; in verification
   `ok: /build/www/manifest.json` and
   `ok: /build/www/_app/immutable/nodes/0.CJrSd8cS.js (PMS Gallery, build stamp …)`
   plus `ok: patch 011 precompressed siblings absent`.
2. `cd C:\Users\llm_development\noodle-gallery`, then
   `docker compose -f docker-compose.yml -f docker-compose.patches.yml up -d`
3. In the browser: one hard refresh (Ctrl+F5) on the gallery tab, so
   the old layout node leaves the HTTP cache.
4. Confirm: every page's browser tab reads e.g.
   "Photos - PMS Gallery · 2026.12.03.1" — name and build stamp at
   the top. The stamp in the tab must match the stamp line from
   step 1's build; if it shows an older stamp, the running
   containers are an older build.

Rollback, if ever wanted: check out the previous commit of this
repo, rebuild, `up -d` — the upstream title and manifest come back
with the stock image. (`.pms-build-state` may keep its newer value;
stamps only ever move forward, which is harmless.)
