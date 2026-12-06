# Leon Vasari — Card Tunnel Portfolio: Adapted Build Prompt

**What this is:** a complete, copy-paste-ready prompt for building Leon Vasari's film portfolio as a scroll-driven 3D card tunnel. Paste the prompt in the code block below into Claude Code, Cursor, Codex, or any capable AI coding tool.

**Source it adapts:** [3D Scroll Tunnel](https://motionprompts.dev/component/3d-scroll-tunnel/) by motionprompts.dev — an infinite 3D image tunnel flown by the mouse wheel (vanilla HTML/CSS/JS + GSAP). The adaptation keeps that prompt's mechanics exactly and turns its image plates into film cards, adds a portfolio HUD, a film index, click-to-open, touch, and responsive behaviour.

**Related:** the full steampunk-town spec is a separate project (`leon-vasari-steampunk-town-spec.md`). This card tunnel is a second, lighter portfolio front door — pick one, or build both and link them.

---

## The prompt (copy everything inside the code block)

```markdown
# Build the Leon Vasari Card Tunnel portfolio

You are working in an AI coding tool. Build a single-page portfolio website
for "Leon Vasari — Filmography" from the specification below. It is a
scroll-driven 3D tunnel of film cards: the visitor flies forward through a
dark tunnel and Leon Vasari's films rush past the camera, one ring at a time.
Clicking a film card at the front of the tunnel opens that film.

## 0. Source material — read first

- **The effect you are reproducing:** motionprompts.dev "3D Scroll Tunnel"
  (https://motionprompts.dev/component/3d-scroll-tunnel/). Reproduce its
  mechanics exactly as specified in sections 4–8 below. Do not redesign the
  tunnel physics, the overlay curve, or the smear. Your job is to adapt its
  image plates into film cards and add the portfolio chrome in section 7.
- **The films:** Leon Vasari's filmography lives at
  https://zeppyclown.github.io/leon-vasari-shelf/ ("Leon Vasari —
  Filmography"). Extract the real film list from that site (it is
  JavaScript-rendered — use the live site, not a text fetch of the title).
  Every film in the tunnel must be a real film from that site, with its real
  title, year, and link. NEVER invent a film title, year, or URL. If a
  film's link or poster cannot be found, use `null` and flag it
  `"todo": "confirm link"` / `"todo": "needs poster"` in the data file —
  never guess.

## 1. What you are building

A single-page website. One full-viewport, pitch-black "spotlight" stage
containing an infinite 3D tunnel of film cards, flown by the mouse wheel
(and by touch-drag on phones). A ring of four film cards sits on an ellipse;
several rings are stacked in depth along the Z axis inside a CSS
`perspective` container. A `gsap.ticker` loop lerps a virtual scroll value
and pushes every ring toward the camera, wrapping depth modulo the tunnel
length so the flight never ends. Each card carries a plum-black overlay
whose opacity is driven by a `--overlay` CSS variable: cards emerge from
black in the far depths, resolve to full clarity at the camera plane, then
darken back to black and vanish as they pass the lens. There is no native
page scroll and no ScrollTrigger — everything is a wheel accumulator plus a
per-frame ticker.

On top of the depth, a speed smear: a second damped read of the velocity
of the lerped scroll stretches every card along the axis it appears to be
flying down and pinches it across, so the cards streak while the tunnel is
moving and settle back to clean rectangles the instant it stops.

Around the tunnel sits fixed portfolio chrome that never animates: the
wordmark "LEON VASARI", a live readout of the film currently at the camera
(a title, a counter like "03 / 12", and a progress bar), a film index panel,
and a footer with a contact link. An intro overlay greets first-time
visitors. A list view shows the same films as a plain grid for keyboard
users, reduced-motion users, and no-JS fallback.

## 2. Films data — `films.json`

All content lives in one data file. Adding a film = one JSON entry. No film
data is hard-coded in JavaScript.

```json
{
  "owner": "Leon Vasari",
  "siteName": "Leon Vasari — Filmography",
  "shelfUrl": "https://zeppyclown.github.io/leon-vasari-shelf/",
  "films": [
    {
      "id": "film-01",
      "title": "Film Title",
      "year": 2025,
      "role": "Director",
      "poster": "posters/film-01.jpg",
      "url": "https://zeppyclown.github.io/leon-vasari-shelf/#film-01",
      "blurb": "One line, max 140 characters.",
      "accent": "#8b5cf6"
    }
  ]
}
```

Rules:
- `id` is stable and unique; it is also the deep-link hash (`index.html#film-01`
  flies to that film and selects it).
