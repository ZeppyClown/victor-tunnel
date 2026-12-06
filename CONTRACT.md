# Build contract (shared by all agents)

Full spec: `SPEC.md` (sections referenced as §N). This file fixes the seams between
files so agents can work in parallel. **Only edit the files you own.**

## File ownership

| File(s) | Owner |
|---|---|
| `data/films.json`, `posters/*` | data agent |
| `fonts/*`, `css/fonts.css`, `vendor/gsap/*`, `package.json`, `README.md` | assets agent |
| `js/tunnel.js` | tunnel agent |
| `index.html`, `css/style.css`, `js/ui.js`, `js/main.js` | UI agent |

## Module loading

- `index.html` declares an import map: `{"imports": {"gsap": "./vendor/gsap/index.js"}}`
  (vendor/gsap = a copy of the ESM files from `node_modules/gsap/`). Code imports
  `import gsap from "gsap";`.
- `index.html` links `css/fonts.css` (the @font-face rules, families exactly
  `"Space Grotesk"`, `"Inter"`, `"Space Mono"`) then `css/style.css`.
- Entry is `<script type="module" src="./js/main.js">`.

## films.json

Exactly the schema in §2. Top level also may contain `"contact": "<url or mailto>" | null`.
`poster` paths are relative to site root (`posters/film-01.jpg`) or `null`.
Fields may be `null` with a sibling `"todo"` string.

## js/tunnel.js API

```js
export function createTunnel(options) -> TunnelApi
```

options:
- `stage`: the `section.spotlight` element (tunnel appends `div.tunnel` into it)
- `films`: array from films.json
- `prefersReducedMotion`: boolean
- `onNearestChange(film, index, total)`: called only when the film at the plane changes
   (index is 0-based into `films`)
- `onProgress(fraction)`: called every frame ONLY if fraction changed by >0.001 (UI writes the progress bar `transform: scaleX()`)
- `onSelect(film | null)`: selection changed (UI updates hash with `history.replaceState`)
- `onHover(film | null, { atPlane, clientX, clientY })`: pointer hover over a card (UI renders tooltip). `null` on leave.

TunnelApi:
- `flyToFilm(id, { instant = prefersReducedMotion } = {})` — glide so the ring containing that film reaches z=0 via nearest direction, then select it.
- `step(dir)` — dir = +1 / -1: fly to next / previous film (in films order) and select it.
- `openSelected()` — open selected film url in new tab (`window.open(url, "_blank", "noopener")`), no-op if url null.
- `reset()` — return to `initialScroll` (750).
- `clearSelection()`
- `getSelectedId()`, `getNearestFilm()`
- `setPaused(bool)` — when true, ignore wheel/touch input (used while intro/index/list overlays are open). Ticker keeps running.
- `destroy()`

tunnel.js owns: DOM construction (§4/§6), ticker (§8), wheel + touch input on window/stage
(§9 touch, tap = click), card click rules (§9: at-plane opens, else fly-to), `.at-plane`
class, responsive radii/card sizes with debounced rebuild (§11), `window.__tunnelDebug`.
It sets `--card-w`/`--card-h` CSS vars on `.tunnel` so CSS sizes cards.

Card DOM produced by tunnel.js (CSS in style.css targets exactly these):
```html
<div class="card [at-plane] [is-selected]" data-film-id="film-01" style="left;top;--tilt;--accent">
  <div class="card-poster"><img src alt loading="lazy" decoding="async"></div>
  <!-- or, when poster null: -->
  <div class="card-poster card-poster--title"><span class="card-title-art">Title</span></div>
  <div class="card-caption"><span class="card-caption-title">Title</span><span class="card-caption-meta">2025 · Director</span></div>
  <div class="card-overlay"></div>
</div>
```
Card size via `width: var(--card-w, 180px); height: var(--card-h, 220px)`.

## ui.js / main.js

main.js: fetch `data/films.json`, read reduced-motion, call `createTunnel`, call `initUI({ films, data, tunnel })`
from ui.js. ui.js owns: intro (sessionStorage key `lv-intro-seen`), HUD readout, index panel + filter,
list view, footer, tooltip element, keyboard shortcuts (§9 — calls tunnel API), deep link on load
(`location.hash` → `tunnel.flyToFilm`), and calls `tunnel.setPaused` while overlays are open.
If fetch fails (e.g. opened via file://), show a visible message telling the user to run a static server.
