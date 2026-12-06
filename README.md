# Leon Vasari — card tunnel

A static portfolio site: a 3D tunnel of film-poster cards (Three.js + GSAP ScrollTrigger).
Scroll to **fly** down the card-lined cylinder, **arrive** on a lit floor, then **pull** a card
out of the wall to see the film's details. No bundler — plain ES modules with an import map.

## Run locally

```sh
npm install && npm run serve
```

Open http://localhost:8080. The site must be served over HTTP; opening `index.html`
via `file://` will not work (ES modules and the import map are blocked).

## Add a film

1. Add an entry to `data/films.json`.
2. Add its poster as `posters/<id>.jpg` (`<id>` matches the entry's `id`).
3. Regenerate the no-JS fallback: `node scripts/build-noscript.mjs`

## Keyboard

| Key | Action |
| --- | --- |
| ArrowUp / ArrowDown | Fly forward / back |
| ArrowLeft / ArrowRight | Browse previous / next film |
| Enter | Pull the card |
| I | Open the index |
| L | Open the list |
| Esc | Close the open panel / release the card |
| 0 | Back to start |

## Vendored libraries

- `vendor/three/` — three.js ESM build (`three.module.js` + `three.core.js`), MIT.
- `vendor/gsap/` — GSAP core, CSSPlugin and ScrollTrigger (+ Observer).
- `fonts/` — Bodoni Moda, Inter, Space Mono (WOFF2, OFL; see `fonts/LICENSE.txt`).

To refresh after `npm update`, re-copy the files from `node_modules/three/build/` and `node_modules/gsap/`.

## Deploy

Push to `main`; GitHub Pages serves the repo root at
https://zeppyclown.github.io/leon-vasari-tunnel/
