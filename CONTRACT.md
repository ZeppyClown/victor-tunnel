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
   `mesh` is a THREE.Object3D (group containing face + dark edge) that pull.js may move freely (position/quaternion/scale) — scene.js must NOT overwrite a card's transform per frame.
- `setProgress(p)` — apply camera path, floor opacity, figure walk, spotlight per SPEC §4–5 for p∈[0,1] (pure function of p + time; called by flight.js).
- `raycastCard(clientX, clientY) -> Card | null`
- `setHovered(card | null)` — overlay brighten (§4.2).
- `setDim(amount, exceptCard)` — amount 0..1 lerps all other card materials from full to 0.35 brightness (store/restore). Tween-able (call every frame with gsap onUpdate).
- `figureLookAt(worldVector3 | null)` — head turn (smoothed in scene loop); null = forward.
- `ensureTexture(card)` — force-load its texture now (pull targets).
- `nearestCardForFilm(filmId) -> Card` — copy best visible from the floor resting camera (nearest to camera & in front).
- `highlightedCard() -> Card | null` — card nearest screen centre in front of camera (for Enter).
- `pullTarget() -> { position: Vector3, quaternion: Quaternion }` — world transform 6.5 units in front of the camera, slightly left of frame (on <600px: centred, upper half), facing the camera. Scale (2.4×) applied by pull.js.
- `onFrame(cb)` / `offFrame(cb)` — per-frame hooks (dt). scene.js owns the render loop (`renderer.setAnimationLoop`).
- `setParallaxEnabled(bool)`; `resize()`; `dispose()`.
- `window.__tunnelDebug.fps` maintained by scene.js.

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
