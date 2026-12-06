// js/ui.js — DOM chrome around the 3D stage (SPEC §7, §10; SPEC-v3 §8–§10).
//
// HUD, chapter caption, ch03 hint + contact links, hover tooltip + tap-to-pull,
// index dropdown, list view (also the no-WebGL page), intro, sound, keyboard,
// deep links.
//
// `onChapterChange` and `pullCallbacks` are exported so main.js can hand them
// to createFlight / createPull before initUI runs; they only touch static DOM.

const INTRO_KEY = "vc-intro-seen";
const TAP_DISTANCE = 8;
const TAP_TIME = 300;

const CHAPTERS = {
  1: { counter: "01 / 03", headline: "Fly through the work.", line: "Every card is something I built." },
  2: { counter: "02 / 03", headline: "Each one moves for real.", line: "Live projects open as live previews, right in the room." },
  3: { counter: "03 / 03", headline: "Pull one off the wall.", line: "At the floor, a card lifts out and comes forward to meet you." },
};

const $ = (selector, root = document) => root.querySelector(selector);
const root = document.documentElement;

const el = {
  stage: $("#stage"),
  canvas: $("#scene-canvas"),
  wordmark: $('[data-action="home"]'),
  indexBtn: $('.hud-btn[data-action="index"]'),
  listBtn: $('.hud-btn[data-action="list"]'),
  soundBtn: $('.hud-btn[data-action="sound"]'),
  caption: $("[data-caption]"),
  captionCounter: $("[data-caption-counter]"),
  captionHeadline: $("[data-caption-headline]"),
  captionLine: $("[data-caption-line]"),
  hint: $("[data-hint]"),
  corner: $("[data-corner]"),
  contact: $("[data-contact]"),
  listContact: $("[data-list-contact]"),
  detail: $("[data-detail]"),
  catcher: $("[data-dim-catcher]"),
  index: $("#index-panel"),
  indexWrap: $(".index-wrap"),
  indexList: $("[data-index-list]"),
  indexCount: $("[data-index-count]"),
  list: $("#list-view"),
  listGrid: $("[data-list-grid]"),
  listCount: $("[data-list-count]"),
  listNote: $("[data-list-note]"),
  listTitle: $("#list-title"),
  intro: $("[data-intro]"),
  introEnter: $('[data-intro] [data-action="enter"]'),
  tooltip: $("[data-tooltip]"),
  announcer: $("[data-announcer]"),
  status: $("[data-status]"),
  statusBody: $("[data-status-body]"),
};