- `title`, `year`, `url` come from the shelf site only (see section 0).
  Unknown values are `null` with a `"todo"` flag, never invented.
- `poster` is a local file under `posters/`. If a film has no poster art,
  set `poster: null` and render a title card instead (section 6) — do not
  hotlink a random image and do not invent poster art.
- `accent` is a per-film colour used for the card's title-card gradient and
  the index hover state. Default `#8b5cf6` if unset.
- `blurb` is one line from the shelf site or the owner, max 140 characters.

## 3. Tech

Vanilla HTML/CSS/JS with ES module imports. Use **`gsap` (npm) only** — no
plugins, no Lenis, no ScrollTrigger, no framework, no build step beyond
`npm install gsap` for local dev (the shipped site is static files that run
from any static host, including GitHub Pages). Import as:

```js
import gsap from "gsap";
```

The whole animation runs inside a single `gsap.ticker.add(() => { ... })`
callback. The wheel drives a target value; the ticker lerps a current value
toward it and applies 3D transforms with `gsap.set`.

## 4. Layout / HTML

The static HTML is essentially empty — the tunnel is built entirely in JS:

```html
<body>
  <section class="spotlight"></section>
  <div class="hud"> ... wordmark, current-film readout, progress bar ... </div>
  <aside class="index"> ... film list ... </aside>
  <div class="intro"> ... title, instruction, Enter button ... </div>
  <noscript> ... plain list of films with links ... </noscript>
  <script type="module" src="./main.js"></script>
</body>
```

JS creates and appends:

```
section.spotlight            (the fixed black stage, perspective container)
  div.tunnel                 (centered 3D group, transform-style: preserve-3d)
    div.layer  × N           (one per depth ring; its translateZ is animated)
      div.card × up to 4     (a film card; positioned around an ellipse)
        div.card-poster      (poster img, or title-card fallback)
        div.card-caption     (title + year, bottom-anchored)
        div.card-overlay     (black veil, opacity = var(--overlay))
```

## 5. Styling

Global reset: `* { margin:0; padding:0; box-sizing:border-box; }`.
Images: `img { width:100%; height:100%; object-fit:cover; }`.

- `.spotlight`: `position:fixed; width:100%; height:100svh;
  background-color: var(--bg); perspective:1000px; overflow:hidden;` —
  this **`perspective:1000px` is the camera** and is essential to the 3D
  depth. Over the flat ground it stacks three faint radial gradients
  (violet at 22%/18%, peach at 80%/26%, teal at 62%/84%) so the void has
  weather.
- Palette ("Vasari Nocturne", adapted from the source prompt's P8 Nocturne
  Glass — keep these exact values):

```css
:root {
  --bg: #17141f;      /* plum-black */
  --ink: #f5f3f7;
  --dim: #a7a0b8;
  --accent: #8b5cf6;  /* violet */
  --accent-text: #a78bfa;
  --peach: #f0a884;
  --teal: #5eead4;
  --hairline: rgba(245, 243, 247, 0.14);
  --glass: rgba(255, 255, 255, 0.06);
  --glass-border: rgba(255, 255, 255, 0.15);
  --display: "Space Grotesk", sans-serif;
  --body: "Inter", sans-serif;
  --mono: "Space Mono", monospace;
}
```

  Self-host the fonts as WOFF2 under `fonts/`. No Google Fonts dependency
  at runtime.
- `.tunnel`: `position:absolute; top:50%; left:50%;
  transform:translate(-50%,-50%); transform-style:preserve-3d;` — centered
  in the stage; `preserve-3d` lets children live in real 3D space so their
  `translateZ` reads as depth.
- `.layer`: `position:absolute;` (no width/height — a pure transform group).
  Sits at the tunnel center; JS animates its `z` (translateZ).
- `.card`: `position:absolute; width:180px; height:220px; overflow:hidden;`
  — placed via inline `left`/`top`. Rounded corners (10px), a hairline
  border, and a soft shadow so it reads as a card, not a bare photograph.
  Two more things live here:
  - **The poster keeps its colour.** No greyscale, no duotone, no
    blend-mode repaint. Just
    `.card-poster img { filter: contrast(1.06) saturate(1.06); }` — a
    whisper, so the night stage doesn't flatten the artwork — plus a
    hue-neutral inner vignette that seats the card in the dark.
  - **The speed-smear transform**, driven entirely by CSS variables the
    ticker writes:

