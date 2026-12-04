# 011 — PMS Gallery branding + build stamp (Penny, 2026-12-03)

**The ask.** The app is PMS Gallery now — Penny's name for it, same
family as PMS Notes — and every build must say which build it is, in
her format: the date with a dot number after it (`2026.12.03.1`). Her
reason: without a name and a build number on the thing itself, it is
"really fucking hard to know what's what."

**Recon — where the name actually lives in v5.11.1.** Read out of the
published `ghcr.io/open-noodle/gallery-server:v5.11.1` web build
(`build/www/` in the extracted image, `~/workspace/gallery-008`):

- **The name in the app chrome is an image, not text.** The Logo
  component (`_app/immutable/chunks/BOPc2P9K.js`) only switches an
  `<img>` between the 8 `gallery-logo-*.svg` files; nothing renders a
  text wordmark next to it. Inside the SVGs the letterforms are
  vector `<path>`s — there is no `<text>` element and no "Noodle"
  string in any of them. The wide slots (sidebar / login wordmark)
  already carry Penny's own art via patch 002, so there is no stock
  name left to rename in the chrome. (If the wordmark ART itself is
  ever to change, that is new art under patch 002, not this patch.)
- **The only text name the client renders is the page title.** The
  root layout node, `_app/immutable/nodes/0.CJrSd8cS.js`, sets
  `document.title = `${page} - Noodle Gallery``. "Noodle Gallery"
  occurs exactly **once** in that file — and that file is the only
  node/entry file containing it at all. Every other hit in the web
  build is a translation string inside a locale chunk (onboarding and
  backup texts), plus `.well-known/security.txt` — none of them is
  the name at the top of the app.
- **`index.html` has no `<title>` element** (the title is set at
  runtime by the layout above), so there is nothing to win there.
  Its only "Noodle Gallery" is the `<noscript>` fallback text, which
  never renders in a JS-capable browser; left alone on purpose.
- **`manifest.json` names the app**: `"name": "Noodle Gallery"`,
  `"short_name": "Gallery"`. It is a static file with a stable,
  non-hashed name — the PWA / installed-app name — so it is a cheap
  second overlay.

**The patch.** Two overlays plus a build-time stamp:

1. `overlay/0.CJrSd8cS.js` — the v5.11.1 root layout node lifted from
   the published image with ONE edit: the title suffix
   ` - Noodle Gallery` becomes ` - PMS Gallery · __PMS_BUILD__`,
   plus a `PATCH 011` marker comment at the top of the file. The
   placeholder token occurs exactly once (the marker deliberately
   does not spell it out, so the count stays one).
2. `overlay/manifest.json` — the upstream manifest with only
   `"name"` and `"short_name"` changed to `"PMS Gallery"`.
3. **The stamp is generated, never hand-edited.** `build.sh`
   computes `YYYY.MM.DD.N` at build time: today's date plus a
   per-day counter persisted in `.pms-build-state` at the repo root
   (one line: the last stamp handed out; it ships as
   `2026.12.03.0`, so the first build after this patch lands stamps
   `.1`). It passes the stamp as the `PMS_BUILD` build-arg, and a
   Dockerfile `RUN` substitutes it for the placeholder in the placed
   layout node (via `node -e` — node is guaranteed present in this
   image — asserting exactly one placeholder exists). Every page
   title then reads e.g. **"Photos - PMS Gallery · 2026.12.03.1"**:
   the name and the build, at the top, on every page. A rebuild the
   same day bumps the dot number; `CHECK_ONLY=1` runs never consume
   one; a failed build may skip a number (a gap is honest, a reused
   number would not be).

**Delivery details that matter:**

- The Dockerfile checks BOTH targets **before** COPYing (patch
  002/010's pattern): the upstream layout node must exist AND still
  contain ` - Noodle Gallery`; the upstream manifest must exist AND
  still contain `"name": "Noodle Gallery"`. If upstream renamed
  either, the build stops there with a named reason.
- `PMS_BUILD` is validated in the Dockerfile against the
  `YYYY.MM.DD.N` shape before substitution. A bare `docker build`
  (no build-arg) fails this section loudly — the stamp only exists
  when build.sh computes it, which is the point.
- After substitution, guards verify: no placeholder remains, the
  placed node reads `PMS Gallery · <stamp>`, no `Noodle Gallery`
  remains in it, the `PATCH 011` marker is present, and the placed
  manifest names the app `PMS Gallery` with no `Noodle Gallery` left.
- Both files ship with precompressed siblings (`.br` / `.gz`) holding
  the UNPATCHED bytes. The Dockerfile deletes all four and guards
  their absence — a static server negotiating precompressed variants
  falls back to the plain files, which are ours.
- `build.sh` post-build verification: sha256 of the placed manifest
  against the repo overlay; grep checks on the placed layout node
  (exact `PMS Gallery · <stamp>`, a stamp-shaped string, no
  placeholder, no `Noodle Gallery`); absence of all four
  precompressed siblings.
- The service worker does not precache `_app/immutable` (verified
  under patch 010), so no SW staleness; a browser may still hold the
  old node in its HTTP cache — one hard refresh (Ctrl+F5) after
  deploying clears it.

**Interaction with other patches.** 002 owns the logo images (the
chrome's visual identity); 011 owns the text name (title + manifest).
They do not overlap. 001/012 themes are untouched — the title is not
themed. Nothing server-side changes.

**Brittleness: MEDIUM — version-exact for the layout node; LOW for
the manifest.** The node's content-hashed filename guarantees the
overlay must be regenerated on every upstream bump, never carried
forward. Regeneration procedure: pull the new gallery-server image,
find the root layout node under `/build/www/_app/immutable/nodes/`
(the node that sets the page title with the ` - Noodle Gallery`
suffix — at v5.11.1 it is `nodes/0.*.js`), lift it, swap the suffix
to ` - PMS Gallery · ` + the placeholder token, add the `PATCH 011`
marker comment (without spelling the token out), then verify:
`node --check` passes, exactly one placeholder occurrence, zero
`Noodle Gallery` hits, and a byte-compare against the lifted original
shows the swap is the ONLY difference. The manifest overlay is just
the two name fields of the new upstream manifest. Then update the
node filename in this README, the Dockerfile, `build.sh`, and
`patches/PATCHES.md`.

**Failure mode:** the Dockerfile guards stop the build with a named
reason — the derived image is never produced with a half-applied,
unstamped, or stale 011.