const state = {
  ready: false,
  mode: "3d",             // "3d" | "list"
  films: [],
  byId: new Map(),
  sceneApi: null,
  flight: null,
  pull: null,
  reducedMotion: false,
  isTouch: false,
  chapter: 0,
  panel: null,            // null | "list"
  menuOpen: false,        // index dropdown
  introOpen: false,
  returnFocus: null,
  hovered: null,
  pulledId: null,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const pad2 = (n) => String(n).padStart(2, "0");
const titleOf = (film) => film?.title || "Untitled";
const kindOf = (film) => film?.category || "Project";
const isComposing = (e) => e.isComposing || e.keyCode === 229; // IME
const isTypingTarget = (t) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function safeUrl(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  try {
    const url = new URL(raw, location.href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
const safeFilmUrl = (film) => safeUrl(film?.url);

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "style") for (const [p, val] of Object.entries(value)) node.style.setProperty(p, val);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) node.append(child);
  return node;
}

function announce(message) {
  el.announcer.textContent = "";
  requestAnimationFrame(() => { el.announcer.textContent = message; });
}

function focusables(container) {
  return [...container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((node) => !node.hidden && node.getClientRects().length > 0);
}

function focusStage() {
  el.stage.focus({ preventScroll: true });
}

const has3d = () => state.mode === "3d" && !!state.pull;
const overlayOpen = () => state.introOpen || state.panel !== null;

// ---------------------------------------------------------------------------
// Chapter caption + hint (fired by flight.js)
// ---------------------------------------------------------------------------

let captionTimer = 0;
let shownChapter = 0;

function renderCaption(chapter) {
  const copy = CHAPTERS[chapter];
  if (!copy) return;
  shownChapter = chapter;
  el.captionCounter.textContent = copy.counter;
  el.captionHeadline.textContent = copy.headline;
  el.captionLine.textContent = copy.line;
}

export function onChapterChange(chapter) {
  state.chapter = chapter;
  window.clearTimeout(captionTimer);
  if (!shownChapter) {
    renderCaption(chapter);
  } else if (chapter !== shownChapter) {
    el.caption.classList.add("is-swapping");
    captionTimer = window.setTimeout(() => {
      renderCaption(state.chapter);
      el.caption.classList.remove("is-swapping");
    }, 300);
  } else {
    el.caption.classList.remove("is-swapping");
  }
  if (chapter !== 3) clearHover();
  root.classList.toggle("ch-3", chapter === 3);
  syncHint();
}

function syncHint() {
  const show = state.chapter === 3 && !state.pulledId && !state.introOpen && state.mode === "3d";
  el.hint.classList.toggle("is-visible", show);
  // Contact links: in ch03 and whenever the index is open (SPEC-v3 §10).
  const contact = !state.introOpen && (state.chapter === 3 || state.menuOpen);
  el.corner.classList.toggle("is-contact", contact);
}

// ---------------------------------------------------------------------------
// Pull callbacks (fired by pull.js)
// ---------------------------------------------------------------------------

function setHash(id) {
  const base = location.pathname + location.search;
  try {
    history.replaceState(history.state, "", id ? `${base}#${encodeURIComponent(id)}` : base);
  } catch { /* sandboxed frames */ }
}

function markIndexRow(id) {
  el.indexList.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
  if (id) el.indexList.querySelector(`[data-film-id="${CSS.escape(id)}"]`)?.setAttribute("aria-current", "true");
}

function onOpen(film) {
  state.pulledId = film.id;
  clearHover();
  setHash(film.id);
  markIndexRow(film.id);
  syncHint();
  const live = safeUrl(film.live) ? " Opening a live preview on the card." : "";
  announce(`${titleOf(film)}${film.year ? `, ${film.year}` : ""}.${live} Use the arrow keys to browse, Escape to put it back.`);
}

function onClose() {
  const hadFocus = el.detail.contains(document.activeElement);
  state.pulledId = null;
  setHash(null);
  markIndexRow(null);
  syncHint();
  if (hadFocus) focusStage();
}

export const pullCallbacks = { onOpen, onClose };

// ---------------------------------------------------------------------------
// Pointer: rAF-throttled hover raycast (chapter 3 only) + tap to pull
// ---------------------------------------------------------------------------

const pointer = { x: 0, y: 0, overStage: false, frame: 0, down: null, swallow: false };

function canHover() {
  return has3d() && state.chapter === 3 && !state.pull.isOpen() && !overlayOpen();
}

function clearHover() {
  if (state.hovered) state.sceneApi?.setHovered(null);
  state.hovered = null;
  el.stage.classList.remove("is-hovering");
  el.tooltip.classList.remove("is-visible");
}

function hoverFrame() {
  pointer.frame = 0;
  if (!pointer.overStage || !canHover()) {
    clearHover();
    return;
  }
  const card = state.sceneApi.raycastCard(pointer.x, pointer.y);
  if (card !== state.hovered) {
    state.hovered = card;
    state.sceneApi.setHovered(card);
    el.stage.classList.toggle("is-hovering", !!card);
    if (card) el.tooltip.textContent = titleOf(card.film);
    el.tooltip.classList.toggle("is-visible", !!card);
  }
  if (card) placeTooltip();
}

function placeTooltip() {
  const tip = el.tooltip;
  const w = tip.offsetWidth;
  const hgt = tip.offsetHeight;
  let x = pointer.x + 16;
  let y = pointer.y + 20;
  if (x + w > window.innerWidth - 8) x = pointer.x - w - 16;
  if (y + hgt > window.innerHeight - 8) y = pointer.y - hgt - 16;
  tip.style.transform = `translate3d(${Math.max(8, x)}px, ${Math.max(8, y)}px, 0)`;
}

function onPointerMove(e) {
  if (e.pointerType === "touch") return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.overStage = e.target === el.canvas;
  if (!pointer.frame) pointer.frame = requestAnimationFrame(hoverFrame);
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  pointer.down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
}

function isTap(e) {
  const d = pointer.down;
  pointer.down = null;
  if (pointer.swallow) { pointer.swallow = false; return false; }
  if (!d || d.id !== e.pointerId) return false;
  return Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_DISTANCE && performance.now() - d.t < TAP_TIME;
}

function onStagePointerUp(e) {
  if (!isTap(e) || !has3d() || overlayOpen() || state.chapter !== 3 || state.pull.isOpen()) return;
  const card = state.sceneApi.raycastCard(e.clientX, e.clientY);
  if (card) {
    clearHover();
    state.pull.pull(card);
  }
}

function onCatcherPointerUp(e) {
  if (!isTap(e) || !has3d()) return;
  if (state.pull.hitsOpenCard(e.clientX, e.clientY)) return; // clicking the card itself does nothing
  state.pull.close();
}

// ---------------------------------------------------------------------------
// Scroll lock while overlays are open (flight is a ref-counted wrapper)
// ---------------------------------------------------------------------------

let overlayLocked = false;
function syncOverlayLock() {
  const want = has3d() && overlayOpen();
  if (want === overlayLocked) return;
  overlayLocked = want;
  if (want) state.flight.disable();
  else state.flight.enable();
}

// ---------------------------------------------------------------------------
// Intro
// ---------------------------------------------------------------------------

function introSeen() {
  try { return sessionStorage.getItem(INTRO_KEY) === "1"; } catch { return false; }
}

function markIntroSeen() {
  try { sessionStorage.setItem(INTRO_KEY, "1"); } catch { /* private mode */ }
  root.classList.add("intro-seen");
}

function openIntro() {
  state.introOpen = true;
  el.intro.hidden = false;
  el.introEnter.focus({ preventScroll: true });
  syncOverlayLock();
  syncHint();
}

function closeIntro({ focus = true } = {}) {
  if (!state.introOpen) return;
  state.introOpen = false;
  markIntroSeen();
  if (state.reducedMotion) {
    el.intro.hidden = true;
  } else {
    el.intro.classList.add("is-leaving");
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.intro.hidden = true;
      el.intro.classList.remove("is-leaving");
    };
    el.intro.addEventListener("transitionend", finish, { once: true });
    window.setTimeout(finish, 700);
  }
  syncOverlayLock();
  syncHint();
  if (focus) focusStage();
}

// ---------------------------------------------------------------------------
// List view (modal panel in 3D mode; the page itself in fallback mode)
// ---------------------------------------------------------------------------

function setListDom(open) {
  el.list.classList.toggle("is-open", open);
  el.list.toggleAttribute("inert", !open);
  el.listBtn.setAttribute("aria-expanded", String(open));
}

function openPanel(name) {
  if (name !== "list" || !state.ready || state.mode !== "3d") return;
  if (state.introOpen) closeIntro({ focus: false });
  closeMenu({ restoreFocus: false });
  if (state.panel === name) return;
  state.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.panel = name;
  setListDom(true);
  clearHover();
  syncOverlayLock();
  el.list.scrollTop = 0;
  el.listTitle.focus({ preventScroll: true });
}

function closePanel({ restoreFocus = true } = {}) {
  if (!state.panel || state.mode !== "3d") return;
  setListDom(false);
  state.panel = null;
  syncOverlayLock();
  const back = state.returnFocus;
  state.returnFocus = null;
  if (!restoreFocus) return;
  if (back && back.isConnected && back !== document.body && !back.closest("[inert]") && !back.hidden) {
    back.focus({ preventScroll: true });
  } else if (state.pull?.isOpen()) {
    el.detail.focus({ preventScroll: true });
  } else {
    focusStage();
  }
}

function togglePanel(name) {
  if (state.panel === name) closePanel();
  else openPanel(name);
}

function trapTab(e) {
  const container = state.introOpen ? el.intro : state.panel ? el.list : null;
  if (!container) return;
  const items = focusables(container);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!container.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && (active === first || active === container)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

// ---------------------------------------------------------------------------
// Index dropdown (top-right, under the "Index" button; SPEC-v3 §8)
// ---------------------------------------------------------------------------

function buildIndex(films) {
  const rows = films.map((film, i) =>
    h("li", {},
      h("button", {
        type: "button",
        class: "index-row",
        dataset: { filmId: film.id },
        "aria-label": `${titleOf(film)}${film.year ? `, ${film.year}` : ""}, ${kindOf(film)}. Pull it off the wall.`,
      },
        h("span", { class: "index-row-num", "aria-hidden": "true", text: pad2(i + 1) }),
        h("span", { class: "index-row-title", text: titleOf(film) }),
      )
    )
  );
  el.indexList.replaceChildren(...rows);
  el.indexCount.textContent = `${pad2(films.length)} projects`;
}

function openMenu({ focus = true } = {}) {
  if (!has3d() || state.menuOpen) return;
  if (state.introOpen) closeIntro({ focus: false });
  if (state.panel) closePanel({ restoreFocus: false });
  state.menuOpen = true;
  el.index.classList.add("is-open");
  el.index.removeAttribute("inert");
  el.indexBtn.setAttribute("aria-expanded", "true");
  syncHint();
  if (focus) {
    const target = el.indexList.querySelector('[aria-current="true"]') || el.indexList.querySelector(".index-row");
    target?.focus({ preventScroll: true });
  }
}

function closeMenu({ restoreFocus = true } = {}) {
  if (!state.menuOpen) return;
  state.menuOpen = false;
  const hadFocus = el.index.contains(document.activeElement);
  el.index.classList.remove("is-open");
  el.index.setAttribute("inert", "");
  el.indexBtn.setAttribute("aria-expanded", "false");
  syncHint();
  if (restoreFocus && hadFocus) el.indexBtn.focus({ preventScroll: true });
}

function toggleMenu(opts) {
  if (state.menuOpen) closeMenu();
  else openMenu(opts);
}

function onIndexClick(e) {
  const row = e.target.closest(".index-row");
  if (!row || !has3d()) return;
  closeMenu({ restoreFocus: false });
  focusStage();
  state.pull.pullFilm(row.dataset.filmId);
}

function onIndexKey(e) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  const rows = [...el.indexList.querySelectorAll(".index-row")];
  const i = rows.indexOf(document.activeElement);
  if (i === -1) return;
  e.preventDefault();
  e.stopPropagation();
  const next =
    e.key === "Home" ? 0 :
    e.key === "End" ? rows.length - 1 :
    e.key === "ArrowDown" ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1);
  rows[next].focus();
}