```css
.card {
  transform: rotate(var(--tilt, 0deg))
             scale(var(--stretch, 1), var(--squash, 1))
             rotate(calc(-1 * var(--tilt, 0deg)));
  will-change: transform;
}
```

    At rest the variables are `0deg / 1 / 1`, i.e. the identity transform,
    so the neutral pose is declared in CSS and the JS only ever supplies
    magnitude. `--tilt` is static per card (written once at build time);
    `--stretch` / `--squash` are written per frame. The
    rotate–scale–unrotate sandwich is what makes the elongation follow the
    card's own radial axis instead of the screen's X axis.
- `.card-caption`: absolute, bottom-anchored inside the card, a dark
  gradient rising from the bottom edge, film title in `--display` (15px,
  600 weight, one line, ellipsis) and year + role in `--mono` (11px,
  `--dim`). Text is part of the card, so it smears with the card while
  moving and is perfectly legible at rest — that is the correct behaviour,
  do not try to counter-animate the text.
- `.card-overlay`: `position:absolute; inset:0; z-index:2;
  background: var(--bg); opacity:var(--overlay, 1); pointer-events:none;`
  — a plum-black rectangle over each card whose opacity is fed by the
  inherited `--overlay` variable (this is the depth fade).
- **Card at the camera plane:** the card whose layer is nearest `z = 0`
  gets a `.at-plane` class: a 1px `--accent` ring, a slightly lifted shadow,
  and `cursor:pointer`. Cards elsewhere get `cursor:default`. This is the
  affordance that tells the visitor "this one opens".
- **Title card (no poster):** if `poster` is `null`, the card face is a
  vertical gradient in the film's `accent` colour (dark at the edges, accent
  at 35% opacity in the centre) with the film title set large in
  `--display`, centred. It must look intentional, not like a missing image.
- Around the tunnel sits static chrome that never animates: a fixed
  `.vignette` (two linear gradients plus a radial, `pointer-events:none`,
  `z-index:5`) that closes the frame, and a `.hud` layer with the wordmark,
  nav links and the current-film readout set in Space Grotesk / Space Mono.
  Both are `pointer-events:none` except for their actual buttons and links,
  so they never eat the wheel.

## 6. Building the tunnel (JS construction — do this before the ticker)

### Config constants

```js
const CONFIG = {
  scrollSpeed: 2,
  layerGap: 2500,
  lerp: 0.07,
  speedStretch: 0.3,
  cardsPerRing: 4,
  radiusX: 400,
  radiusY: 280,
  cardW: 180,
  cardH: 220,
};
// speed-smear tuning (module constants, not knobs)
const VELOCITY_LERP     = 0.12; // damped read of the velocity
const VELOCITY_REF      = 35;   // px/frame of lerped scroll that counts as "full speed"
const VELOCITY_DEADZONE = 0.4;  // px/frame below which the flight counts as stopped
const SQUASH_RATIO      = 0.45; // perpendicular pinch, as a fraction of the elongation
const MAX_DEFORM        = 0.6;  // hard ceiling on the elongation, whatever the config says
```

### Derived counts (compute exactly like this)

```js
const totalFilms        = films.length;
const contentLayerCount = Math.ceil(totalFilms / CONFIG.cardsPerRing);
const totalLayerCount   = Math.max(contentLayerCount, 6); // 6 rings minimum
const tunnelDepth       = totalLayerCount * CONFIG.layerGap; // e.g. 15000
const visibleDepth      = 3 * CONFIG.layerGap;               // 7500 (fade-in distance)
const exitPoint         = 1500;                              // where a ring "exits" past the lens
const initialScroll     = 750;                               // starting virtual-scroll offset
```

Films repeat in order to fill the rendered layers: ring `i` shows films
`(i * 4) % totalFilms` through `(i * 4 + 3) % totalFilms`. With 12 films
there are 3 unique rings; 6 layers are rendered, so the set repeats and
the tunnel is always populated. The HUD counter counts unique films
(`03 / 12`), never rendered layers.

### Layer + card generation loop

`tunnelEl` is appended to `.spotlight`. Then for `i` from `0` to
`totalLayerCount-1`:

