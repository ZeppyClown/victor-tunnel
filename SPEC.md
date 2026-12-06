# Leon Vasari — Card Tunnel Portfolio: Build Spec (v2)

v2 supersedes v1 entirely (v1 was a CSS ring tunnel — do not reuse its approach).
Reference: MotionSites "Card Tunnel" (https://motionsites.ai/?prompt=card-tunnel), reconstructed from its demo video.

# Build the Leon Vasari Card Tunnel portfolio

Build a single-page portfolio website for "Leon Vasari — Filmography". It is a 3D
cylindrical gallery: the visitor flies through a dark tunnel whose walls are
tiled with film cards, arrives at a warm spotlight-lit circular floor, and
pulls a card off the wall — it lifts out, comes forward, and opens as a
large preview with the film's title, counter, and actions.

## 0. Source material — what you are reproducing

Reproduce the experience described in section 1 exactly. Do not substitute a different tunnel effect (no rings flying at the camera, no
infinite void tunnel, no horizontal card carousel) — the defining features
are the cylindrical card wall, the floor at the end, and the pull-a-card
interaction.

The films come from https://zeppyclown.github.io/leon-vasari-shelf/. Every film must be real, with its real
title, year, and link. NEVER invent a film title, year, or URL. Unknown → `null` with
`"todo"` flag — never guess.

## 1. What you are building — the experience, in three chapters

The page is one pinned, scroll-driven 3D scene (Three.js) with a fixed DOM
chrome. The visitor's scroll is a camera flight. Three chapters, shown in a chapter caption at bottom-right ("01 / 03", "02 / 03",
"03 / 03" with a serif headline and one-line caption each):

**Chapter 01 — Fly through the tunnel.** The camera starts inside a long
cylindrical tunnel in a black void. The inside of the cylinder is tiled with
film cards in a tight grid — dozens of them, wrapping all the way around,
receding to a vanishing point down the axis. The cards are colourful
full-bleed thumbnails separated by thin black
gaps. As the visitor scrolls, the camera flies forward down the axis and
the cards stream past on all sides. Distant cards dissolve into black fog;
near cards are sharp and legible. Nothing else is visible — no floor, no
sky, just the card wall and black.

**Chapter 02 — Arrive at the floor.** The tunnel opens into a large circular
room. The camera eases down and settles. The room has one floor: a wide disc
lit by a single warm spotlight from above, a radial beige gradient that
falls off to black at its edge. Standing on the floor is a small human
figure — a person in a dark coat, seen from behind, about 1.8 units tall —
there purely for scale. The card wall continues around the room behind and above. The camera comes to rest facing
the wall with the figure in the middle distance. The mood changes here:
from black void to warm, quiet, gallery-like.

**Chapter 03 — Pull one off the wall.** At the floor, the visitor clicks a
card. It lifts off the wall, floats forward toward the camera, and grows
into a large preview on the left of the screen while the rest of the wall
dims. The detail UI fades in on the right: the film's title in large serif
type, its category, a one-line blurb, a counter ("02 / 09"), and two
actions — "Step inside →" and "Open in a new tab ↗". Closing the detail returns the card to the wall
and the visitor is back on the floor, free to pull another.

That is the whole product: fly, arrive, pull.

## 2. Films data — `data/films.json`

```json
{
  "owner": "Leon Vasari",
  "siteName": "Leon Vasari — Filmography",
  "shelfUrl": "https://zeppyclown.github.io/leon-vasari-shelf/",
  "films": [
    {
      "id": "film-01", "title": "Film Title", "year": 2025, "category": "Short Film",
      "poster": "posters/film-01.jpg",
      "url": "https://zeppyclown.github.io/leon-vasari-shelf/#film-01",
      "blurb": "One line, max 140 characters.", "accent": "#d9a441"
    }
  ]
}
```
Rules: `id` stable/unique, also the deep-link hash (`#film-01` flies to the floor and pulls it). `title`,`year`,`url` from shelf only; unknown → null + todo. `poster` local under `posters/` or null → title card. `category` short label; unknown → "Film". `blurb` ≤140 chars. `accent` default `#d9a441`.

## 3. Tech

**Three.js + GSAP (with ScrollTrigger).** Vanilla JS, no framework, static files on GitHub Pages.
Do not attempt a CSS `perspective` ring tunnel.
- Three.js renders: cylinder wall, card planes, floor disc, figure, lights, fog.
- GSAP + ScrollTrigger drives the camera flight: one pinned section, scroll scrubbed to camera-path progress 0→1. DOM chrome toggled by chapter callbacks only.
- All UI chrome is DOM, never WebGL text.

## 4. Scene construction

Units are metres-ish. Camera FOV 55, near 0.1, far 120.

