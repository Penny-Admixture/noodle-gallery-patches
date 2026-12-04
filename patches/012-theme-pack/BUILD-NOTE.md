# BUILD NOTE — patch 012, theme pack of 10 (2026-12-03)

Built on the VM. No Docker build was run here (repo rule: static
verification only on the VM); the PC build is the deploy step at the
bottom.

## Sources worked against

- `assets/outlook-sunset.css` — the model. Patch 001's theme,
  verified when it landed: every selector and variable in it was
  read out of the fork at v5.11.1. The pack copies its structure
  exactly, so no new upstream surface is involved at all.
- `patches/001-outlook-sunset-theme/apply-theme.mjs` — the applier:
  reads `GALLERY_THEME_CSS` (default `/patches/outlook-sunset.css`),
  GETs system-config, PUTs `theme.customCss`, reads back and
  compares. The pack changes nothing about it.
- `docker-compose.patches.yml` — the `gallery-patcher` service
  (entrypoint `node /patches/apply-theme.mjs`; environment currently
  `GALLERY_BASE_URL` + `GALLERY_ADMIN_API_KEY` only, so
  `GALLERY_THEME_CSS` is unset today and the default applies). The
  switching steps in the README are written against this file and
  the applier source, both read in full for this build.

## How the themes were made

A generator (`gen-themes.py`, shipped in this patch folder) holds
the outlook-sunset.css skeleton — sections 0–4, same comments
structure, same selectors, same variable names in the same order —
plus 10 palettes, and emits one complete CSS file per palette into
`assets/themes/`. The logo data-URI is lifted byte-for-byte from
outlook-sunset.css by the generator (never retyped). The shipped
generator was re-run after landing and reproduced all 10 files with
identical md5s — the pack is reproducible from the script.

The 10 palettes (accent = primary-500; full ramps are in the files):