// Outside click / focus leaving closes the dropdown.
function onDocPointerDown(e) {
  pointer.swallow = false;
  if (state.menuOpen && !el.indexWrap.contains(e.target)) {
    closeMenu({ restoreFocus: false });
    pointer.swallow = true; // this click only dismisses the dropdown
  }
}
function onMenuFocusOut(e) {
  if (state.menuOpen && e.relatedTarget && !el.indexWrap.contains(e.relatedTarget)) closeMenu({ restoreFocus: false });
}

// ---------------------------------------------------------------------------
// Contact links (bottom-left in ch03; list view; SPEC-v3 §10)
// ---------------------------------------------------------------------------

function contactLinks(site) {
  const c = site?.contact ?? {};
  const out = [];
  const email = typeof c.email === "string" ? c.email.trim().replace(/^mailto:/i, "") : "";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) out.push({ label: "Email", href: `mailto:${email}`, title: email });
  const profile = (value, base) => {
    if (typeof value !== "string" || !value.trim()) return null;
    const v = value.trim();
    return /^https?:/i.test(v) ? safeUrl(v) : safeUrl(base + v.replace(/^@/, ""));
  };
  const gh = profile(c.github, "https://github.com/");
  if (gh) out.push({ label: "GitHub", href: gh, external: true });
  const li = profile(c.linkedin, "https://www.linkedin.com/in/");
  if (li) out.push({ label: "LinkedIn", href: li, external: true });
  const main = safeUrl(site?.mainSite);
  if (main) out.push({ label: "Main site", href: main, arrow: true, external: true });
  return out;
}