- Create a `.layer` div.
- For `j` from `0` to `3`:
  - `film = films[(i * 4 + j) % totalFilms]`.
  - Place the card around an ellipse:
    `angle = (j/4) * Math.PI*2 - Math.PI/2` (starts at top, goes clockwise:
    top → right → bottom → left).
  - `radiusX = 400`, `radiusY = 280` (desktop; section 11 scales these).
  - `cardX = Math.cos(angle) * radiusX - 90` (the `-90` = half the 180px
    width, so the card is **centered** on the ellipse point).
  - `cardY = Math.sin(angle) * radiusY - 110` (the `-110` = half the 220px
    height).
  - The four resulting positions are: **top** `(-90, -390)`, **right**
    `(310, -110)`, **bottom** `(-90, 170)`, **left** `(-490, -110)`.
  - Build `.card` with inline `left:${cardX}px; top:${cardY}px;`, containing
    the poster (or title card), the caption (title + year), and a
    `.card-overlay` div. Store `cardEl.dataset.filmId = film.id`.
  - Also write the **static** smear axis on the card, once, right here:

```js
cardEl.style.setProperty("--tilt", `${(angle * 180) / Math.PI}deg`);
```

    `angle` is the same value that placed the card on the ellipse, and
    because CSS rotations are clockwise-positive in a Y-down coordinate
    system — exactly the convention `Math.sin(angle) → top` already uses —
    it converts straight to degrees with no sign flip. The four cards
    therefore get `-90deg / 0deg / 90deg / 180deg`: the top and bottom
    cards stretch vertically, the left and right cards horizontally, which
    is the direction each one really travels as the ring blows past the lens.
- Append layer → tunnel. Push `{ el: layerEl, baseZ: -i * CONFIG.layerGap,
  filmIds: [...] }` into a `layerData` array. Ring 0 sits at z=0, ring 1 at
  −2500, … ring 5 at −12500 (marching away from the camera).

## 7. Portfolio chrome (DOM, never canvas)

- **Intro overlay:** town name "LEON VASARI", subtitle "Filmography",
  one line — "Scroll to fly through the films. Click a card at the front to
  open it." — and an "Enter the tunnel" button. Dismisses on click;
  remembered in `sessionStorage` so it shows once per session. Focus moves
  to the button on open and returns to the stage on close.
