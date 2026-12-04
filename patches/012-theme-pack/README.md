# 012 — Theme pack: 10 new themes (Penny, 2026-12-03)

**The ask.** "Can we make our own themes — like pale lavender with
pink, or tan and pink? Maybe just add like 10 themes?" Yes. Here are
10, riding the patch 001 applier that already exists: no new
mechanism, no new service, nothing pasted into Theme Settings by
hand.

**The pack.** Every file is built on the exact structure of
`assets/outlook-sunset.css` — same sections, same selectors, same
variables, only the color values change — so the applier treats each
one exactly like the existing themes. Each file is a complete
light + dark pair in one family (same split as Outlook Sunset), and
every dark background is a deep tinted near-black in the theme's
hue — **never pure black** (#000 appears in none of them).

| Theme | Set `GALLERY_THEME_CSS` to | The look |
|---|---|---|
| **Lavender Blush** | `/patches/themes/lavender-blush.css` | Penny's pick: pale lavender surfaces, true pink accent, lavender-to-pink stripe. Dark side: deep violet. |
| **Tan & Pink** | `/patches/themes/tan-pink.css` | Penny's pick: warm tan chrome, rose-red accent, golden-hour stripe. Dark side: warm cocoa. |
| **Rosewater** | `/patches/themes/rosewater.css` | The gentle one: dusty rose over barely-pink white. Dark side: deep rose-plum. |
| **Peach Sorbet** | `/patches/themes/peach-sorbet.css` | Pale peach and cream, coral-orange accent, last-minute-of-sunset stripe. Dark side: warm ember brown. |
| **Seafoam** | `/patches/themes/seafoam.css` | Pale mint, emerald accent, one kiss of pink in the stripe. Dark side: deep sea green-blue. |
| **Glasshouse** | `/patches/themes/glasshouse.css` | The glass one: layered translucent-look blues over a deep blue near-black, bright blue glow accent. Dark-first; light side is frosted pale blue. |
| **Ultraviolet** | `/patches/themes/ultraviolet.css` | Deep violet dark, lavender light, a pink turn in the stripe. |
| **Bubblegum Noir** | `/patches/themes/bubblegum-noir.css` | Hot fuchsia-pink over deep blue-plum near-black — bubblegum after dark. |
| **Plum Velvet** | `/patches/themes/plum-velvet.css` | Deep plum and muted berry — velvet, not neon. |
| **Mocha Rose** | `/patches/themes/mocha-rose.css` | Warm cocoa and dusty rose, both modes. |

**How the themes get in.** The Dockerfile COPYs the 10 files from
`assets/themes/` to `/patches/themes/` inside the derived image,
alongside the existing `/patches/outlook-sunset.css` and
`/patches/gold-theme.css` (both untouched; Outlook Sunset stays the
applier's default). A Dockerfile guard fails the build if any of
the 10 is missing after COPY, `build.sh` pre-flight parses all 10
(tinycss2 where available, brace balance otherwise) and its
post-build verification checks the count and a combined sha256 of
the placed files inside the image.

## Switching themes (the exact steps)

The applier is the `gallery-patcher` service in
`docker-compose.patches.yml`; it reads the theme path from its
`GALLERY_THEME_CSS` environment variable (patch 001's
`apply-theme.mjs`; when the variable is unset it applies
`/patches/outlook-sunset.css`).

1. Open `C:\Users\llm_development\noodle-gallery\docker-compose.patches.yml`
   and in the `gallery-patcher` service's `environment:` block add
   one line (example is Lavender Blush — use any path from the
   table above):
   `GALLERY_THEME_CSS: /patches/themes/lavender-blush.css`
2. From `C:\Users\llm_development\noodle-gallery`, re-run the
   applier once:
   `docker compose -f docker-compose.yml -f docker-compose.patches.yml run --rm gallery-patcher`
   (That is exactly what `scripts/apply-theme.sh` in the patches
   repo runs. A full `docker compose -f docker-compose.yml -f docker-compose.patches.yml up -d`
   also re-applies, because the patcher re-runs with the new env.)
   Expect the log line `applied /patches/themes/lavender-blush.css as theme.customCss and verified it by reading it back.`
3. Hard-refresh the gallery tab (Ctrl+F5). Done — no restart of the
   gallery itself; the Custom CSS is served live.

**Switch again:** change the path in step 1, repeat step 2.
**Back to Outlook Sunset:** remove the `GALLERY_THEME_CSS` line (or
set it to `/patches/outlook-sunset.css`) and repeat step 2.
**Back to gold:** set it to `/patches/gold-theme.css` and repeat
step 2 (patch 001's documented path, unchanged).

**Preview without editing the compose file:** a one-off run
overrides the variable for that run only —
`docker compose -f docker-compose.yml -f docker-compose.patches.yml run --rm -e GALLERY_THEME_CSS=/patches/themes/glasshouse.css gallery-patcher`.
The theme applies immediately, but the compose file is what sticks:
the next patcher run from the file (or a stack recreate) applies
whatever the file says.

**Notes and limits.**

- **Patch 013 (2026-12-04):** every pack file now also carries the
  "Build stamp label" section (a `body::after` pill printing
  "PMS Gallery · <build stamp>" under the stripe). The section is
  part of the generator's template, uses only theme variables (so
  it is identical in all 10 files and the pack's skeleton invariant
  is unchanged), and the patch 001 applier substitutes the real
  stamp at apply time. See `patches/013-inpage-stamp/README.md`.
- Same limits as patch 001: the patcher needs the one-time
  `GALLERY_ADMIN_API_KEY` in `.env` (already set up for 001); if
  someone sets `IMMICH_CONFIG_FILE` on the server, the applier's PUT
  is rejected and no theme applies.
- Web UI only — the mobile app does not read Custom CSS (standing
  repo limit, same as 001).
- Each theme's logo rule is inherited from outlook-sunset.css (the
  flower data-URI, byte-identical in all 10 files). With patch 002
  live the image files already are the flower, so the rule is the
  same art twice — no conflict, exactly as with 001.
- Glasshouse evokes the glass/deep-blue-glow look with layered
  blues; true backdrop-blur translucency is not something Custom
  CSS variables can switch on in this app, and the theme does not
  pretend otherwise.
- Readability was checked numerically, not eyeballed: main text
  contrast is 12.8:1 or better in light mode and 15.4:1 or better
  in dark mode across the pack; secondary (muted) text is 4.9:1 or
  better in light mode and 7.9:1 or better in dark mode. Full table
  in the BUILD-NOTE.
- Adding an 11th theme later: add its palette to
  `patches/012-theme-pack/gen-themes.py` (the generator that
  produced these files from the outlook-sunset skeleton), re-run
  it, and add the file to the Dockerfile COPY list + guard,
  `build.sh`'s required list, and the table above.

**Brittleness: LOW.** Pure CSS through patch 001's public API
surface; nothing in the pack touches an upstream file. An upstream
bump can only affect it the way it affects 001 (the system-config
route and the CSS variable names in the fork's theme) — re-check
with 001.