function buildContact(site) {
  const links = contactLinks(site);
  for (const nav of [el.contact, el.listContact]) {
    nav.replaceChildren(...links.map((link) =>
      h("a", {
        class: "contact-link",
        href: link.href,
        title: link.title,
        target: link.external ? "_blank" : null,
        rel: link.external ? "noopener" : null,
      }, link.label, link.arrow ? h("span", { "aria-hidden": "true", text: " ↗" }) : null)
    ));
    nav.hidden = !links.length;
  }
}

// ---------------------------------------------------------------------------
// List view grid
// ---------------------------------------------------------------------------

function buildList(films) {
  const items = films.map((film, i) => {
    const url = safeFilmUrl(film);
    const accent = /^#[0-9a-f]{3,8}$/i.test(film.accent || "") ? film.accent : "#d9a441";
    const posterInner = film.poster
      ? h("img", { src: film.poster, alt: "", loading: "lazy", decoding: "async", width: "1600", height: "1000" })
      : h("span", { text: titleOf(film) });
    const posterClass = film.poster ? "list-card-poster" : "list-card-poster list-card-poster--title";
    const poster = url
      ? h("a", { class: posterClass, href: url, tabindex: "-1", "aria-hidden": "true", style: { "--card-accent": accent } }, posterInner)
      : h("div", { class: posterClass, "aria-hidden": "true", style: { "--card-accent": accent } }, posterInner);
    const meta = [kindOf(film), film.year].filter((x) => x != null && x !== "").join(" · ");
    const extra = (Array.isArray(film.links) ? film.links : [])
      .map((link) => ({ label: String(link?.label || "").trim(), url: safeUrl(link?.url) }))
      .filter((link) => link.label && link.url && link.url !== url);
    const actions = h("p", { class: "list-card-actions" },
      url
        ? h("a", { class: "list-card-cta", href: url, "aria-label": `Step inside ${titleOf(film)}` }, "Step inside ", h("span", { "aria-hidden": "true", text: "→" }))
        : h("span", { class: "list-card-cta list-card-cta--pending", text: "Link coming soon." }),
      ...extra.map((link) => h("a", { class: "list-card-extra", href: link.url, target: "_blank", rel: "noopener" }, link.label)),
    );
    return h("li", {},
      h("article", { class: "list-card", id: `list-${film.id}` },
        poster,
        h("span", { class: "list-card-num", "aria-hidden": "true", text: pad2(i + 1) }),
        h("h3", { class: "list-card-title" }, url ? h("a", { href: url, text: titleOf(film) }) : titleOf(film)),
        h("p", { class: "list-card-meta", text: meta }),
        film.blurb ? h("p", { class: "list-card-blurb", text: film.blurb }) : null,
        actions,
      ));
  });
  el.listGrid.replaceChildren(...items);
  el.listCount.textContent = `Selected work · ${pad2(films.length)} projects`;
}