### 4.1 The cylinder wall
- Open-ended cylinder, radius **14**, length **60**, axis along Z, rendered inside-out (`THREE.BackSide`). Invisible black — only carries the cards. `scene.background = #050505`.
- **Fog:** `THREE.FogExp2`, `#050505`, density `0.028`. Tune so a card is fully black by ~45 units and fully clear by ~8 units.

### 4.2 The card grid
- Flat planes **2.2 × 2.8**, tangent to the cylinder interior, facing the axis.
- **10 columns** (36° apart) × **8 rows** along the length, 6.5 apart in Z, starting 4 units from the entrance. 80 slots. `films[i % films.length]`.
- `MeshBasicMaterial` (unlit) with poster texture. Thin black gap; a slightly larger black plane 0.01 behind each card as a dark edge.
- Textures: `TextureLoader`, `SRGBColorSpace`, anisotropy 4. Lazy-load: only rings within 30 units of the camera get textures; others show a dark placeholder until approached.
- **Title-card fallback:** canvas texture, vertical gradient in `accent` (dark edges, accent 35% centre), title large in the display serif, centred.
- Raycast for hover/click. Hover in chapter 03: brighten slightly (white overlay plane fading in) + tooltip with film title. No hover mid-flight.

### 4.3 The floor
- Circle radius **17** at the far end (z = +30), horizontal, facing up. Canvas radial gradient `#d9c39a` centre → `#8a7a5c` at 60% → transparent black edge, on black. `MeshStandardMaterial` roughness 1 metalness 0.
- Invisible until chapter 02 (opacity 0→1).
- `SpotLight` above floor centre (y = 18), `#e8d9b0`, intensity ~900, angle 0.55, penumbra 1, soft shadow. `AmbientLight` 0.22 `#1a1a22`. Cool `PointLight` `#2a2a44` intensity 40 at the tunnel entrance. Cards unlit.

### 4.4 The figure
- Low-poly person ~1.8 tall, on the floor ~6 units in front of the camera's resting position, back to camera. Dark coat `#1a1a1a`, no face/hands. Primitives (capsule body, sphere head, tapered coat). Casts soft shadow.
- Invisible until chapter 02; walks in from the tunnel entrance to its floor position over chapter 02 (bob ±0.03, slight lean). At rest: breathing sway rotation.z ±0.01, 4s period. When a card is pulled, head turns (rotation.y) toward it. Fallback: billboard silhouette. Never named/clickable.

### 4.5 Camera path
- Along axis (x=0, y=1.6) from z = **-26** to z = **+22**. lookAt a point 10 units ahead; roll ±0.01 rad from scroll velocity.
- Mouse parallax: lookAt target eases ±1.2 x, ±0.6 y toward pointer. Disabled on touch.

## 5. Scroll flight
- One pinned section, total **450vh**. ScrollTrigger `scrub: 1` maps progress `p` 0→1.
- **Chapter 01 (p 0→0.55):** z -26 → +8. Caption: "01 / 03 — Fly through the work." line: "Every film, tiled on the walls of a dark tunnel." Floor and figure invisible.
- **Chapter 02 (p 0.55→0.75):** z +8 → +22, eases down 0.4. Floor opacity 0→1, figure walks in, spotlight 0→full. Caption: "02 / 03 — Arrive at the floor." line: "The tunnel opens. One lit floor, one visitor, the work all around."
- **Chapter 03 (p 0.75→1.0):** camera parked at z +22. Cards clickable. Caption: "03 / 03 — Pull one off the wall." line: "At the floor, a card lifts out and comes forward to meet you."
- Chapter changes fire callbacks that swap caption text (fade 300ms) and toggle interactivity (raycasting only in chapter 03).
- **While a card is pulled open, ScrollTrigger is disabled** until closed.
- On resize: renderer size + camera aspect.

## 6. The pull interaction
- Click/tap a card in chapter 03 (nearest raycast hit).
- **GSAP timeline ~1.1s `power3.inOut`:** (1) card tweens from wall transform to 6.5 units in front of the camera, slightly left of frame, facing camera, scale **2.4×**. Fullscreen black DOM overlay → 0.45 opacity; other card materials → 0.35 brightness (store/restore colours). (2) Detail UI fades/slides in on the right (stagger 80ms). (3) Figure turns head toward card.
- **Detail UI (DOM, right):** counter mono 12px letterspaced "02 / 12" (unique films); title display serif clamp(44px,7vw,96px); category small caps 11px 0.14em dim; blurb 15px/1.6 dim; actions "Step inside →" (same tab, accent, underlined) and "Open in a new tab ↗" (new tab, dim). URL null → hide both, show "Link coming soon." Close: "×", Esc, click dimmed wall. Closing reverses (card back to exact slot), re-enables ScrollTrigger.
- **Prev/next:** ArrowLeft/ArrowRight and on-screen ←/→ — current flies back, next flies out, one continuous timeline. Counter updates.
- **Deep link:** `#film-03` → jump progress to 0.8 instantly on load and pull that film. Selecting updates hash via replaceState.

