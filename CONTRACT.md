# Build contract v2 (shared by all agents)

Spec: `SPEC.md` (v2, Three.js card tunnel). This file fixes the seams so agents can
work in parallel. **Only edit files you own.** The previous v1 CSS-tunnel build
(js/tunnel.js) has been deleted; js/ui.js, js/main.js, css/style.css, index.html
are v1 leftovers to be REWRITTEN by their owner.

## Ownership

| Files | Owner |
|---|---|
| `data/films.json`, `posters/*`, `scripts/build-noscript.mjs` | data agent |
| `vendor/*`, `fonts/*`, `css/fonts.css`, `package.json`, `README.md` | assets agent |
| `js/scene.js`, `js/flight.js` | 3D agent |
| `index.html`, `css/style.css`, `js/main.js`, `js/pull.js`, `js/ui.js` | UI agent |

## Modules

Import map in index.html:
```json
{ "imports": {
  "three": "./vendor/three/three.module.js",
  "gsap": "./vendor/gsap/index.js",
  "gsap/ScrollTrigger": "./vendor/gsap/ScrollTrigger.js"
} }
```
Code: `import * as THREE from "three"; import gsap from "gsap"; import { ScrollTrigger } from "gsap/ScrollTrigger";`
(flight.js calls `gsap.registerPlugin(ScrollTrigger)`.)

Fonts (css/fonts.css): `"Bodoni Moda"` (display, normal + italic, 400–700), `"Inter"`, `"Space Mono"`.
CSS vars the 3D agent may read for canvas title cards: use the literal family `"Bodoni Moda"` and await `document.fonts.load('700 64px "Bodoni Moda"')` before drawing.

## films.json
Per SPEC §2. Each film has `category` (string). `poster` relative path or null. `url` may be null.

## DOM the UI agent provides (index.html)
- `<div class="stage" id="stage"><canvas id="scene-canvas"></canvas></div>` — fixed full-viewport.
- `<div id="scroll-track" style="height:450vh">` — the scroll length; ScrollTrigger trigger element. Page body scrolls natively.

## js/scene.js (3D agent)
```js
export function createScene({ canvas, films, reducedMotion, isTouch }) -> SceneApi   // throws if WebGL unavailable
```
SceneApi:
- `THREE`-objects: `renderer`, `scene`, `camera`
- `cards`: Array<Card>, one entry per tiled wall slot. `Card = { mesh, film, filmIndex, slot, home: { position: Vector3, quaternion: Quaternion, scale: Vector3 } }`.
   `mesh` is a THREE.Object3D that pull.js may move freely (position/quaternion/scale) — scene.js must NOT overwrite a card's transform per frame.
   v3: the group holds exactly one opaque child, the poster face: a `PlaneGeometry(3.2, 2.0)` (16:10, facing +z) whose
   `MeshBasicMaterial` is shared by every card of the same project (`color` white × dim when the map is loaded, dark placeholder
   before). No dark edge plane any more — the gaps show the void. `home.scale` is uniform (≈0.95–1.06), so a scaled card keeps 16:10.
   The hover overlay (transparent) is attached as a second child only while hovered.
   Projects are assigned to slots deterministically (seeded): no two neighbouring cards (edge or diagonal, across rows and the
   tunnel/bowl seam) share a project, nearby repeats are spread out, and each project is used about equally — so `filmIndex`
   does not follow `slot % films.length`.
