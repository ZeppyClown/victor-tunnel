// js/ui.js — portfolio chrome around the tunnel (SPEC §7, §9; CONTRACT "ui.js").
//
// Owns: intro, HUD readout, index panel + filter, list view, footer, tooltip,
// keyboard shortcuts, deep links, and pausing the tunnel while overlays are open.
//
// The tunnel callbacks are exported as `tunnelCallbacks` so main.js can pass
// them straight into createTunnel(); they only touch static DOM from
// index.html, so they are safe to call before initUI() runs.

const INTRO_KEY = "lv-intro-seen";
const DEFAULT_ACCENT = "#8b5cf6";

const $ = (selector, root = document) => root.querySelector(selector);

const root = document.documentElement;

const el = {
  stage: $(".spotlight"),
  hudTitle: $("[data-hud-title]"),
  hudYear: $("[data-hud-year]"),
  hudCounter: $("[data-hud-counter]"),
  hudIndex: $("[data-hud-index]"),
  hudTotal: $("[data-hud-total]"),
  hudProgress: $("[data-hud-progress]"),
  wordmark: $(".hud-wordmark"),
  indexBtn: $('.hud-btn[data-action="index"]'),
  listBtn: $('.hud-btn[data-action="list"]'),
  scrim: $("[data-scrim]"),
  index: $("#film-index"),
  indexList: $("[data-index-list]"),
  indexEmpty: $("[data-index-empty]"),
  indexCount: $("[data-index-count]"),
  filter: $("#index-filter-input"),
  list: $("#film-list"),
  listGrid: $("[data-list-grid]"),
  listCount: $("[data-list-count]"),
  intro: $(".intro"),
  introEnter: $('.intro [data-action="enter"]'),
  tooltip: $("[data-tooltip]"),
  tooltipText: $("[data-tooltip-text]"),
  tooltipHint: $("[data-tooltip-hint]"),
  announcer: $("[data-announcer]"),
  status: $("[data-status]"),
  statusBody: $("[data-status-body]"),
  shelfLinks: document.querySelectorAll("[data-shelf-link]"),
  contactLink: $("[data-contact-link]"),
};