// ---------------------------------------------------------------------------
// Sound: 55 Hz sine + filtered brown noise, synthesized (no file)
// ---------------------------------------------------------------------------

function createAmbience() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  let ctx = null;
  let master = null;
  let on = false;
  let suspendTimer = 0;

  function build() {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 55;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.5;
    osc.connect(oscGain).connect(master);

    // Brown noise, 4 s loop, de-trended so the loop point doesn't click.
    const length = Math.floor(ctx.sampleRate * 4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    const drift = data[length - 1] - data[0];
    for (let i = 0; i < length; i++) data[i] -= drift * (i / (length - 1));
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 340;
    lowpass.Q.value = 0.4;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.6;
    noise.connect(lowpass).connect(noiseGain).connect(master);

    osc.start();
    noise.start();
  }

  function ramp(value, seconds) {
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(value, t + seconds);
  }

  return {
    get on() { return on; },
    async set(next) {
      on = next;
      window.clearTimeout(suspendTimer);
      try {
        if (on) {
          if (!ctx) build();
          await ctx.resume();
          if (on) ramp(0.06, 1.6);
        } else if (ctx) {
          ramp(0, 0.7);
          suspendTimer = window.setTimeout(() => { if (!on) ctx.suspend(); }, 800);
        }
      } catch (error) {
        console.warn("[sound] unavailable", error);
      }
    },
    pause() { if (ctx && on) ctx.suspend(); },
    resume() { if (ctx && on) ctx.resume(); },
  };
}

