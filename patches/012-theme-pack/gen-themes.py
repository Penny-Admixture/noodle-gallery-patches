#!/usr/bin/env python3
"""Generate the Patch 012 theme pack from the outlook-sunset.css skeleton.

Every generated file has the EXACT structure of assets/outlook-sunset.css
(same sections, selectors, variables, property order); only color values
(and the header/design comments) differ. The logo data-URI is lifted
byte-for-byte from outlook-sunset.css.

Section 5 (the patch 013 build-stamp label) is part of the template: it
uses only theme variables, so it is identical in every generated file,
exactly as it is in outlook-sunset.css. See
patches/013-inpage-stamp/README.md.
"""
import re, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'outlook-sunset.css'))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'themes'))
src = open(SRC, encoding='utf8').read()
m = re.search(r'content: url\("data:image/svg\+xml[^"]*"\)', src)
assert m, 'data URI not found'
DATAURI = m.group(0)[len('content: '):]  # url("data:...")

def rgb(h):
    h = h.lstrip('#')
    return f"{int(h[0:2],16)} {int(h[2:4],16)} {int(h[4:6],16)}"

# ramp = [50,100,200,300,400,500,600,700,800,900,950]
THEMES = [
 dict(
  slug='lavender-blush', name='LAVENDER BLUSH',
  desc="Penny's pick: pale lavender with pink. Lavender-tinted surfaces,\n   a true pink accent, and a lavender-to-pink stripe. Light-first;\n   the dark side goes deep violet (never black) with the same pink.",
  sky='#f9a8d4', stripe=['#c4b5fd','#f0abfc','#f9a8d4','#fbcfe8','#e9d5ff','#f472b6'], sel='#500724',
  light=dict(chrome='#e9e4f5', ramp=['#fdf2f8','#fce7f3','#fbcfe8','#f9a8d4','#f472b6','#ec4899','#db2777','#be185d','#9d174d','#831843','#500724'],
             surface='#faf8ff', text='#35224d', muted='#6d5f9e', gray='#eee9fa', border='#ddd3f2', bg='#f3f0fc'),
  dark=dict(chrome='#1d1436', ramp=['#500724','#831843','#9d174d','#be185d','#db2777','#f472b6','#f9a8d4','#fbcfe8','#fce7f3','#fdf2f8','#fdf2f8'],
            surface='#17102b', text='#f1ecfc', muted='#b3a6d9', gray='#251b45', border='#3a2c63', bg='#17102b'),
 ),
 dict(
  slug='tan-pink', name='TAN & PINK',
  desc="Penny's pick: warm tan with pink. Creamy tan chrome, a rose-red\n   accent, and a golden-hour stripe. The dark side is warm cocoa\n   brown (never black) with the rose lit up.",
  sky='#fda4af', stripe=['#d97706','#f59e0b','#fda4af','#ffe4e6','#fef3c7','#fb7185'], sel='#4c0519',
  light=dict(chrome='#e7dbc8', ramp=['#fff1f2','#ffe4e6','#fecdd3','#fda4af','#fb7185','#f43f5e','#e11d48','#be123c','#9f1239','#881337','#4c0519'],
             surface='#fdf9f3', text='#3f2a1d', muted='#7d6350', gray='#f0e6d6', border='#e0d0b8', bg='#f7f1e6'),
  dark=dict(chrome='#241811', ramp=['#4c0519','#881337','#9f1239','#be123c','#e11d48','#fb7185','#fda4af','#fecdd3','#ffe4e6','#fff1f2','#fff1f2'],
            surface='#1d130c', text='#f7ead9', muted='#c4a68c', gray='#2e2015', border='#4a3421', bg='#1d130c'),
 ),
 dict(
  slug='rosewater', name='ROSEWATER',
  desc="Soft pink on pink-tinted white — the gentle one. A dusty rose\n   accent over barely-pink surfaces; the dark side is deep rose-plum\n   (never black).",
  sky='#f1a3c2', stripe=['#f7c9dc','#f9a8d4','#fda4af','#fff1f2','#fbcfe8','#ea7ca6'], sel='#420f24',
  light=dict(chrome='#f7e3ec', ramp=['#fdf3f7','#fbe4ee','#f7c9dc','#f1a3c2','#ea7ca6','#e35d8f','#c93a72','#a82a5c','#8a254d','#6f2040','#420f24'],
             surface='#fffafc', text='#47152b', muted='#8a5570', gray='#f9e8f0', border='#f0d3e0', bg='#fdf3f7'),
  dark=dict(chrome='#2a0e1e', ramp=['#420f24','#6f2040','#8a254d','#a82a5c','#c93a72','#ea7ca6','#f1a3c2','#f7c9dc','#fbe4ee','#fdf3f7','#fdf3f7'],
            surface='#200a16', text='#fbeef4', muted='#cf9db4', gray='#331222', border='#52203a', bg='#200a16'),
 ),
 dict(
  slug='peach-sorbet', name='PEACH SORBET',
  desc="Pale peach and cream with a coral-orange accent and a stripe\n   like the last minute of sunset. The dark side is warm ember\n   brown (never black).",
  sky='#fdba74', stripe=['#fdba74','#fda4af','#fecdd3','#ffedd5','#fef3c7','#fb923c'], sel='#431407',
  light=dict(chrome='#fdeeda', ramp=['#fff7ed','#ffedd5','#fed7aa','#fdba74','#fb923c','#f97316','#ea580c','#c2410c','#9a3412','#7c2d12','#431407'],
             surface='#fffcf7', text='#4a2410', muted='#8a6544', gray='#fdf0dd', border='#f5ddba', bg='#fff7ed'),
  dark=dict(chrome='#26180c', ramp=['#431407','#7c2d12','#9a3412','#c2410c','#ea580c','#fb923c','#fdba74','#fed7aa','#ffedd5','#fff7ed','#fff7ed'],
            surface='#1c1008', text='#fdeedd', muted='#cda27e', gray='#2f1d0f', border='#4d3016', bg='#1c1008'),
 ),
 dict(
  slug='seafoam', name='SEAFOAM',
  desc="Pale mint with an emerald accent and one kiss of pink in the\n   stripe. The dark side is deep sea green-blue (never black),\n   lit from inside.",
  sky='#6ee7b7', stripe=['#a7f3d0','#99f6e4','#bae6fd','#fbcfe8','#fef9c3','#6ee7b7'], sel='#022c22',
  light=dict(chrome='#dff5ec', ramp=['#ecfdf5','#d1fae5','#a7f3d0','#6ee7b7','#34d399','#10b981','#059669','#047857','#065f46','#064e3b','#022c22'],
             surface='#f8fdfb', text='#0b2e24', muted='#41705f', gray='#e6f4ee', border='#cfe8dc', bg='#effaf4'),
  dark=dict(chrome='#0e2a23', ramp=['#022c22','#064e3b','#065f46','#047857','#059669','#34d399','#6ee7b7','#a7f3d0','#d1fae5','#ecfdf5','#ecfdf5'],
            surface='#0a1f1a', text='#e6f7ef', muted='#93bfa9', gray='#14332b', border='#1f4d3e', bg='#0a1f1a'),
 ),
 dict(
  slug='glasshouse', name='GLASSHOUSE',
  desc="The glass one: layered translucent-look blues over a deep blue\n   near-black, with a bright blue glow for the accent — the clear-\n   electronics, deep-blue-glow look. Dark-first; the light side is\n   frosted pale blue. Backgrounds are deep BLUE, never black.",
  sky='#7dd3fc', stripe=['#1e40af','#2563eb','#38bdf8','#7dd3fc','#bfdbfe','#3b82f6'], sel='#172554',
  light=dict(chrome='#dbeafe', ramp=['#eff6ff','#dbeafe','#bfdbfe','#93c5fd','#60a5fa','#3b82f6','#2563eb','#1d4ed8','#1e40af','#1e3a8a','#172554'],
             surface='#f4f9ff', text='#0a1c38', muted='#4d6a94', gray='#e3eefc', border='#c3d7f5', bg='#eaf2fe'),
  dark=dict(chrome='#0a1730', ramp=['#172554','#1e3a8a','#1e40af','#1d4ed8','#2563eb','#60a5fa','#93c5fd','#bfdbfe','#dbeafe','#eff6ff','#eff6ff'],
            surface='#060d1f', text='#e3eefc', muted='#93a9d1', gray='#0e1e3d', border='#1d3461', bg='#060d1f'),
 ),
 dict(
  slug='ultraviolet', name='ULTRAVIOLET',
  desc="Deep violet dark with lavender light and a pink turn in the\n   stripe. Dark-first; the light side is pale violet with the same\n   purple accent. Backgrounds are violet-dark, never black.",
  sky='#c4b5fd', stripe=['#7c3aed','#a78bfa','#f0abfc','#f9a8d4','#c4b5fd','#8b5cf6'], sel='#2e1065',
  light=dict(chrome='#e6e1fb', ramp=['#f5f3ff','#ede9fe','#ddd6fe','#c4b5fd','#a78bfa','#8b5cf6','#7c3aed','#6d28d9','#5b21b6','#4c1d95','#2e1065'],
             surface='#fbfaff', text='#2e1065', muted='#6a5a99', gray='#eeeafd', border='#d9d0f7', bg='#f3f1fe'),
  dark=dict(chrome='#190b38', ramp=['#2e1065','#4c1d95','#5b21b6','#6d28d9','#7c3aed','#a78bfa','#c4b5fd','#ddd6fe','#ede9fe','#f5f3ff','#f5f3ff'],
            surface='#120826', text='#f0ebfd', muted='#b0a1de', gray='#1f1142', border='#37236b', bg='#120826'),
 ),
 dict(
  slug='bubblegum-noir', name='BUBBLEGUM NOIR',
  desc="Hot fuchsia-pink over a deep blue-plum near-black — bubblegum\n   after dark. The light side is pale fuchsia-grey with the same\n   magenta accent. Backgrounds are blue-plum, never black.",
  sky='#f0abfc', stripe=['#86198f','#c026d3','#e879f9','#f0abfc','#f9a8d4','#d946ef'], sel='#4a044e',
  light=dict(chrome='#f3e4f7', ramp=['#fdf4ff','#fae8ff','#f5d0fe','#f0abfc','#e879f9','#d946ef','#c026d3','#a21caf','#86198f','#701a75','#4a044e'],
             surface='#fdfaff', text='#3d0a42', muted='#7d5a8c', gray='#f6e9fa', border='#ead1f2', bg='#f9f0fc'),
  dark=dict(chrome='#150a24', ramp=['#4a044e','#701a75','#86198f','#a21caf','#c026d3','#e879f9','#f0abfc','#f5d0fe','#fae8ff','#fdf4ff','#fdf4ff'],
            surface='#0d0616', text='#f7eafd', muted='#bd9bd6', gray='#1c1030', border='#33204f', bg='#0d0616'),
 ),
 dict(
  slug='plum-velvet', name='PLUM VELVET',
  desc="Deep plum and berry — velvet, not neon. A muted berry accent\n   over dusty plum surfaces; the dark side is plum so deep it is\n   almost (but never) black.",
  sky='#e088ac', stripe=['#7f2143','#b83a66','#e088ac','#f6e0ea','#f9a8d4','#cd5585'], sel='#2b0a18',
  light=dict(chrome='#f0dde6', ramp=['#fbf2f6','#f6e0ea','#edb8cf','#e088ac','#cd5585','#b83a66','#9c2a52','#7f2143','#5f1a33','#471326','#2b0a18'],
             surface='#fdf8fa', text='#380d20', muted='#83566a', gray='#f6e7ee', border='#e8ccd9', bg='#faf0f4'),
  dark=dict(chrome='#22091a', ramp=['#2b0a18','#471326','#5f1a33','#7f2143','#9c2a52','#cd5585','#e088ac','#edb8cf','#f6e0ea','#fbf2f6','#fbf2f6'],
            surface='#180510', text='#f9edf3', muted='#c79bab', gray='#2a0e1d', border='#471c31', bg='#180510'),
 ),
 dict(
  slug='mocha-rose', name='MOCHA ROSE',
  desc="Warm cocoa and dusty rose. Mocha-cream surfaces with a muted\n   rose accent by day; by night, deep cocoa (never black) with\n   the rose warmed up.",
  sky='#f0a3b0', stripe=['#92400e','#d97706','#f0a3b0','#fbe5e8','#fde68a','#dd5f78'], sel='#380f1a',
  light=dict(chrome='#eadfd2', ramp=['#fdf3f4','#fbe5e8','#f7ccd2','#f0a3b0','#e77e90','#dd5f78','#c2435c','#a03349','#7d293b','#5c1f2d','#380f1a'],
             surface='#fdfaf6', text='#33231c', muted='#7f6a58', gray='#f3e9dd', border='#e2d2bf', bg='#f8f1e7'),
  dark=dict(chrome='#20130d', ramp=['#380f1a','#5c1f2d','#7d293b','#a03349','#c2435c','#e77e90','#f0a3b0','#f7ccd2','#fbe5e8','#fdf3f4','#fdf3f4'],
            surface='#170e0a', text='#f6ead9', muted='#c2a58d', gray='#291a12', border='#453122', bg='#170e0a'),
 ),
]

