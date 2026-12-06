# Victor Chua — card tunnel portfolio

A static portfolio site: a 3D tunnel of project cards (Three.js + GSAP ScrollTrigger).
Scroll to **fly** down the card-lined cylinder, **arrive** on a lit floor, then **pull** a card
out of the wall to see the project (live sites open as live previews). No bundler — plain ES modules with an import map.

## Run locally

```sh
npm install && npm run serve
```

Open http://localhost:8080. The site must be served over HTTP; opening `index.html`
via `file://` will not work (ES modules and the import map are blocked).

## Add a project

1. Add an entry to `data/projects.json` (`live` = a URL that can be shown in an iframe, or `null`).
2. Add its card image as `posters/<id>.webp`, landscape 16:10 (1120×700), `<id>` matching the entry's `id`.
3. Regenerate the no-JS fallback: `node scripts/build-noscript.mjs`

## Keyboard

| Key | Action |
| --- | --- |
| ArrowUp / ArrowDown | Fly forward / back |
| ArrowLeft / ArrowRight | Browse previous / next project |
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
https://zeppyclown.github.io/victor-tunnel/
