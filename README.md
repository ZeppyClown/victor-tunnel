# Leon Vasari — Card Tunnel Portfolio

A static portfolio site: Leon Vasari's films as cards flying through a 3D tunnel,
driven by wheel, touch-drag or keyboard. Vanilla HTML/CSS/JS with ES modules and
[GSAP](https://gsap.com) (core only). No build step.

## Run locally

```sh
npm install && npm run serve
```

Then open <http://localhost:8080>.

> Opening `index.html` directly (`file://`) will **not** work: the site uses
> `fetch()` for `data/films.json` and ES modules, both blocked on `file://`.
> Any static server works (`python3 -m http.server`, etc.).

`npm install` is only needed for the dev server; `vendor/gsap/` and `fonts/` are
already committed.

## Add a film

1. Add one entry to `data/films.json` (see the schema in `SPEC.md` §2).
2. Put its poster at `posters/<id>.jpg` (portrait, ~4:5), e.g. `posters/film-13.jpg`.
   With no poster (`"poster": null`) a title card is rendered instead.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `↑` / `↓` or `k` / `j` | Fly to previous / next film |
| `Enter` | Open selected film in a new tab |
| `/` | Focus the index filter |
| `L` | Toggle list view |
| `I` | Toggle index panel |
| `0` | Return to tunnel start |
| `Esc` | Close panels and clear selection |

Deep link to a film with `index.html#film-03`.

## Deploy to GitHub Pages

The site is plain static files. Commit everything except `node_modules/`
(`vendor/` and `fonts/` must be committed), then enable Pages for the branch/folder
in the repository settings. No server or build step needed.

## Credits

Fonts: Space Grotesk, Inter, Space Mono (SIL OFL 1.1, see `fonts/LICENSE.txt`).
Animation: GSAP (see `vendor/gsap/LICENSE.txt`).