- **HUD (fixed, top):** left — wordmark "LEON VASARI"; centre — the
  current film readout: title + year, counter "03 / 12", and a thin progress
  bar showing tunnel position (`(currentScroll mod tunnelDepth) /
  tunnelDepth`). The readout updates only when the nearest film changes
  (compare ids, don't write the DOM every frame). Right — buttons: "Index",
  "List view", "Sound: off" is NOT included (no audio in v1).
- **Film index (slide-in panel):** every film, in `films.json` order, each
  row showing title, year, role. Clicking a row flies the tunnel to that
  film (section 9) and closes the panel. A text filter at the top narrows
  the list. Keyboard: `/` focuses the filter, `Esc` closes the panel.
- **List view (toggle):** a plain responsive grid of the same film cards
  (poster, title, year, link). This is the accessible equivalent of the
  tunnel: every film reachable by keyboard, every card a real link. Toggle
  with the HUD button or the `L` key. With JavaScript disabled, the
  `<noscript>` list in `index.html` shows the same films and links.
- **Footer chrome (fixed, bottom):** "View the shelf ↗" linking to the
  shelf site, and a "Contact" link (mailto or the owner's contact URL from
  the shelf site — `null` means the link is omitted, never invented).

## 8. GSAP effect (the important part — be exhaustive)

### 1. Virtual scroll accumulator (wheel-driven)

```js
let targetScroll  = initialScroll; // 750
let currentScroll = initialScroll; // 750

window.addEventListener("wheel", (e) => {
  targetScroll += e.deltaY * CONFIG.scrollSpeed; // scrollSpeed = 2
}, { passive: true });
```

The page itself never scrolls (the stage is `position:fixed`, full
viewport). Wheel deltas simply accumulate into `targetScroll`. Scrolling
down (positive `deltaY`) increases the value and flies **forward** through
the tunnel; scrolling up flies backward. There is no clamping — the value
can grow unbounded, and the modulo wrap keeps depth in range.

### 2. Depth-driven overlay function

```js
function calculateOverlay(z) {
  if (z > exitPoint)     return 1;                 // z > 1500: past the lens → fully black
  if (z > 0)             return z / exitPoint;      // 0 < z < 1500: darkening as it exits (0 → 1)
  if (z > -visibleDepth) {                          // -7500 < z < 0: fading IN from the depths
    const progress = Math.abs(z) / visibleDepth;    // 1 (far) → 0 (at camera plane)
    return progress * progress;                     // QUADRATIC ease-in of the black veil
  }
  return 1;                                          // z <= -7500: too far → fully black
}
```

Interpretation of the veil opacity across depth:
- **Far field** (`z ≤ −7500`): overlay = 1, card is solid black.
- **Approach** (`−7500 → 0`): overlay eases from 1 down to 0 following
  `(|z|/7500)²`, so the card swells out of darkness and only becomes fully
  clear right at the camera plane (`z = 0`).
- **Fly-through** (`0 → 1500`): overlay ramps linearly 0 → 1, so the card
  darkens again as it blows past the lens.
- **Behind camera** (`z > 1500`): overlay = 1, black.

The visible "clear" band is therefore a thin slice around `z = 0`; only a
couple of rings are legible at once, everything else fades to black — this
is what sells the tunnel depth.

### 3. Velocity, not position — the speed smear

Read the deformation off **how fast the tunnel is moving**, never off where
it is. This is the whole decision, and it is easy to get wrong in a way
that looks fine on a still and terrible in motion:

- **Position-driven** (deform by `z`, or by `currentScroll`) makes each card
  deform *because it arrived somewhere*. Stop scrolling mid-tunnel and the
  cards stay bent, frozen in a smear with nothing moving to justify it.
  Worse, on a modulo-wrapped tunnel the deformation would jump at the wrap
  point.
- **Velocity-driven** ties the smear to the only thing a smear can mean:
  motion. It builds while you scroll, saturates, and drains to nothing on
  its own the moment the flight settles — no cleanup tween, no state to
  reset.

```js
const stretchBudget = prefersReducedMotion
  ? 0
  : Math.max(0, Math.min(MAX_DEFORM, CONFIG.speedStretch));

let smoothedVelocity = 0;

// inside the ticker, before the layer loop:
const previousScroll = currentScroll;
currentScroll += (targetScroll - currentScroll) * CONFIG.lerp;
smoothedVelocity += (currentScroll - previousScroll - smoothedVelocity) * VELOCITY_LERP;

if (Math.abs(smoothedVelocity) < VELOCITY_DEADZONE) smoothedVelocity = 0;

const speed = Math.min(1, Math.abs(smoothedVelocity) / VELOCITY_REF);
```

Three details that are not optional:

1. **Take the velocity of the already-lerped value, then damp it again.**
   `currentScroll - previousScroll` is the true on-screen speed (the raw
   wheel deltas are not — the lerp swallows most of a notch). But a wheel
   arrives in spikes, so a second lerp at `0.12` is what turns a staircase
   of notches into a lean. One lerp is not enough; that is the difference
   between cards that *twitch* and cards that *stretch*.
2. **`Math.abs`.** Flying backwards smears exactly as much as flying
   forwards; the axis is the same, only the direction of travel flips, and
   a signed value would un-deform the cards halfway through a reversal.
3. **The deadzone.** Both lerps decay asymptotically and never actually
   reach zero, so without `VELOCITY_DEADZONE` the cards would sit forever a
   fraction of a percent off square and the browser would keep
   re-rasterising them. Snap the velocity to `0` and the neutral pose is
   genuinely neutral.

With `VELOCITY_REF = 35`, a slow drift lands around 7% elongation, an
ordinary wheel scroll around 19%, and anything faster saturates at the
ceiling — the curve tops out instead of running away on a trackpad fling.

### 4. The ticker loop (runs every frame)

```js
gsap.ticker.add(() => {
  // (a) lerp the virtual scroll toward the wheel target, then read its velocity (§3)
  const previousScroll = currentScroll;
  currentScroll += (targetScroll - currentScroll) * CONFIG.lerp; // lerp = 0.07 → heavy inertia/glide
  smoothedVelocity += (currentScroll - previousScroll - smoothedVelocity) * VELOCITY_LERP;

  if (Math.abs(smoothedVelocity) < VELOCITY_DEADZONE) smoothedVelocity = 0;

  const speed = Math.min(1, Math.abs(smoothedVelocity) / VELOCITY_REF);

  // (b) reposition every ring in depth and hand it its share of the smear
  layerData.forEach((layer) => {
    let z = layer.baseZ + currentScroll;                  // ring's raw depth
    z = ((z % tunnelDepth) + tunnelDepth) % tunnelDepth;  // wrap into [0, 15000) (handles negatives)
    z = z - tunnelDepth + exitPoint;                      // remap to [-13500, 1500): far behind → just past lens

    const overlay = calculateOverlay(z);

    // cards near the lens sweep across more screen per frame than cards still
    // in the fog, so they earn more of the smear (0 at the far plane → 1 at exit)
    const proximity = Math.min(1, Math.max(0, (z + visibleDepth) / (visibleDepth + exitPoint)));

    const deform = speed * stretchBudget * proximity;

    gsap.set(layer.el, {
      z: z,                                               // translateZ in px (the 3D depth)
      "--overlay": Math.min(1, Math.max(0, overlay)),     // clamp 0..1, fed to .card-overlay
      "--stretch": 1 + deform,                            // along the card's --tilt axis
      "--squash": 1 - deform * SQUASH_RATIO,              // across it
      visibility: overlay >= 1 ? "hidden" : "visible",    // fully-black rings are hidden (perf + no z-fighting)
    });
  });

  // (c) HUD: find the layer nearest z = 0; if its first film differs from
  // the currently shown film, update the title, counter and progress bar.
  // (d) .at-plane class: the nearest layer's cards get it; all others lose it.
});
```

**Write `--stretch` / `--squash` on the LAYER, not on each card.** The four
cards of a ring share a depth, so they share a magnitude; only their static
`--tilt` differs. Custom properties inherit, so one write per ring reaches
four cards — six style writes a frame instead of twenty-four, and the
per-card axis still comes out right.

Key mechanics to reproduce exactly:
- **Lerp factor `0.07`** gives a long, floaty glide: after you stop
  scrolling, the tunnel keeps drifting and eases to rest. Do not replace
  with a direct assignment.
- **The three-step z math is the heart of the infinite loop.**
  `((z % tunnelDepth) + tunnelDepth) % tunnelDepth` is a positive modulo
  (JS `%` can go negative), wrapping any depth into `[0, 15000)`.
  Subtracting `tunnelDepth` and adding `exitPoint` re-centers that range to
  `[−13500, 1500)`, so as a ring's `z` crosses `1500` it seamlessly
  re-enters at `−13500` (deep in the fog) — a perfectly recycled, endless
  tunnel with no visible seam because those wrap points are always at
  overlay = 1 (black).
- `gsap.set` (not `.to`) — the tween is the ticker itself; each frame writes
  an absolute state. `z` maps to `translateZ`. The `--overlay` custom
  property is set on the `.layer`, and each child `.card-overlay` inherits
  it via `opacity:var(--overlay)`.
- `visibility:hidden` when overlay ≥ 1 removes fully-black rings from paint.
- **`proximity` is the one place position is allowed in.** It does not
  decide *whether* to smear (velocity does that); it only decides how the
  one global smear is distributed across depth, so a card still in the fog
  does not streak as hard as one about to hit the lens. Multiply it in,
  never substitute it for the velocity.
- No SplitText, no CustomEase, no ScrollTrigger, no timeline — the only
  easing is the manual `lerp = 0.07` interpolation of `currentScroll`, the
  `0.12` velocity lerp, and the quadratic overlay curve.

## 9. Interaction — clicking, flying, keyboard, touch

- **Click a card at the camera plane** (its layer's `z` within `[-400, 400]`
  and overlay `< 0.3`, i.e. it carries `.at-plane`): open that film's `url`
  in a **new tab**. A new tab never strands the visitor away from the
  tunnel.
- **Click any other card:** fly the tunnel to it. Compute the `targetScroll`
  that brings that card's layer to `z = 0` (solve from the layer's `baseZ`
  and the current wrap offset — do not teleport; let the existing lerp
  glide it there), and select it when it arrives. A second click once it is
  at the plane opens the film.