- `setProgress(p)` — apply camera path, floor opacity, figure walk, spotlight per SPEC §4–5 for p∈[0,1] (pure function of p + time; called by flight.js).
- `raycastCard(clientX, clientY) -> Card | null`
- `setHovered(card | null)` — overlay brighten (§4.2).
- `setDim(amount, exceptCard)` — amount 0..1 lerps every shared card material from full to 0.35 brightness (linear; ≈0.6 in sRGB), so the whole wall dims uniformly — including the other copies of the pulled card's project. The pulled card stays bright only because pull.js has swapped it onto its own material clone (kept white); `exceptCard` is accepted but ignored. Tween-able (call every frame with gsap onUpdate).
- `figureLookAt(worldVector3 | null)` — head turn (smoothed in scene loop); null = forward.
- `ensureTexture(card)` — force-load its texture now (pull targets).
- `nearestCardForFilm(filmId) -> Card` — copy best visible from the floor resting camera (nearest to camera & in front).
- `highlightedCard() -> Card | null` — card nearest screen centre in front of camera (for Enter).
- `pullTarget() -> { position: Vector3, quaternion: Quaternion }` — world transform 6.5 units in front of the camera, above-left of frame (on <600px: centred, upper half), facing the camera. `quaternion` is exactly the camera's, so a card held there is parallel to the image plane and projects to an axis-aligned rectangle (no tilt). Scale applied by pull.js.
- `cardScreenRect(card, out?) -> { left, top, width, height } | null` — *(v3, for the live iframe)* the card face's current on-screen rectangle in CSS px (viewport coordinates, same space as `getBoundingClientRect`): the bounding box of the face's four projected corners, using the card's live transform and the camera as of now. Returns `null` if any corner is behind the camera. Pass `out` to reuse an object (no allocation per frame). At rest at the pull target the four corners form a clean rectangle, so the box is exact.
- `onFrame(cb)` / `offFrame(cb)` — per-frame hooks (dt). scene.js owns the render loop (`renderer.setAnimationLoop`).
- `setParallaxEnabled(bool)`; `resize()`; `dispose()`.
- `window.__tunnelDebug.fps` (and `.drawCalls`) maintained by scene.js.
- v3 layout (for reference): room = roofless bowl around the y axis (lit floor disc r 11 at y 0, six card rows tilted from 55° back to 34° leaning in);
  tunnel = a curved half-pipe (outer wall + ceiling tiled, floor and inner side open) feeding the bowl from +z. Camera at rest (ch03)
  stands behind the figure's left shoulder facing −z; on portrait viewports a separate path keeps the figure centred.
  ch02 choreography: burst out of the tunnel (p 0.55) → rise and pitch down to an overhead (≈0.62–0.67) that tracks the
  figure walking diagonally from (5, −0.5) to its rest spot (0.5, −5), aimed past it so the rim of cards wraps the top and
  left of frame, with the fov widened (×1.16 landscape, ×1.19 portrait) → swing down behind the figure (≈0.72) → rest (0.75).
  The fov scale is exactly 1 at rest, so `pullTarget()`/`cardScreenRect()` are unaffected in ch03.

## js/flight.js (3D agent)
```js
export function createFlight({ sceneApi, trackEl, reducedMotion, onChapterChange }) -> FlightApi
```
- ScrollTrigger on `trackEl` (pin not needed because stage is position:fixed; scrub: 1). Maps to `sceneApi.setProgress(p)`.
- `onChapterChange(chapter /*1|2|3*/)` fired on change (also initially).
- FlightApi: `getProgress()`, `getChapter()`, `goTo(p, { instant=false })` (sets window scroll so ScrollTrigger lands on p; instant skips scrub smoothing), `nudge(delta)`, `disable()` / `enable()` (while a card is pulled: lock body scroll + stop updates; restore exact scroll on enable), `destroy()`.
- Reduced motion: no flight — progress forced to 1.0 (floor state), scrolling does nothing, chapter 3.
- Updates `window.__tunnelDebug.chapter` / `.progress`.

## js/pull.js (UI agent)
Pull timeline per SPEC §6 using `sceneApi.cards`, `pullTarget()`, `setDim`, `figureLookAt`, `ensureTexture`, and `flight.disable/enable`. Exports `createPull({ sceneApi, flight, films, reducedMotion, onOpen(film), onClose() })` → `{ pull(card), pullFilm(filmId), next(), prev(), close(), isOpen(), currentFilm() }`.

## js/ui.js + main.js (UI agent)
main.js: fetch films.json → try createScene (catch → no-WebGL grid fallback) → createFlight → createPull → initUI. Pointer handling (hover/tap raycasts in chapter 3 only, rAF-throttled) lives in ui.js or pull.js. Sets `window.__tunnelDebug.pulledFilm`.