function initSound() {
  const ambience = createAmbience();
  if (!ambience) return;
  el.soundBtn.hidden = false;
  el.soundBtn.addEventListener("click", () => {
    const next = !ambience.on;
    ambience.set(next);
    el.soundBtn.textContent = next ? "Sound on" : "Sound off";
    el.soundBtn.setAttribute("aria-pressed", String(next));
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) ambience.pause();
    else ambience.resume();
  });
}

// ---------------------------------------------------------------------------
// Navigation helpers
// ---------------------------------------------------------------------------

function whenClosed(fn) {
  if (!state.pull?.isOpen()) { fn(); return; }
  state.pull.close();
  let frames = 0;
  const tick = () => {
    if (!state.pull.isOpen()) fn();
    else if (++frames < 240) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function goHome() {
  if (!has3d()) return;
  if (state.introOpen) closeIntro({ focus: false });
  closePanel({ restoreFocus: false });
  closeMenu({ restoreFocus: false });
  focusStage();
  whenClosed(() => state.flight.goTo(0));
}

// ---------------------------------------------------------------------------
// Keyboard (SPEC §10)
// ---------------------------------------------------------------------------

const ONE_SHOT = new Set(["Enter", "i", "I", "l", "L", "0", "Escape"]);

function onKeyDown(e) {
  if (isComposing(e)) return;
  if (e.key === "Tab") { trapTab(e); return; }
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key;
  if (e.repeat && ONE_SHOT.has(key)) return;

  if (key === "Escape") {
    if (state.introOpen) closeIntro();
    else if (state.menuOpen) closeMenu();
    else if (state.panel) closePanel();
    else if (state.pull?.isOpen()) state.pull.close();
    else return;
    e.preventDefault();
    return;
  }

  if (isTypingTarget(e.target)) return;
  if (!state.ready || state.mode !== "3d") return;

  if (state.introOpen) {
    if (key === "Enter") { e.preventDefault(); closeIntro(); }
    else if (key === "l" || key === "L") { e.preventDefault(); openPanel("list"); }
    return;
  }

  switch (key) {
    case "i":
    case "I":
      e.preventDefault();
      toggleMenu();
      return;
    case "l":
    case "L":
      e.preventDefault();
      togglePanel("list");
      return;
  }

  if (state.panel || !has3d()) return;
  if (state.menuOpen && el.index.contains(document.activeElement)) return; // rows handle their own keys
  const pull = state.pull;

  switch (key) {
    case "ArrowLeft":
    case "ArrowRight":
      if (!pull.isOpen()) return;
      e.preventDefault();
      if (key === "ArrowLeft") pull.prev();
      else pull.next();
      return;
    case "ArrowUp":
    case "ArrowDown":
      e.preventDefault();
      if (pull.isOpen()) return;
      state.flight.nudge(key === "ArrowDown" ? 0.05 : -0.05);
      return;
    case "0":
      e.preventDefault();
      goHome();
      return;
    case "Enter": {
      const active = document.activeElement;
      if (active && active !== document.body && active !== el.stage && active.matches("a, button, [role='button']")) return;
      if (pull.isOpen() || state.chapter !== 3) return;
      const card = state.sceneApi.highlightedCard();
      if (card) {
        e.preventDefault();
        clearHover();
        pull.pull(card);
      }
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Deep links
// ---------------------------------------------------------------------------

function filmIdFromHash() {
  const raw = location.hash.slice(1);
  if (!raw) return null;
  try {
    const id = decodeURIComponent(raw);
    return state.byId.has(id) ? id : null;
  } catch {
    return null;
  }
}

function followHash() {
  if (!has3d()) return;
  const id = filmIdFromHash();
  if (!id || id === state.pulledId) return;
  if (state.introOpen) closeIntro({ focus: false });
  closePanel({ restoreFocus: false });
  closeMenu({ restoreFocus: false });
  state.pull.pullFilm(id);
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/** projects.json failed: nothing to show but a message and the main-site link. */
export function showLoadError(error) {
  root.classList.add("boot-failed");
  el.intro.hidden = true;
  root.classList.add("intro-seen");
  if (location.protocol !== "file:") {
    el.statusBody.textContent =
      "The project list (data/projects.json) didn’t load" +
      (error?.message ? ` — ${error.message}.` : ".") +
      " Try reloading the page.";
  }
  el.status.hidden = false;
}

/**
 * @param {object} opts
 * @param {object[]} opts.films   the projects (named films for the scene API)
 * @param {object} opts.site       { owner, contact, mainSite }
 * @param {"3d"|"list"} opts.mode   "list" when WebGL / the 3D modules failed
 */
export function initUI({ films, site = {}, mode, sceneApi = null, flight = null, pull = null, reducedMotion = false, isTouch = false, note = "" }) {
  state.films = films;
  state.byId = new Map(films.map((f) => [f.id, f]));
  state.mode = mode;
  state.sceneApi = sceneApi;
  state.flight = flight;
  state.pull = pull;
  state.reducedMotion = reducedMotion;
  state.isTouch = isTouch;

  buildIndex(films);
  buildList(films);
  buildContact(site);
  window.addEventListener("keydown", onKeyDown);
  state.ready = true;

  if (mode !== "3d") {
    // The list is the page.
    root.classList.add("mode-list", "intro-seen");
    el.intro.hidden = true;
    el.list.classList.add("is-open");
    el.list.removeAttribute("inert");
    el.list.removeAttribute("role");
    el.list.removeAttribute("aria-modal");
    if (note) {
      el.listNote.textContent = note;
      el.listNote.hidden = false;
    }
    const target = filmIdFromHash();
    if (target) document.getElementById(`list-${target}`)?.scrollIntoView({ block: "start" });
    return;
  }

  if (isTouch) el.hint.textContent = "Tap a card to pull it off the wall.";

  // HUD
  el.wordmark.addEventListener("click", goHome);
  el.indexBtn.addEventListener("click", (e) => toggleMenu({ focus: e.detail === 0 })); // keyboard click → focus rows
  el.listBtn.addEventListener("click", () => togglePanel("list"));
  document.addEventListener("pointerdown", onDocPointerDown, true);
  el.indexWrap.addEventListener("focusout", onMenuFocusOut);
  document.querySelector('[data-action="close-list"]').addEventListener("click", () => closePanel());
  el.introEnter.addEventListener("click", () => closeIntro());
  el.indexList.addEventListener("click", onIndexClick);
  el.indexList.addEventListener("keydown", onIndexKey);
  initSound();

  // Detail controls
  document.querySelector('[data-action="close-detail"]').addEventListener("click", () => pull.close());
  document.querySelector('[data-action="prev"]').addEventListener("click", () => pull.prev());
  document.querySelector('[data-action="next"]').addEventListener("click", () => pull.next());

  // Pointer
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  el.canvas.addEventListener("pointerdown", onPointerDown);
  el.canvas.addEventListener("pointerup", onStagePointerUp);
  el.canvas.addEventListener("pointercancel", () => { pointer.down = null; });
  el.canvas.addEventListener("pointerleave", () => { pointer.overStage = false; clearHover(); });
  el.catcher.addEventListener("pointerdown", onPointerDown);
  el.catcher.addEventListener("pointerup", onCatcherPointerUp);
  window.addEventListener("blur", clearHover);
  // Scrolling moves the camera under a still pointer: re-test the hover.
  window.addEventListener("scroll", () => {
    if (pointer.overStage && !pointer.frame) pointer.frame = requestAnimationFrame(hoverFrame);
  }, { passive: true });

  // Chapter state may have been reported before initUI (createFlight fires initially).
  if (flight && !state.chapter) onChapterChange(flight.getChapter());
  syncHint();

  // Deep link wins over the intro.
  if (filmIdFromHash()) {
    markIntroSeen();
    el.intro.hidden = true;
    followHash();
  } else if (!introSeen()) {
    openIntro();
  } else {
    el.intro.hidden = true;
  }
  window.addEventListener("hashchange", followHash);
}
