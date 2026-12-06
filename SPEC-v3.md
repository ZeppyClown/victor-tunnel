# v3 — Victor Chua portfolio card tunnel (supersedes the "Leon Vasari filmography" framing)

Read SPEC.md (v2) for the base mechanics (three chapters: fly → arrive → pull; DOM chrome; fallbacks; keyboard).
**This file overrides SPEC.md wherever they differ.** The reference is the MotionSites "Card Tunnel" demo
the user recorded; key frames: /tmp/lv-ref/keys.jpg and /tmp/lv-ref/csheet.jpg (look at them).

## What changed
1. **Purpose.** The site is Victor Chua's personal portfolio. Each card is one of his projects
   (7 projects; the "Leon Vasari" bookshelf is just one of them). Data: `data/projects.json`
   (schema below) replaces `data/films.json`. Wordmark: "Victor Chua". `<title>`: "Victor Chua — Selected work".
   Remove all "Leon Vasari"/"Filmography" branding (the bookshelf project's own title may still contain it).
2. **Cards are landscape** website-style thumbnails, **16:10** (images are 1600×1000). Full-bleed, thin dark gaps.
3. **Tunnel shape (from the reference).** Not a straight uniform tube: the walls and ceiling are densely tiled,
   the tube **curves/bends gently** (the vanishing point drifts to one side as you fly), and the floor of the
   tube is open black. The far end **flares out into a round room**: the wall bends outward/upward like the
   inside of a bowl, ringing a large warm spotlit floor disc. Cards near the room tilt to follow the bowl
   curvature (rows lean in over the floor).
4. **Camera choreography (from the reference).**
   - ch01: fly through the curving tunnel (cards streaming past, fog into black).
   - ch02: burst into the room → camera **rises and pitches down to an overhead view** looking straight down
     at the lit floor, with the figure walking across it and the card-lined bowl rim framing the shot;
     then the camera **swings down behind the figure** (over-the-shoulder, third-person) as the figure walks
     toward the wall.
   - ch03: parked behind/beside the figure facing the wall; pull interaction live.
5. **Figure** walks during ch02 (visible stride: legs/arms swing, not only bob) and stands at rest in ch03.
6. **Pulled card = live preview.** The card flies out to float above-left of the figure (landscape, large,
   slightly angled toward camera is fine; must be readable). Once it arrives, if the project has a `live`
   URL, a DOM `<iframe>` (sandbox="allow-scripts allow-same-origin allow-popups", loading="lazy",
   title=project title) is laid exactly over the card's on-screen rectangle and fades in, so the card
   becomes the live, interactive site; the poster stays underneath until the iframe loads. On close, the
   iframe fades out and is removed before the card flies back. Projects without `live` show the poster.
7. **Detail UI** (bottom-right, like the reference): title in large display serif, category small-caps under it,
   one-line blurb in italic serif quote style, then actions "Step inside →" (opens `url` same tab) and
   "Open in a new tab ↗"; plus extra `links` as small underlined text links. url null → "Link coming soon."
   Counter "03 / 07".
8. **Index** (top-right): "Index" toggles a compact list of the 7 project titles directly under it (like the
   reference's top-right list), current project highlighted; click → pull it.
9. **Chapter copy:**
   - 01 / 03 — "Fly through the work." / "Every card is something I built."
   - 02 / 03 — "Each one moves for real." / "Live projects open as live previews, right in the room."
   - 03 / 03 — "Pull one off the wall." / "At the floor, a card lifts out and comes forward to meet you."
10. **Footer/contact:** small bottom-left links: email (mailto), GitHub, LinkedIn, and "Main site ↗"
    (from `contact` + `mainSite`), visible in ch03 and in the index/list view.

## data/projects.json schema
```json
{ "owner": "Victor Chua", "siteName": "Victor Chua — Selected work",
  "contact": { "email": "…", "github": "…", "linkedin": "…" }, "mainSite": "https://zeppyclown.github.io/",
  "projects": [ { "id": "bookshelf", "title": "…", "year": 2026, "category": "…", "blurb": "…",
                  "poster": "posters/bookshelf.webp", "url": "… or null", "live": "… or null",
                  "links": [{ "label": "…", "url": "…" }], "accent": "#d9a441" } ] }
```
`main.js` passes `data.projects` to `createScene({ films: … })` — the scene API keeps the name `films`.