TEMPLATE = """/* ==========================================================================
   {name} — custom theme for Noodle Gallery (Immich fork v5.11.1)
   --------------------------------------------------------------------------
   {desc}
   Patch 012 theme pack: built on the exact structure of
   assets/outlook-sunset.css (same sections, selectors and variables —
   only the color values change), so it applies through the same
   Patch 001 applier. To use it: set
   GALLERY_THEME_CSS=/patches/themes/{slug}.css on the gallery-patcher
   service and re-run the patcher — see patches/012-theme-pack/README.md.
   ========================================================================== */

/* --- 0. Knobs ------------------------------------------------------------
   Retune the look here without touching anything else:
   --sunset-stripe-height: how tall the band across the top is.
   --sunset-sky: the highlight color (selection, stripe).
   (Knob names are outlook-sunset.css's, kept identical in every theme
   in the pack so all themes share one structure.)
   ------------------------------------------------------------------------- */
:root {{
  --sunset-stripe-height: 10px;
  --sunset-sky: {sky};
}}

/* --- 1. Logo swap ---------------------------------------------------------
   The fork renders its mark as <img alt="Gallery logo"> (Logo.svelte).
   Only the square icon variant is swapped (it carries the `aspect-square`
   class — the navbar, sidebar, loading states). The wide inline/stacked
   wordmarks (login page, etc.) keep the stock gallery wordmark, because
   the flower is a square mark and would squash into a wide slot.
   The second selector is a harmless fallback for the upstream alt text
   ("Immich Logo") in case any upstream component still renders it.
   The flower mark is deep blue (#1E3CDC); the brightness filter lifts it
   so it reads on darker chrome. Delete the filter line for the
   pure, unaltered mark. (With Patch 002 active the image files already
   ARE the flower, so this rule is the same art twice — no conflict.)
   ------------------------------------------------------------------------- */
img[alt="Gallery logo"].aspect-square,
img[alt="Immich Logo"].aspect-square {{
  content: {datauri};
  filter: brightness(1.5) saturate(1.15);
}}

/* --- 2. Signature stripe ---------------------------------------------------
   A fixed band across the very top of the window in this theme's
   colors. It sits above the navbar (z-index 200) and is
   pointer-transparent, so it never blocks clicks. It paints on every
   page, including login and admin.
   Hidden in the fullscreen asset viewer, which is edge-to-edge black.
   ------------------------------------------------------------------------- */
body::before {{
  content: "";
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: var(--sunset-stripe-height);
  background: linear-gradient(
    180deg,
    {s0} 0%,
    {s1} 22%,
    {s2} 40%,
    {s3} 55%,
    {s4} 72%,
    {s5} 100%
  );
  pointer-events: none;
  z-index: 200;
}}

body.asset-viewer-open::before {{
  display: none;
}}

/* --- 3. Theme tokens -------------------------------------------------------
   Unlayered variable overrides, mirroring the fork's own gallery-theme.css
   (unlayered beats @immich/ui's @layer base, and the Custom CSS style
   element loads after app.css, so these win on equal specificity).
   The .dark block is the look for dark mode; the light block is a
   complete counterpart in the same family so flipping the mode switch
   never lands on a half-themed page. Dark backgrounds in this pack
   are deep tinted near-blacks — never pure black.
   ------------------------------------------------------------------------- */
:root,
.light {{
  --gallery-chrome: {l_chrome};
  --immich-ui-primary-50: {l50};
  --immich-ui-primary-100: {l100};
  --immich-ui-primary-200: {l200};
  --immich-ui-primary-300: {l300};
  --immich-ui-primary-400: {l400};
  --immich-ui-primary-500: {l500}; /* primary accent — button fill */
  --immich-ui-primary-600: {l600}; /* solid accent: focus, links */
  --immich-ui-primary-700: {l700};
  --immich-ui-primary-800: {l800};
  --immich-ui-primary-900: {l900};
  --immich-ui-primary-950: {l950}; /* on-primary-container */
  --immich-primary: {l500rgb}; /* {l500} — accent (legacy rgb) */
  --immich-dark-primary: {d500rgb}; /* {d500} — accent (dark), mode-agnostic */
  --immich-ui-light: {l_surface}; /* surface/panel — content area */
  --immich-ui-dark: {l_text}; /* fg text */
  --immich-ui-muted: {l_muted}; /* secondary text */
  --immich-ui-gray: {l_gray}; /* subtle surface */
  --immich-ui-default-border: {l_border};
  --immich-bg: {lbgrgb}; /* {l_bg} — page background */
  --immich-fg: {l_textrgb}; /* {l_text} */
  --immich-dark-bg: {dbgrgb}; /* {d_bg} — content/page (dark) */
  --immich-dark-fg: {d_textrgb}; /* {d_text} */
  --immich-dark-gray: {d_grayrgb}; /* {d_gray} */
}}

.dark {{
  /* only --immich-ui-* ramps differ per mode (same split as the fork) */
  --gallery-chrome: {d_chrome}; /* chrome (navbar + sidebar) */
  --immich-ui-primary-50: {d50};
  --immich-ui-primary-100: {d100};
  --immich-ui-primary-200: {d200};
  --immich-ui-primary-300: {d300};
  --immich-ui-primary-400: {d400};
  --immich-ui-primary-500: {d500}; /* accent on dark */
  --immich-ui-primary-600: {d600};
  --immich-ui-primary-700: {d700};
  --immich-ui-primary-800: {d800};
  --immich-ui-primary-900: {d900};
  --immich-ui-primary-950: {d950};
  --immich-ui-light: {d_surface}; /* surface/content (dark) */
  --immich-ui-dark: {d_text}; /* fg text (dark) */
  --immich-ui-muted: {d_muted}; /* secondary text (dark) */
  --immich-ui-gray: {d_gray}; /* subtle surface (dark) — lighter than chrome so hovers show */
  --immich-ui-default-border: {d_border}; /* dark divider */
}}

/* --- 4. Highlights ---------------------------------------------------------
   Text selection in the highlight color from the stripe.
   ------------------------------------------------------------------------- */
::selection {{
  background: var(--sunset-sky);
  color: {sel};
}}

/* --- 5. Build stamp label (patch 013) --------------------------------------
   "PMS Gallery · <build stamp>" printed on the page itself, hanging
   from the signature stripe at the top-right of the window — the
   in-page half of patch 011's branding. (011 stamps the same build
   number into the browser tab title and the PWA manifest; this
   prints it where it can actually be seen.) The label text below
   is a placeholder token on purpose: the patch 001 applier
   substitutes the real stamp — read from /patches/pms-build.txt
   inside the image, which the Dockerfile writes from the same
   PMS_BUILD build-arg patch 011 substitutes into the title —
   before it sets this CSS on the server. One stamp, one source
   (build.sh computes it from .pms-build-state), so the tab title
   and this label can never disagree. If the stamp file is missing
   or malformed the applier fails loudly; the placeholder never
   reaches the page.
   The pill hangs from the stripe's bottom edge (top = stripe
   height) so it never covers the stripe itself; it is
   pointer-transparent like the stripe, shares its z-index, and
   wears the theme's own chrome / border / text tokens, so it
   matches whichever theme and mode is active. Hidden in the
   fullscreen asset viewer, exactly like the stripe.
   ------------------------------------------------------------------------- */
body::after {{
  content: "PMS Gallery · __PMS_BUILD__";
  position: fixed;
  top: var(--sunset-stripe-height);
  right: 12px;
  padding: 2px 10px 4px;
  background: var(--gallery-chrome);
  color: var(--immich-ui-dark);
  border: 1px solid var(--immich-ui-default-border);
  border-top: none;
  border-radius: 0 0 8px 8px;
  font-size: 11px;
  line-height: 1.5;
  letter-spacing: 0.04em;
  white-space: nowrap;
  pointer-events: none;
  z-index: 200;
}}

body.asset-viewer-open::after {{
  display: none;
}}
"""