const state = {
  tunnel: null,
  films: [],
  byId: new Map(),
  nearestId: null,
  selectedId: null,
  progress: -1,
  introOpen: false,
  panel: null,            // null | "index" | "list"
  returnFocus: null,      // element to refocus when a panel closes
  tooltipVisible: false,
  hover: null,            // { film, atPlane }
  ready: false,           // films loaded and initUI() has run
  pendingList: false,     // L pressed (or List clicked) while films were loading
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const pad2 = (n) => String(n).padStart(2, "0");
const titleOf = (film) => film?.title || "Untitled";
const accentOf = (film) =>
  typeof film?.accent === "string" && /^#[0-9a-f]{3,8}$/i.test(film.accent) ? film.accent : DEFAULT_ACCENT;
const isSafeUrl = (url) => typeof url === "string" && /^(https?:|mailto:)/i.test(url.trim());

/** A film's url if it is an absolute http(s) URL, else null (mirrors tunnel.js safeFilmUrl). */
function safeFilmUrl(film) {
  const raw = typeof film?.url === "string" ? film.url.trim() : "";
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** IME composition keystrokes (keyCode 229 covers browsers without isComposing). */
const isComposing = (e) => e.isComposing || e.keyCode === 229;
const metaOf = (film) => [film.year, film.role].filter((v) => v != null && v !== "").join(" · ");

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "style") for (const [p, v] of Object.entries(value)) node.style.setProperty(p, v);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

function announce(message) {
  el.announcer.textContent = "";
  // a fresh text node on the next frame makes screen readers re-read it
  requestAnimationFrame(() => { el.announcer.textContent = message; });
}

const isTypingTarget = (target) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

function focusables(container) {
  return [...container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((node) => node.offsetParent !== null || node === document.activeElement);
}

function focusStage() {
  el.stage?.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Tunnel callbacks (CONTRACT: onNearestChange / onProgress / onSelect / onHover)
// ---------------------------------------------------------------------------

function onNearestChange(film, index, total) {
  if (!film || film.id === state.nearestId) return;
  state.nearestId = film.id;

  el.hudTitle.textContent = titleOf(film);
  el.hudYear.textContent = film.year ?? "";
  el.hudIndex.textContent = pad2(index + 1);
  el.hudTotal.textContent = pad2(total);
  el.hudCounter.setAttribute("aria-label", `Film ${index + 1} of ${total}`);

  // mark the matching index row (cheap: one attribute swap)
  el.indexList.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
  el.indexList.querySelector(`[data-film-id="${CSS.escape(film.id)}"]`)?.setAttribute("aria-current", "true");
}

function onProgress(fraction) {
  if (Math.abs(fraction - state.progress) < 0.001) return;
  state.progress = fraction;
  el.hudProgress.style.transform = `scaleX(${fraction.toFixed(4)})`;
}

function onSelect(film) {
  const id = film?.id ?? null;
  if (id === state.selectedId) return;
  state.selectedId = id;

  const base = location.pathname + location.search;
  try {
    history.replaceState(history.state, "", id ? `${base}#${encodeURIComponent(id)}` : base);
  } catch {
    /* replaceState can throw in sandboxed frames; the hash is a nicety */
  }

  if (film) announce(`Selected ${titleOf(film)}${film.year ? `, ${film.year}` : ""}. Press Enter to open.`);
}

function onHover(film, info = {}) {
  if (!film || state.introOpen || state.panel) {
    state.hover = null;
    hideTooltip();
    return;
  }
  const atPlane = !!info.atPlane;
  // tunnel.js reports hover on every pointermove: only rewrite text on change
  if (state.hover?.film === film && state.hover.atPlane === atPlane && state.tooltipVisible) {
    scheduleTooltip(info.clientX, info.clientY);
    return;
  }
  state.hover = { film, atPlane };
  if (atPlane) {
    el.tooltipText.textContent = film.blurb || titleOf(film);
    el.tooltipHint.textContent = safeFilmUrl(film) ? "Click to open ↗" : "Link to come";
  } else {
    el.tooltipText.textContent = titleOf(film);
    el.tooltipHint.textContent = "Click to fly here";
  }
  showTooltip(info.clientX, info.clientY);
}

export const tunnelCallbacks = { onNearestChange, onProgress, onSelect, onHover };

// ---------------------------------------------------------------------------
// Tooltip — follows the pointer while visible
// ---------------------------------------------------------------------------

let tooltipFrame = 0;
let tooltipX = 0;
let tooltipY = 0;

function placeTooltip() {
  tooltipFrame = 0;
  const tip = el.tooltip;
  const w = tip.offsetWidth;
  const hgt = tip.offsetHeight;
  const gap = 16;
  let x = tooltipX + gap;
  let y = tooltipY + gap + 4;
  if (x + w > window.innerWidth - 8) x = tooltipX - w - gap;
  if (y + hgt > window.innerHeight - 8) y = tooltipY - hgt - gap;
  tip.style.transform = `translate3d(${Math.max(8, x)}px, ${Math.max(8, y)}px, 0)`;
}

function scheduleTooltip(x, y) {
  if (Number.isFinite(x)) tooltipX = x;
  if (Number.isFinite(y)) tooltipY = y;
  if (!tooltipFrame) tooltipFrame = requestAnimationFrame(placeTooltip);
}

function showTooltip(x, y) {
  state.tooltipVisible = true;
  el.tooltip.classList.add("is-visible");
  scheduleTooltip(x, y);
}

function hideTooltip() {
  if (!state.tooltipVisible) return;
  state.tooltipVisible = false;
  el.tooltip.classList.remove("is-visible");
}

window.addEventListener(
  "pointermove",
  (e) => { if (state.tooltipVisible) scheduleTooltip(e.clientX, e.clientY); },
  { passive: true }
);
document.addEventListener("pointerleave", hideTooltip);
window.addEventListener("blur", hideTooltip);

// ---------------------------------------------------------------------------
// Overlay state → tunnel pause
// ---------------------------------------------------------------------------

function syncPaused() {
  state.tunnel?.setPaused(state.introOpen || state.panel !== null);
}

// ---------------------------------------------------------------------------
// Intro (once per session)
// ---------------------------------------------------------------------------

function introSeen() {
  try { return sessionStorage.getItem(INTRO_KEY) === "1"; } catch { return false; }
}

function openIntroIfNeeded() {
  if (introSeen() || root.classList.contains("boot-failed")) {
    el.intro.hidden = true;
    state.introOpen = false;
    return;
  }
  state.introOpen = true;
  el.intro.hidden = false;
  el.introEnter.focus({ preventScroll: true });
}

function closeIntro() {
  if (!state.introOpen) return;
  state.introOpen = false;
  try { sessionStorage.setItem(INTRO_KEY, "1"); } catch { /* private mode */ }

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    el.intro.hidden = true;
  } else {
    el.intro.classList.add("is-leaving");
    const done = () => { el.intro.hidden = true; el.intro.classList.remove("is-leaving"); };
    el.intro.addEventListener("transitionend", done, { once: true });
    setTimeout(done, 600); // in case transitionend never fires
  }
  syncPaused();
  focusStage();
}

// The intro button and keyboard (focus trap, Esc/Enter, L) work before the films load.
el.introEnter.addEventListener("click", closeIntro);
window.addEventListener("keydown", onKeyDown);
if (!introSeen() && !root.classList.contains("boot-failed")) {
  state.introOpen = true;
  el.introEnter.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Panels: index + list view (mutually exclusive)
// ---------------------------------------------------------------------------

const panels = {
  index: { node: () => el.index, button: () => el.indexBtn },
  list: { node: () => el.list, button: () => el.listBtn },
};

function setPanelDom(name, open) {
  const node = panels[name].node();
  node.classList.toggle("is-open", open);
  node.toggleAttribute("inert", !open);
  panels[name].button().setAttribute("aria-expanded", String(open));
}

function openPanel(name, { focus } = {}) {
  if (!state.ready) {
    // Films still loading: remember a list request, ignore the index.
    if (name === "list") state.pendingList = true;
    return;
  }
  if (!state.tunnel && name === "index") return; // no tunnel to fly
  if (state.introOpen) closeIntro();
  if (state.panel === name) {
    if (focus) focus.focus({ preventScroll: true });
    return;
  }
  if (state.panel) setPanelDom(state.panel, false);
  else state.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  state.panel = name;
  setPanelDom(name, true);
  el.scrim.classList.add("is-visible");
  hideTooltip();
  syncPaused();

  const target =
    focus ||
    (name === "index" ? el.filter : el.list.querySelector(".panel-close"));
  // focus after the panel becomes visible (visibility flips synchronously via the class)
  target?.focus({ preventScroll: true });
}

function closePanel({ restoreFocus = true } = {}) {
  if (!state.panel) return;
  if (!state.tunnel && state.panel === "list") return; // the list is the fallback page
  const closing = state.panel;
  setPanelDom(closing, false);
  state.panel = null;
  el.scrim.classList.remove("is-visible");
  syncPaused();

  if (restoreFocus) {
    const back = state.returnFocus;
    state.returnFocus = null;
    if (back && back.isConnected && back !== document.body && !back.closest("[inert]")) {
      back.focus({ preventScroll: true });
    } else {
      focusStage();
    }
  } else {
    state.returnFocus = null;
  }
}

function togglePanel(name) {
  if (!state.ready) {
    if (name === "list") state.pendingList = !state.pendingList;
    return;
  }
  if (state.panel === name) closePanel();
  else openPanel(name);
}

el.indexBtn.addEventListener("click", () => togglePanel("index"));
el.listBtn.addEventListener("click", () => togglePanel("list"));
el.scrim.addEventListener("click", () => closePanel());
document.querySelectorAll('[data-action="close-index"], [data-action="close-list"]').forEach((btn) =>
  btn.addEventListener("click", () => closePanel())
);
el.index.querySelector('.index-foot [data-action="list"]').addEventListener("click", () => openPanel("list"));

// Focus trap-lite: Tab / Shift+Tab wrap inside the open panel or intro.
function trapTab(e) {
  const container = state.introOpen ? el.intro : state.panel ? panels[state.panel].node() : null;
  if (!container) return;
  const items = focusables(container);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!container.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

// ---------------------------------------------------------------------------
// Index panel
// ---------------------------------------------------------------------------

function buildIndex(films) {
  const rows = films.map((film, i) =>
    h(
      "li",
      {},
      h(
        "button",
        {
          type: "button",
          class: "index-row",
          dataset: { filmId: film.id },
          style: { "--accent": accentOf(film) },
          "aria-label": `${titleOf(film)}${film.year ? `, ${film.year}` : ""}${film.role ? `, ${film.role}` : ""}. Fly to this film.`,
        },
        h("span", { class: "index-row-num", "aria-hidden": "true", text: pad2(i + 1) }),
        h(
          "span",
          { class: "index-row-main" },
          h("span", { class: "index-row-title", text: titleOf(film) }),
          film.role ? h("span", { class: "index-row-role", text: film.role }) : null
        ),
        h("span", { class: "index-row-year", text: film.year ?? "" })
      )
    )
  );
  el.indexList.replaceChildren(...rows);
  el.indexCount.textContent = `${films.length} ${films.length === 1 ? "film" : "films"}`;

  if (state.nearestId) {
    el.indexList
      .querySelector(`[data-film-id="${CSS.escape(state.nearestId)}"]`)
      ?.setAttribute("aria-current", "true");
  }
}

function visibleRows() {
  return [...el.indexList.querySelectorAll("li:not([hidden]) .index-row")];
}

function applyFilter() {
  const query = el.filter.value.trim().toLowerCase();
  let shown = 0;
  for (const li of el.indexList.children) {
    const film = state.byId.get(li.firstElementChild.dataset.filmId);
    const haystack = [film.title, film.year, film.role].filter(Boolean).join(" ").toLowerCase();
    const match = !query || haystack.includes(query);
    li.hidden = !match;
    if (match) shown++;
  }
  el.indexEmpty.hidden = shown > 0;
  el.indexCount.textContent = query
    ? `${shown} of ${state.films.length} films`
    : `${state.films.length} ${state.films.length === 1 ? "film" : "films"}`;
}

function flyTo(id) {
  if (!state.tunnel || !state.byId.has(id)) return;
  closePanel({ restoreFocus: false });
  if (el.filter.value) {
    el.filter.value = "";
    applyFilter();
  }
  focusStage();
  state.tunnel.flyToFilm(id);
}

el.filter.addEventListener("input", applyFilter);
el.filter.addEventListener("keydown", (e) => {
  if (isComposing(e)) return;
  if (e.key === "Enter") {
    if (e.repeat) return;
    const first = visibleRows()[0];
    if (first) {
      e.preventDefault();
      flyTo(first.dataset.filmId);
    }
  } else if (e.key === "ArrowDown") {
    const first = visibleRows()[0];
    if (first) {
      e.preventDefault();
      first.focus();
    }
  }
});

el.indexList.addEventListener("click", (e) => {
  const row = e.target.closest(".index-row");
  if (row) flyTo(row.dataset.filmId);
});

// Arrow keys move between rows; ArrowUp from the first row returns to the filter.
el.indexList.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
  const rows = visibleRows();
  const i = rows.indexOf(document.activeElement);
  if (i === -1) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.key === "Home") rows[0].focus();
  else if (e.key === "End") rows[rows.length - 1].focus();
  else if (e.key === "ArrowDown") rows[Math.min(rows.length - 1, i + 1)].focus();
  else if (i === 0) el.filter.focus();
  else rows[i - 1].focus();
});

// ---------------------------------------------------------------------------
// List view
// ---------------------------------------------------------------------------

function posterFor(film) {
  if (film.poster) {
    return h(
      "div",
      { class: "list-card-poster" },
      h("img", {
        src: film.poster,
        alt: "",
        loading: "lazy",
        decoding: "async",
        width: "376",
        height: "470",
      })
    );
  }
  return h(
    "div",
    { class: "list-card-poster card-poster--title", "aria-hidden": "true" },
    h("span", { class: "card-title-art", text: titleOf(film) })
  );
}

function buildList(films) {
  const items = films.map((film) => {
    const url = safeFilmUrl(film);
    const linked = url !== null;
    const body = h(
      "div",
      { class: "list-card-body" },
      h(
        "h3",
        { class: "list-card-title" },
        titleOf(film),
        linked ? h("span", { class: "ext", "aria-hidden": "true", text: "↗" }) : null
      ),
      metaOf(film) ? h("p", { class: "list-card-meta", text: metaOf(film) }) : null,
      film.blurb ? h("p", { class: "list-card-blurb", text: film.blurb }) : null
    );
    const card = linked
      ? h(
          "a",
          {
            class: "list-card",
            href: url,
            target: "_blank",
            rel: "noopener",
            style: { "--accent": accentOf(film) },
            "aria-label": `${titleOf(film)}${film.year ? ` (${film.year})` : ""}${film.role ? `, ${film.role}` : ""} — opens in a new tab`,
          },
          posterFor(film),
          body
        )
      : h(
          "div",
          { class: "list-card list-card--pending", style: { "--accent": accentOf(film) } },
          posterFor(film),
          body
        );
    return h("li", {}, card);
  });
  el.listGrid.replaceChildren(...items);
  el.listCount.textContent = `${films.length} ${films.length === 1 ? "film" : "films"} · each opens in a new tab`;
}

// ---------------------------------------------------------------------------
// Keyboard (SPEC §9)
// ---------------------------------------------------------------------------

// One-shot keys: a held key must not re-fire them.
const ONE_SHOT = new Set(["Enter", "/", "i", "I", "l", "L", "0"]);

function onKeyDown(e) {
  if (isComposing(e)) return;
  if (e.key === "Tab") {
    trapTab(e);
    return;
  }
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;

  const key = e.key;
  if (e.repeat && ONE_SHOT.has(key)) return;

  if (key === "Escape") {
    if (state.introOpen) closeIntro();
    else if (state.panel) {
      // SPEC §9: one Esc closes the panel and drops the selection.
      const hadPanel = state.panel;
      closePanel();
      if (state.panel !== hadPanel) state.tunnel?.clearSelection();
    } else if (state.tunnel?.getSelectedId()) state.tunnel.clearSelection();
    else return;
    e.preventDefault();
    return;
  }

  // While typing in the filter, only Esc (above) is a shortcut.
  if (isTypingTarget(e.target)) return;

  // Intro: Enter dismisses it, L jumps to the list; everything else waits.
  if (state.introOpen) {
    if (key === "Enter") {
      e.preventDefault();
      closeIntro();
    } else if (key === "l" || key === "L") {
      e.preventDefault();
      openPanel("list");
    }
    return;
  }

  // Before the films load only L (remembered) does anything.
  if (!state.ready) {
    if (key === "l" || key === "L") {
      e.preventDefault();
      state.pendingList = true;
    }
    return;
  }

  switch (key) {
    case "/":
      e.preventDefault();
      openPanel("index", { focus: el.filter });
      return;
    case "i":
    case "I":
      e.preventDefault();
      togglePanel("index");
      return;
    case "l":
    case "L":
      e.preventDefault();
      togglePanel("list");
      return;
  }

  // Tunnel navigation only when no panel is covering it.
  if (state.panel || !state.tunnel) return;

  switch (key) {
    case "ArrowUp":
    case "k":
    case "K":
      e.preventDefault();
      state.tunnel.step(-1);
      return;
    case "ArrowDown":
    case "j":
    case "J":
      e.preventDefault();
      state.tunnel.step(1);
      return;
    case "0":
      e.preventDefault();
      state.tunnel.reset();
      return;
    case "Enter": {
      // let focused links/buttons do their own thing
      const active = document.activeElement;
      if (active && active !== document.body && active !== el.stage && active.matches("a, button")) return;
      e.preventDefault();
      // mid-flight: selection commits on arrival, so don't redirect the flight
      if (state.tunnel.isFlying?.()) return;
      if (state.tunnel.getSelectedId()) {
        state.tunnel.openSelected();
      } else {
        const nearest = state.tunnel.getNearestFilm();
        if (nearest) state.tunnel.flyToFilm(nearest.id);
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
  const id = filmIdFromHash();
  if (id && id !== state.tunnel.getSelectedId()) state.tunnel.flyToFilm(id);
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/** Shown when films.json can't be fetched or parsed. */
export function showLoadError(error) {
  root.classList.add("boot-failed");
  state.introOpen = false;
  state.pendingList = false;
  el.intro.hidden = true;
  if (location.protocol !== "file:" && el.statusBody) {
    el.statusBody.textContent =
      "The film list (data/films.json) didn’t load" +
      (error?.message ? ` — ${error.message}.` : ".") +
      " If you opened this file directly, serve the folder over http instead.";
  }
  el.status.hidden = false;
  el.status.querySelector("a")?.focus({ preventScroll: true });
}

/**
 * @param {{ films: object[], data: object, tunnel: object|null }} opts
 * `tunnel` may be null if construction failed; the list view then stands in.
 */
export function initUI({ films, data, tunnel }) {
  state.films = films;
  state.byId = new Map(films.map((f) => [f.id, f]));
  state.tunnel = tunnel;

  // Footer
  if (isSafeUrl(data.shelfUrl)) el.shelfLinks.forEach((a) => (a.href = data.shelfUrl));
  if (isSafeUrl(data.contact)) {
    el.contactLink.href = data.contact;
    if (/^https?:/i.test(data.contact)) {
      el.contactLink.target = "_blank";
      el.contactLink.rel = "noopener";
    }
    el.contactLink.hidden = false;
  }

  buildIndex(films);
  buildList(films);

  state.ready = true;
  const wantList = state.pendingList;
  state.pendingList = false;

  if (!tunnel) {
    // The tunnel failed to build: fall back to the plain list. Hide "Back to
    // the tunnel" first so focus lands on content, not on a vanishing button.
    el.indexBtn.hidden = true;
    state.introOpen = false;
    el.intro.hidden = true;
    el.list.querySelector(".panel-close").hidden = true;
    openPanel("list", { focus: el.listGrid.querySelector("a.list-card") || $("#film-list-title") });
    return;
  }

  // Wordmark: back to the tunnel start instead of reloading the page.
  el.wordmark.addEventListener("click", (e) => {
    e.preventDefault();
    closePanel({ restoreFocus: false });
    tunnel.clearSelection();
    tunnel.reset();
    focusStage();
  });

  // Seed the readout if the tunnel didn't report yet.
  if (!state.nearestId) {
    const nearest = tunnel.getNearestFilm?.();
    const i = nearest ? films.findIndex((f) => f.id === nearest.id) : -1;
    if (i !== -1) onNearestChange(nearest, i, films.length);
  }

  openIntroIfNeeded();
  syncPaused();
  if (wantList) openPanel("list"); // L pressed while loading (closes the intro too)

  followHash();
  window.addEventListener("hashchange", followHash);

  // Hide the tooltip when the pointer leaves the stage for the chrome.
  el.stage.addEventListener("pointerleave", hideTooltip);
}