| File | Family | Light accent | Dark accent | Dark bg |
|---|---|---|---|---|
| lavender-blush.css | pale lavender + pink (Penny's pick) | #ec4899 pink | #f472b6 | #17102b deep violet |
| tan-pink.css | tan + pink (Penny's pick) | #f43f5e rose | #fb7185 | #1d130c cocoa |
| rosewater.css | soft dusty pink | #e35d8f | #ea7ca6 | #200a16 rose-plum |
| peach-sorbet.css | peach + coral | #f97316 | #fb923c | #1c1008 ember brown |
| seafoam.css | mint + emerald | #10b981 | #34d399 | #0a1f1a sea green |
| glasshouse.css | glassy blues on deep blue | #3b82f6 | #60a5fa glow | #060d1f deep blue |
| ultraviolet.css | violet + lavender/pink | #8b5cf6 | #a78bfa | #120826 violet |
| bubblegum-noir.css | hot fuchsia on blue-plum | #d946ef | #e879f9 | #0d0616 blue-plum |
| plum-velvet.css | deep plum + berry | #b83a66 | #cd5585 | #180510 plum |
| mocha-rose.css | cocoa + dusty rose | #dd5f78 | #e77e90 | #170e0a cocoa |

Each file carries BOTH modes like outlook-sunset does (a `:root,
.light` block and a `.dark` block with the ramp flipped light), so
the mode switch never lands on a half-themed page. Dark chrome and
surfaces are the family's deep tints; **no file contains #000 or a
0 0 0 triplet** (checked mechanically).

## What was changed

- **NEW** `assets/themes/` — the 10 theme CSS files (~11.8 KB
  each).
- **NEW** `patches/012-theme-pack/README.md` — the pack doc with
  the theme table and the exact switching steps.
- **NEW** `patches/012-theme-pack/gen-themes.py` — the generator
  (paths resolved relative to its own location; run it from the
  repo to regenerate or extend the pack).
- **NEW** this file.
- **Dockerfile** — patch 012 section appended after 011: 10 COPY
  lines (`assets/themes/<name>.css` → `/patches/themes/<name>.css`)
  and a RUN guard that fails the build naming any file missing or
  empty after COPY. (Pre-012 region verified byte-identical to the
  shipped patch 011 Dockerfile before this section was appended.)
- **build.sh** — the 10 theme files added to the pre-flight
  `required` list; a new pre-flight step 2b validates all 10 with
  the same standard as step 2 (tinycss2 full parse where available,
  brace balance otherwise, and an exact count check); post-build
  verification gains the `/patches/themes/` check (file count = 10
  and a combined sha256 of the placed files against the repo
  files — any single-byte drift in any theme fails it).
- **patches/PATCHES.md** — entry 012 (above the "Not patches"
  section).
- NOT changed: `assets/outlook-sunset.css`, `assets/gold-theme.css`,
  the patch 001 applier, `docker-compose.patches.yml` (switching is
  an env value Penny sets when she wants a different theme — the
  steps are in the README), `build.bat`, patches
  002/008/009/010/011, any server file.

## Verification (all on the VM, 2026-12-03)

- **Full CSS parse** of all 10 files with tinycss2 1.5.1
  (installed to a scratch dir on the VM for this check): each file
  parses as 7 rules with 0 stylesheet errors and 0 declaration
  errors — the same rule count as outlook-sunset.css itself. PASS.
- **Skeleton identity:** with comments, hex colors, RGB triplets,
  and the data-URI normalized out, every theme file is
  byte-identical to outlook-sunset.css's normalized skeleton —
  same sections, selectors, variable names, property order. The
  ONLY differences anywhere are color values and the header/design
  comments. PASS.
- **Data-URI identity:** the logo `content: url("data:…")` string
  in each theme is byte-identical to outlook-sunset.css's. PASS.
- **No pure black:** no `#000`/`#000000` and no `0 0 0` triplet in
  any of the 10 files. PASS.
- **Contrast (WCAG ratios, computed from the palettes):** main text
  (`--immich-ui-dark` on `--immich-ui-light`) — light mode 12.83:1
  (tan-pink, the lowest) to 16.05:1 (glasshouse); dark mode
  15.40:1 (tan-pink) to 17.26:1 (plum-velvet). Secondary text
  (`--immich-ui-muted` on the same surfaces) — light mode 4.92:1
  (mocha-rose) to 5.72:1 (ultraviolet); dark mode 7.98:1 (tan-pink)
  to 8.39:1 (seafoam). Main text clears WCAG AAA (7:1) in both
  modes in all 10 themes; secondary text clears AA (4.5:1) in both
  modes in all 10. PASS.
- **Reproducibility:** the shipped `gen-themes.py`, run from its
  repo location, regenerated all 10 files with unchanged md5s.
  PASS.
- **build.sh:** `bash -n` PASS; `CHECK_ONLY=1 ./build.sh` full
  pre-flight PASS, exercising step 2b's brace-balance branch (the
  VM's python3 has no tinycss2); step 2b's tinycss2 branch was also
  run directly with the scratch-installed tinycss2 — all 10 parse.
  `.pms-build-state` untouched by check runs (still
  `2026.12.03.0`).
- **Dockerfile** follows the repo's existing COPY + RUN-guard idiom
  (no Docker on the VM to parse it further — same standing limit as
  every patch in this repo). NOT verified here: the real
  `docker build`, and the themes as actually rendered in the running
  UI (colors were verified as values and contrast ratios, not
  eyeballed on Penny's screen). The applier mechanism itself is
  patch 001's, already live, and the gold theme already sits on the
  same `GALLERY_THEME_CSS` switch path as a second file (patch 001
  documents switching to it) — the pack adds 10 more files to a
  path that already exists, it does not invent one.

## Deploy (Penny's PC — the exact steps)

Same deploy as patch 011 (both patches ride the same build). In
`C:\Users\llm_development\noodle-gallery`, with this repo updated
(git pull of noodle-gallery-patches):

1. `cd C:\Users\llm_development\noodle-gallery-patches`, `git pull`,
   then `.\build.bat` (or `./build.sh` in Git Bash). Expect, in
   pre-flight, an `ok:` line for each of the 10 theme files; during
   the Docker build `patch 012: all 10 theme-pack CSS files in
   place at /patches/themes`; and in verification
   `ok: /patches/themes/*.css (10 patch 012 theme files, combined sha256)`.
2. `cd C:\Users\llm_development\noodle-gallery`, then
   `docker compose -f docker-compose.yml -f docker-compose.patches.yml up -d`
3. The gallery still starts on Outlook Sunset (the default). To
   switch: follow "Switching themes" in
   `patches/012-theme-pack/README.md` — set `GALLERY_THEME_CSS` on
   the `gallery-patcher` service to the theme's `/patches/themes/…`
   path, re-run the patcher
   (`docker compose -f docker-compose.yml -f docker-compose.patches.yml run --rm gallery-patcher`),
   then Ctrl+F5 on the gallery tab.

Rollback, if ever wanted: the pack is inert until a theme is
selected — set `GALLERY_THEME_CSS` back to
`/patches/outlook-sunset.css` (or remove the line) and re-run the
patcher. Removing the pack itself is a repo revert + rebuild, like
any patch.