## 7. HUD and chrome (DOM)
- **Top-left:** "LEON VASARI" display serif 20px; click → progress 0.
- **Top-right:** "Index" and "Sound" toggle ("Sound on"/"Sound off", off by default). WebAudio: 55Hz sine + filtered brown noise, very low gain, no file. Hide if WebAudio unavailable.
- **Bottom-right:** chapter caption — counter mono 12px dim, headline display serif italic clamp(28px..44px), caption line 13px dim. Exact copy from §5.
- **Index panel:** from right, 420px, full height, black glass, hairline left border. Number, title, year, category. Pulled film highlighted in accent. Row click → (progress 0.8 if not at floor) → pull it. Esc/× closes. `I` toggles.
- **Intro overlay:** first visit: "LEON VASARI" large serif, "Filmography" small caps, "Scroll to fly through the films. At the floor, pull one off the wall." + "Enter" button. sessionStorage once per session. Focus to button, back to stage on close. Scene renders behind, dimmed.
- **Bottom-left (chapter 03 only):** "Click a card to pull it off the wall — ← → to browse", 12px dim.

## 8. Styling
- Palette: void `#050505`; floor `#d9c39a`→`#8a7a5c`; ink `#f5f2ea`; dim `#8f8a80`; hairline `rgba(245,242,234,0.14)`; accent `#d9a441`. Chrome stays black/ink/dim.
- Typography: high-contrast Didone display serif (self-hosted WOFF2) for wordmark, chapter headlines (italic), detail titles; Inter body; Space Mono for counters/labels. Never a system serif.
- Hairlines, 0.14em uppercase 11px labels, no boxes/heavy panels, buttons = underlined text.
- Posters full-bleed on card, no captions on the card face.

## 9. Assets / posters
- `posters/<id>.jpg`; card crops cover via UV mapping (card ≈ 4:5).
- Never hotlink random images, never fake posters.

## 10. Behaviour notes
- **Responsive:** <600px: FOV 62, detail UI stacked below the pulled card, index full-width. Touch scroll drives ScrollTrigger; tap = raycast on pointerup with <8px and <300ms.
- **Performance:** ≤80 card meshes; lazy textures; pixelRatio ≤2; `powerPreference: "high-performance"`; 60fps mid-range phone; no per-frame allocations; raycast on pointermove throttled to rAF and only in chapter 03. Cuts if slow: fog up, anisotropy 4→2, figure shadow off.
- **Reduced motion:** no flight (floor state immediately, camera parked), pull is a 200ms fade, figure static, "View as list" button in HUD. List always on `L`.
- **No WebGL:** try/catch renderer creation → plain grid of film cards with links. `<noscript>` list too. Never a black page.
- **Keyboard:** ArrowUp/Down progress ±0.05; ArrowLeft/Right browse while detail open; Enter pulls the highlighted film (nearest camera in chapter 03); I index; L list; Esc closes detail/panel; 0 start.
- Sound never autoplays.

## 11. Files
```
index.html, css/style.css, js/main.js, js/scene.js, js/flight.js, js/pull.js, js/ui.js,
data/films.json, posters/, fonts/, README.md
```
Static only. No network requests other than the site's own files. Expose `window.__tunnelDebug = { fps, chapter, progress, pulledFilm }`.

## 12. Acceptance criteria
- [ ] Scrolling flies the camera down the card-lined cylinder; distant cards dissolve into fog, near cards sharp.
- [ ] Floor fades in at chapter 02 with warm spotlight and figure walking in; camera settles.
- [ ] Clicking a card on the floor lifts it, grows it, dims the wall, shows correct title/category/blurb/counter/actions.
- [ ] "Step inside" same tab; "Open in a new tab" new tab; hidden when url null.
- [ ] Prev/next browse all unique films; counter counts unique films.
- [ ] Index lists every unique film; row click pulls it.
- [ ] Deep link `#film-03` lands on the floor with that film pulled.
- [ ] Chapter captions show the exact three lines at the right positions.
- [ ] Sound toggle starts/stops real audio, off by default.
- [ ] Reduced motion: flight skipped, pull is a fade; no WebGL / no JS: plain grid/list with working links.
- [ ] No invented titles/years/URLs.
- [ ] 60fps; no console errors on load, scroll, click, resize, orientation change.
