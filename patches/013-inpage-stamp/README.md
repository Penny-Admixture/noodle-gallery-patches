# 013 — In-page build stamp (Penny, 2026-12-04)

**The ask.** Patch 011 put Penny's name and the build stamp on the
app — but only where the *browser* shows them: the tab title and the
PWA manifest. On the page itself nothing changed, so after building
and deploying 011 + 012 Penny reported, correctly: "it never showed
up." This patch prints the stamp on the page.

**Why 011 was invisible — verified live, 2026-12-04.** Read off the
running server on Penny's PC (HTTP fetches against
`localhost:2283`, not the image on disk):

- `GET /manifest.json` → `"name": "PMS Gallery"`,
  `"short_name": "PMS Gallery"`. 011's manifest half is live.
- `GET /_app/immutable/nodes/0.CJrSd8cS.js` → the title code reads
  `` … - PMS Gallery · 2026.12.03.1` `` — the placeholder is gone,
  "Noodle Gallery" is gone, the `PATCH 011` marker is present. The
  tab title really is "Photos - PMS Gallery · 2026.12.03.1".
- `GET /` → the served `index.html` has **no `<title>` element**;
  the title exists only at runtime, set by that layout node.
- The app chrome renders its name as an **image** (the Logo
  component switches `<img>` files; the wide slots already carry
  Penny's art via patch 002). There is no text wordmark on the page
  to rename, and 011 changed none of the images.

So 011 did exactly what it was built to do; there was simply
nothing on the page to see. Her build did not fail and no error was
ever going to show. The fix is a visible element, below.

**The patch.** A label pill that hangs from the signature stripe at
the top-right of the window, reading **"PMS Gallery · YYYY.MM.DD.N"**
— on every page, in every 001/012 theme, in light and dark mode.

1. **Theme CSS (the visible half).** Every theme the patch 001
   applier can serve — `assets/outlook-sunset.css` plus the 10
   patch 012 files in `assets/themes/` — gains a final section,
   "5. Build stamp label (patch 013)": a `body::after` rule whose
   `content` is the label text with a placeholder token where the
   stamp goes, positioned `fixed` at `top: var(--sunset-stripe-height)`
   / `right: 12px` (hanging from the stripe's bottom edge, never
   covering the stripe), styled entirely from the theme's own
   tokens (`--gallery-chrome` background, `--immich-ui-dark` text,
   `--immich-ui-default-border` border), `pointer-events: none`,
   the stripe's z-index (200), and a `body.asset-viewer-open::after`
   hide rule that mirrors the stripe's. Because the rule uses only
   theme variables, it is byte-identical in all 11 files — the 012
   skeleton invariant (same structure, only colors differ) still
   holds, verified mechanically — and it matches whichever theme
   and mode is active. Label contrast, computed per theme per mode
   (text token on chrome token): **9.85:1 or better everywhere**
   (worst case Tan & Pink light) — clears WCAG AAA (7:1) in all 22
   combinations. The 012 generator (`gen-themes.py`) emits the
   section, so regenerating the pack keeps it.
2. **The stamp file (the Dockerfile half).** A new Dockerfile
   section writes the `PMS_BUILD` build-arg — the *same* arg, from
   the *same* source (build.sh computing `YYYY.MM.DD.N` from
   `.pms-build-state`), that patch 011 substitutes into the layout
   node — to `/patches/pms-build.txt` inside the image, and guards
   its shape plus the placeholder's presence in all 11 placed theme
   files. One stamp, one source of truth: there is no second
   counter and no second place a stamp is minted.
3. **The applier (the substitution half).** Patch 001's
   `apply-theme.mjs` learns one step: if the theme CSS it read
   carries the placeholder, it reads the stamp from the stamp file
   (env `GALLERY_BUILD_STAMP_FILE`, default `/patches/pms-build.txt`),
   validates its shape, and substitutes it **before** the compare /
   PUT / read-back flow — which then runs on the substituted text
   exactly as before, so idempotence and verification are unchanged
   (same file + same stamp = same CSS = no-op re-run). The theme
   files in the image keep the placeholder byte-for-byte, so
   build.sh's existing sha256 verifications of them stay exact;
   substitution happens at apply time, never in the placed files.

**Failure modes — all loud, per the repo contract:**

- Stamp file missing or malformed while the theme carries the
  placeholder → the applier exits 1 naming the reason; the theme is
  NOT applied, and the raw placeholder can never reach the page.
- Placeholder missing from any placed theme file → the Dockerfile
  013 guards stop the build naming the file.
- Placeholder count ≠ 1 in any of the 11 repo theme files →
  build.sh pre-flight (new step 2c) fails before Docker runs.
- Post-build, build.sh verifies `/patches/pms-build.txt` holds
  exactly the stamp of this build and that the placeholder survived
  in all 11 placed theme files.

**Interaction with other patches.** 011 owns the title + manifest;
013 owns the on-page label; they share the stamp by construction
(same build-arg), so the tab and the pill always agree. 001's
applier is the delivery vehicle (its README documents the
extension); 012's files and generator carry the label section (its
README notes it). Nothing server-side changes; no upstream file is
touched — the label lives entirely in Custom CSS, patch 001's
sanctioned channel.

**Known limits.**

- **The gold theme shows no label.** `assets/gold-theme.css` is
  Penny's pre-Sunset theme preserved *verbatim* from her backup;
  it predates 013 and carries no placeholder, so the applier skips
  substitution and the page shows no pill while gold is active.
  (The tab title is still stamped — that's 011, theme-independent.)
  Switching back to any 001/012 theme restores the label.
- **The pill overlays the header's top-right corner zone.** It
  hangs below the stripe at the window's top-right, pointer-
  transparent, above the app (z-index 200, same as the stripe).
  It cannot block clicks; at very narrow widths it may visually
  overlap the navbar's rightmost controls. It hides in the
  fullscreen asset viewer, like the stripe.
- **A theme hand-pasted into Theme Settings** (the emergency path)
  would show the raw placeholder, because substitution is the
  applier's job. The applier is the supported path; it re-runs on
  every stack start and repairs the value.
- Web UI only — the mobile app does not read Custom CSS (standing
  repo limit, same as 001/012).

**Brittleness: LOW.** No upstream file is touched and no new
upstream surface is used: the label rides `theme.customCss` through
patch 001's public API, and the stamp file is our own file in our
own image. An upstream bump affects 013 only as it affects 001
(the system-config route) — re-check with 001. What to re-check if
the label ever looks wrong: that the fork still renders Custom CSS
unlayered after `app.css`, and that `body::before`/`::after` are
still free (the fork's own CSS does not use them at v5.11.1 — the
stripe has relied on `::before` since 001).

**Detail:** build record in `patches/013-inpage-stamp/BUILD-NOTE.md`
(verification results + the live Part A evidence).
