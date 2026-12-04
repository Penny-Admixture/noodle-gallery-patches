# BUILD NOTE — patch 013, in-page build stamp (2026-12-04)

Built on the VM. No Docker build was run here (repo rule: static
verification only on the VM); the PC build is the deploy step at
the bottom.

## Why this patch exists — Part A: what patch 011 actually did live

Penny, after building + deploying 011 and 012 on 2026-12-03:
"it never showed up — I did all your steps and there's no build
error showing." Verified live on 2026-12-04 by fetching what the
**running** server on her PC serves (`http://localhost:2283`,
container `immich_server`, image
`noodle-gallery-server-patched:v5.11.1`,
`sha256:ccc871c28c4723afc68d9f5ce7e84a1989114cac5680ea51eaeca05536f80c77`):

- `GET /manifest.json` — the served manifest, verbatim fields:
  `"name": "PMS Gallery"`, `"short_name": "PMS Gallery"`.
  011's manifest half IS in effect.
- `GET /_app/immutable/nodes/0.CJrSd8cS.js` (26,594 chars as
  served) — the title assignment in the served code reads
  `` (….meta?.title||`Web`)??``} - PMS Gallery · 2026.12.03.1` ``.
  Exactly one stamp-shaped match: `PMS Gallery · 2026.12.03.1`.
  The `PATCH 011` marker is present; `__PMS_BUILD__` is absent
  (substituted); `Noodle Gallery` is absent. So the browser tab
  title really is e.g. **"Photos - PMS Gallery · 2026.12.03.1"**.
- `GET /` — the served `index.html` contains **no `<title>`
  element at all**; the title exists only at runtime, set by the
  layout node above.

Conclusion: **patch 011 is live and working exactly as built.**
Its stamp lives only in (a) the runtime-set tab title and (b) the
PWA manifest name. The page itself renders its name as an image —
patch 002's art, already Penny's — so the page looks identical to
before, no error exists anywhere, and there was nothing for Penny
to see. She was right; the change was invisible where she looks.
Patch 013 (below) puts the stamp on the page.

## What was changed

- **`assets/outlook-sunset.css`** — new final section "5. Build
  stamp label (patch 013)": a `body::after` pill hanging from the
  stripe (top = stripe height, right 12px) with
  `content: "PMS Gallery · " + placeholder`, styled only from theme
  tokens (chrome / text / border variables), plus the
  asset-viewer hide rule. The section comment deliberately never
  spells the placeholder token (patch 011's discipline), so the
  token occurs exactly once in the file — in the `content` string.
- **`assets/themes/*.css` (all 10)** — the identical section,
  emitted by the generator (next item); diffing a regenerated file
  against its pre-013 self shows the section is the ONLY change.
- **`patches/012-theme-pack/gen-themes.py`** — the template gains
  the same section 5 (it references only theme variables, so it is
  identical in every generated file) + a docstring note.
- **`patches/001-outlook-sunset-theme/apply-theme.mjs`** — the
  applier learns the patch 013 step: if the theme CSS carries the
  placeholder, read the stamp from `GALLERY_BUILD_STAMP_FILE`
  (default `/patches/pms-build.txt`), validate `YYYY.MM.DD.N`,
  substitute before the compare/PUT/read-back flow; missing or
  malformed stamp file = exit 1 with the reason, theme NOT
  applied. Header comment documents the new env var. Themes
  without the placeholder skip the step entirely.
- **`Dockerfile`** — patch 013 section appended after 012: writes
  `$PMS_BUILD` (the same build-arg 011 uses, in scope from 011's
  `ARG`) to `/patches/pms-build.txt`; guards the stamp's shape and
  the placeholder's presence in the placed outlook-sunset.css and
  all 10 placed pack files, naming the file on failure.
- **`build.sh`** — header note (the stamp also feeds 013);
  pre-flight step 2c (each of the 11 theme files carries exactly
  one placeholder); post-build verification (the stamp file holds
  exactly this build's stamp; the placeholder survived in all 11
  placed theme files).
- **Docs, same commit:** this note + `patches/013-inpage-stamp/
  README.md` (new); `patches/PATCHES.md` entry 013; patch 001
  README (applier extension), patch 012 README (label section +
  generator note), repo `README.md` patch list, `MINIMAP.md`
  state addendum, `scripts/apply-theme.sh` comment (gold carries
  no label).
- NOT changed: `docker-compose.patches.yml` (same image, same
  patcher service — the applier's new step is transparent to it),
  `build.bat` / `deploy.bat`, `.pms-build-state` (no number
  consumed by any VM-side check), the gold theme (verbatim,
  untouched), any upstream file, patches 002/008/009/010/011/012
  payloads.

## Verification (all on the VM, 2026-12-04)

- **Generator baseline:** before editing, the unmodified
  `gen-themes.py` reproduced all 10 shipped pack files
  byte-identically. After the template edit, regeneration changed
  each file by exactly the appended section 5 (diff-verified on
  lavender-blush; placeholder count = 1 in all 11 theme files).
- **Skeleton invariant:** with comments, hex colors, RGB triplets,
  and the data-URI normalized out, all 11 theme files' skeletons
  are byte-identical — the 012 invariant survives 013.
- **CSS parse:** tinycss2 full parse of all 11 files: 9 rules, 0
  errors, 0 declaration errors each. (build.sh's own pre-flight
  used its brace-balance fallback on this VM — tinycss2 is not
  installed system-wide here; the full parse above ran in a
  scratch venv.)
- **Label contrast** (text token `--immich-ui-dark` on chrome
  token `--gallery-chrome`, computed per theme per mode): light
  mode 9.85:1–14.21:1, dark mode 13.77:1–16.48:1 — worst case
  9.85:1 (Tan & Pink, light), clearing WCAG AAA (7:1) in all 22
  combinations.
- **Applier, mock-server test** (throwaway node mock of
  `/api/system-config`, the Build 1 pattern): (1) outlook-sunset +
  stamp file `2026.12.04.1` → applied; the CSS the server holds
  contains `PMS Gallery · 2026.12.04.1` and no placeholder;
  (2) re-run → idempotent no-op ("already has this exact Custom
  CSS"); (3) pack theme (seafoam) + missing stamp file → exit 1,
  nothing applied; (4) malformed stamp (`banana`) → exit 1,
  nothing applied; (5) gold theme + missing stamp file → applied
  normally, no substitution attempted; (6) pack theme + good
  stamp → applied with the stamp; (7) no API key → exit 1 with
  instructions (001's standing behavior, unchanged). All PASS.
  `node --check` on the applier: PASS.
- **Dockerfile 013 RUN logic**, simulated path-adjusted against a
  scratch `/patches` layout with the real theme files: stamp file
  written, shape grep passes, placeholder greps pass for all 11
  files; negative test — a malformed stamp fails the shape grep.
  PASS. (The Dockerfile itself follows the repo's RUN-guard idiom;
  no Docker on the VM to parse it further — the standing limit.)
- **`bash -n build.sh`: PASS. `CHECK_ONLY=1 ./build.sh`: full
  pre-flight PASS** including the new step 2c (11 "carries the
  patch 013 stamp placeholder" lines), and `.pms-build-state`
  untouched (still `2026.12.03.0` on the VM) — check runs never
  consume a build number.
- NOT verified here (needs the PC build + deploy below): the real
  `docker build`, the rendered pill in a browser, and the
  patcher's stamp line in the compose logs.

## Deploy (Penny's PC — the exact steps)

In `C:\Users\llm_development\noodle-gallery-patches`:

1. `git pull`
2. `.\build.bat` — expect the usual `patch 011 build stamp:
   YYYY.MM.DD.N (recorded in .pms-build-state)` line (the next
   number for the day she builds), then in the Docker build
   `patch 013: stamp file /patches/pms-build.txt written
   (YYYY.MM.DD.N); stamp-label placeholder present in all 11
   theme files`, and in verification
   `ok: /patches/pms-build.txt (patch 013 stamp file, YYYY.MM.DD.N)`
   and `ok: patch 013 stamp placeholder present in the placed
   outlook-sunset.css and all 10 theme-pack files`.
3. `.\deploy.bat`
4. Watch the patcher once (optional):
   `docker compose logs gallery-patcher` should show
   `patch 013: substituted build stamp YYYY.MM.DD.N into the
   theme's stamp label.` followed by the usual applied-and-
   verified line.
5. In the browser: one hard refresh (Ctrl+F5) on the gallery tab.
   **Confirm:** a small pill hangs from the sunset stripe at the
   top-right of the window reading **"PMS Gallery · YYYY.MM.DD.N"**
   — the same stamp as the browser tab's title. If the tab shows
   the new stamp but no pill appears, the Custom CSS on the server
   is stale (check the patcher log); if the pill shows a
   placeholder instead of a stamp, the patcher failed loudly in
   its log — it cannot apply a placeholder silently.

Rollback, if ever wanted: check out the previous commit of this
repo, rebuild, deploy — the label section leaves with the theme
files, the applier's substitution step leaves with it, and the
gallery returns to exactly the 011+012 state.