os.makedirs(OUT, exist_ok=True)
for t in THEMES:
    L, D = t['light'], t['dark']
    vals = dict(
        name=t['name'], desc=t['desc'], slug=t['slug'], sky=t['sky'], sel=t['sel'],
        datauri=DATAURI,
        s0=t['stripe'][0], s1=t['stripe'][1], s2=t['stripe'][2],
        s3=t['stripe'][3], s4=t['stripe'][4], s5=t['stripe'][5],
        l_chrome=L['chrome'], l_surface=L['surface'], l_text=L['text'],
        l_muted=L['muted'], l_gray=L['gray'], l_border=L['border'], l_bg=L['bg'],
        d_chrome=D['chrome'], d_surface=D['surface'], d_text=D['text'],
        d_muted=D['muted'], d_gray=D['gray'], d_border=D['border'], d_bg=D['bg'],
        l500rgb=rgb(L['ramp'][5]), d500rgb=rgb(D['ramp'][5]),
        lbgrgb=rgb(L['bg']), l_textrgb=rgb(L['text']),
        dbgrgb=rgb(D['bg']), d_textrgb=rgb(D['text']), d_grayrgb=rgb(D['gray']),
    )
    for i, h in enumerate(L['ramp']):
        vals[f'l{[50,100,200,300,400,500,600,700,800,900,950][i]}'] = h
    for i, h in enumerate(D['ramp']):
        vals[f'd{[50,100,200,300,400,500,600,700,800,900,950][i]}'] = h
    out = TEMPLATE.format(**vals)
    path = os.path.join(OUT, t['slug'] + '.css')
    open(path, 'w', encoding='utf8', newline='\n').write(out)
    print('wrote', path, len(out.encode()), 'bytes')
print('done:', len(THEMES), 'themes')