- **Film index row click:** same fly-to behaviour as above, then close the
  panel.
- **Deep link:** opening `index.html#film-03` flies to that film on load
  and selects it; selecting a film updates the hash without adding a history
  entry on every hover.
- **Keyboard:** `ArrowUp`/`ArrowDown` (or `j`/`k`) fly to the previous/next
  film; `Enter` opens the selected film in a new tab; `/` focuses the index
  filter; `L` toggles list view; `I` toggles the index panel; `0` returns
  to the tunnel start (`initialScroll`); `Esc` closes panels and clears
  selection. Every film is reachable by keyboard through the index and the
  list view — the tunnel itself is pointer-driven, the index is the keyboard
  path.
- **Touch:** vertical drag on the stage drives `targetScroll` (same
  accumulator as the wheel: `targetScroll += -deltaY * scrollSpeed` for a
  drag, so dragging down flies forward). A tap (under 8px movement, under
  300ms) is a click, not a drag — use the same at-plane rule as the mouse.
  Pinch is not required in v1.
- **Hover (desktop):** hovering a card at the plane shows a tooltip with
  the film's blurb (one line); hovering any other card shows its title.
  The tooltip is a DOM element, never drawn on canvas.

## 10. Assets / posters

- Posters are local files under `posters/`, named after the film id
  (`film-01.jpg`). Portrait 4:5-ish, centre-cropped to fill the 180×220
  frame with `object-fit:cover`.
- **Their colour is the point — pick it deliberately.** Nothing in the CSS
  repaints them, so the cards are what the viewer actually sees, and the set
  has to hang together on its own. Prefer artwork that is already lit the
  way the stage is: saturated colour out of deep shadow, a clear subject, a
  light source inside the frame, black or near-black surroundings. Two
  failure modes to avoid: **bright frames on white seamless** punch a hole
  in a dark tunnel, and **greyscale or a duotone across the whole set**
  makes the films interchangeable — the tunnel stops being an archive and
  starts being a filter. Beyond palette, the tonal rules still hold: single
  clear subjects, real separation between light and dark, nothing so busy
  that it turns to noise at speed — and remember the cards are elongated up
  to ~25% at speed, so artwork that depends on precise geometry will
  visibly bend.
- If a film has no poster, render the title card (section 5). Never
  hotlink a random image, never generate a fake poster, never use a
  placeholder photo service in the shipped site.
- **Prototyping only:** the source prompt's 12 demo images
  (https://motionprompts.dev/c/3d-scroll-tunnel/img1.jpg … img12.jpg) are
  hotlinkable for verifying the build, and are licensed for demonstration
  of that component, not for redistribution. Use them to test the tunnel,
  then replace every one with a real film poster before shipping.

## 11. Behaviour notes

- **Wheel / trackpad + touch-drag** — no ScrollTrigger, no native page
  scroll. On a device with neither, the tunnel sits at the
  `initialScroll = 750` resting pose (still 3D, just static) and the index
  and list view carry navigation.
- **Infinite in both directions**: the modulo wrap means you can fly
  forward or backward forever.
- **Responsive:** the source prompt is desktop-oriented with fixed px.
  This adaptation adds breakpoints — do not ship desktop-only:
  - `≥1024px`: radii 400/280, cards 180×220 (as specified above).
  - `600–1023px`: radii 320/230, cards 150×185; HUD condenses (wordmark +
    counter only); index becomes an overlay panel.
  - `<600px`: radii 240/180, cards 132×165; HUD minimal (counter +
    index button); index and list view become bottom sheets; touch-drag is
    the primary input. Recompute radii and card size on resize (debounced
    150ms) and rebuild the layer positions from the same generation loop.
- Stage height uses `100svh` so mobile browser chrome doesn't clip it.
- Motion is entirely user-driven (nothing autoplays), though the lerp glide
  continues briefly after input stops.
- **`prefers-reduced-motion: reduce` kills the smear, not the tunnel.** The
  flight itself is a direct response to the user's own wheel, so it stays;
  the deformation is the part that is decoration, and it is the part that
  goes. Read the query once at module scope and fold it into the budget
  (`stretchBudget = 0`), so the ticker simply never writes anything but the
  neutral `1 / 1`. Back it up in CSS with
  `@media (prefers-reduced-motion: reduce) { .card { transform: none;
  will-change: auto; } }` — belt and braces, and it also covers the case
  where the media query flips after mount. Fly-to animations become
  instant jumps under reduced motion. The list view is always one keypress
  away.
- **No-JS:** `index.html` contains a complete static `<ul>` of films with
  links, visible when scripts are off. The stage is hidden in that case.
- **Performance budget:** ≤ 6 style writes per frame (one `gsap.set` per
  layer); fully-black rings `visibility:hidden`; no per-frame DOM writes
  except the HUD when the nearest film changes; initial download ≤ 2 MB
  excluding posters; 60 fps while scrolling on a mid-range phone. If the
  frame rate drops, cut the smear first, then the vignette gradients —
  never add a library.

## 12. Deliverable and file layout

```
leon-vasari-tunnel/
  index.html          # stage + HUD + index + intro + <noscript> list
  css/style.css       # all styling, palette as custom properties
  js/main.js          # bootstrap: load films.json, build tunnel, start ticker
  js/tunnel.js        # construction loop + ticker + overlay/smear math
  js/ui.js            # HUD, index panel, list view, intro, tooltips, deep links
  data/films.json     # the content file (section 2)
  posters/            # one file per film, named <film-id>.jpg
  fonts/              # self-hosted WOFF2 display + body + mono
  README.md           # how to run (open index.html), how to add a film
```

- Static files only. Deploy to GitHub Pages, next to the existing shelf
  site. No backend, no analytics, no cookies, no network request other
  than the site's own files.
- Expose `window.__tunnelDebug = { fps, currentFilm, currentScroll }` for QA.

## 13. Acceptance criteria (all must pass before calling it done)

- [ ] Every film in `films.json` appears in the tunnel, and every tunnel
      card opens the correct film URL in a new tab when clicked at the plane.
- [ ] Clicking a far card flies it to the plane; a second click opens it.
- [ ] The tunnel is infinite in both directions with no visible seam at the
      wrap point.
- [ ] At rest, cards are perfectly rectangular (smear fully drained to 0).
- [ ] HUD title, counter and progress bar track the film nearest the camera.
- [ ] Index search, list view, deep links (`#film-03`), and keyboard
      navigation all work.
- [ ] Touch-drag flies the tunnel; tap selects/opens per the at-plane rule.
- [ ] With `prefers-reduced-motion`, the smear is gone and fly-to is instant.
- [ ] With JavaScript disabled, the plain film list is visible and every
      link works.
- [ ] No invented film titles, years, or URLs (spot-check every film against
      the shelf site).
- [ ] 60 fps while scrolling on a mid-range phone; no console errors on load,
      scroll, click, resize, or orientation change.
```

---

## What changed vs the original motionprompts.dev prompt

| Area | Original | This adaptation |
|---|---|---|
| Plates | 12 bare images (`img1…img12`) | Film cards: poster + title + year caption; title-card fallback when a film has no poster |
| Content | Fixed 12 images | Data-driven from `data/films.json` (any count; rings repeat to fill 6 layers minimum) |
| Click | No click behaviour | Click at the plane opens the film in a new tab; click elsewhere flies it to the plane first |
| Chrome | Wordmark/nav only | HUD with live film title, counter, progress bar; film index panel with filter; intro overlay; list view |
| Input | Wheel only | Wheel + touch-drag + full keyboard (arrows, Enter, `/`, `L`, `I`, `0`, `Esc`) |
| Responsive | Desktop-only, fixed px | Three breakpoints with scaled radii and card sizes; bottom-sheet index on phones |
| Accessibility | Reduced-motion kills smear only | Plus list view, `<noscript>` film list, keyboard path via index, instant fly-to under reduced motion |
| Deep links | None | `#film-03` flies to and selects that film |
| Posters | Demo images, hotlinkable for prototyping | Demo images for testing only; ship with real posters from the shelf site or owner-supplied art |
| Deliverable | Component demo page | Standalone single-page portfolio site, static files, GitHub Pages |

## What stayed exactly the same

The tunnel physics: `perspective:1000px`, ellipse radii, `layerGap: 2500`, `lerp: 0.07`, the three-step modulo wrap, the quadratic overlay curve (`exitPoint: 1500`, `visibleDepth: 7500`), velocity-driven smear (`VELOCITY_LERP: 0.12`, `VELOCITY_REF: 35`, `DEADZONE: 0.4`, `SQUASH_RATIO: 0.45`, `MAX_DEFORM: 0.6`), writing `--stretch`/`--squash` on the layer, `visibility:hidden` at overlay ≥ 1, `gsap.set` (not `.to`), and the Nocturne Glass palette values (renamed "Vasari Nocturne").

## Open inputs (needed before an agent runs it)

1. **The film list** — the agent extracts it from the shelf site, but confirm the final list with the owner first if any film should be left out.
2. **Posters** — one portrait image per film, or the agent renders title cards for the ones without art.
3. **Contact link** — the footer contact URL; omit it if there is none.
