import gsap from "gsap";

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

const VELOCITY_LERP = 0.12;
const VELOCITY_REF = 35;
const VELOCITY_DEADZONE = 0.4;
const SQUASH_RATIO = 0.45;
const MAX_DEFORM = 0.6;
const VISIBLE_DEPTH = 3 * CONFIG.layerGap;
const EXIT_POINT = 1500;
const INITIAL_SCROLL = 750;
const ARRIVAL_TOLERANCE = 40;

const TABLET = { radiusX: 320, radiusY: 230, cardW: 150, cardH: 185 };
const MOBILE = { radiusX: 128, radiusY: 180, cardW: 132, cardH: 165 };

function positiveModulo(value, period) {
  return ((value % period) + period) % period;
}

export function calculateOverlay(z) {
  if (z > EXIT_POINT) return 1;
  if (z > 0) return z / EXIT_POINT;
  if (z > -VISIBLE_DEPTH) {
    const progress = Math.abs(z) / VISIBLE_DEPTH;
    return progress * progress;
  }
  return 1;
}

export function wrapZ(rawZ, tunnelDepth) {
  return positiveModulo(rawZ, tunnelDepth) - tunnelDepth + EXIT_POINT;
}

export function scrollForLayerAtPlane(baseZ, scroll, tunnelDepth) {
  const planeScroll = tunnelDepth - EXIT_POINT - baseZ;
  const halfDepth = tunnelDepth / 2;
  const wraps = Math.ceil((scroll - planeScroll - halfDepth) / tunnelDepth);
  return planeScroll + wraps * tunnelDepth;
}

export function safeFilmUrl(film) {
  if (typeof film?.url !== "string") return null;
  try {
    const url = new URL(film.url);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function createElement(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function createCard(film, angle, signal) {
  const card = createElement("div", "card");
  card.dataset.filmId = film.id;
  card.style.setProperty("--tilt", `${(angle * 180) / Math.PI}deg`);
  card.style.setProperty("--accent", film.accent ?? "#8b5cf6");

  const poster = createElement("div", "card-poster");
  function showTitleCard() {
    poster.classList.add("card-poster--title");
    poster.replaceChildren(createElement("span", "card-title-art", film.title));
  }
  if (film.poster) {
    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", showTitleCard, { once: true, signal });
    img.src = film.poster;
    poster.append(img);
  } else {
    showTitleCard();
  }

  const caption = createElement("div", "card-caption");
  const meta = [film.year, film.role].filter((value) => value != null).join(" · ");
  caption.append(
    createElement("span", "card-caption-title", film.title),
    createElement("span", "card-caption-meta", meta),
  );
  card.append(poster, caption, createElement("div", "card-overlay"));
  return card;
}

export function createTunnel({
  stage,
  films,
  prefersReducedMotion,
  onNearestChange,
  onProgress,
  onSelect,
  onHover,
}) {
  const totalFilms = films.length;
  const contentLayerCount = Math.ceil(totalFilms / CONFIG.cardsPerRing);
  const totalLayerCount = Math.max(contentLayerCount, 6);
  const tunnelDepth = totalLayerCount * CONFIG.layerGap;
  const filmsById = new Map(films.map((film, index) => [film.id, { film, index, cards: [] }]));

  const listeners = new AbortController();
  const { signal } = listeners;
  const tunnelEl = createElement("div", "tunnel");
  const layerData = [];
  const layerByCard = new WeakMap();
  const cardsPerLayer = totalFilms ? CONFIG.cardsPerRing : 0;

  for (let i = 0; i < totalLayerCount; i += 1) {
    const layer = {
      el: createElement("div", "layer"),
      baseZ: -i * CONFIG.layerGap,
      filmIds: [],
      cards: [],
    };

    for (let j = 0; j < cardsPerLayer; j += 1) {
      const film = films[(i * CONFIG.cardsPerRing + j) % totalFilms];
      const angle = (j / CONFIG.cardsPerRing) * Math.PI * 2 - Math.PI / 2;
      const card = createCard(film, angle, signal);
      layer.filmIds.push(film.id);
      layer.cards.push({ el: card, angle });
      layerByCard.set(card, layer);
      filmsById.get(film.id).cards.push(card);
      layer.el.append(card);
    }

    tunnelEl.append(layer.el);
    layerData.push(layer);
  }

  let resizeTimer;
  function layoutCards() {
    const { innerWidth: width, innerHeight: height } = window;
    const layout = width >= 1024 ? CONFIG : width >= 600 ? TABLET : MOBILE;
    const verticalReserve = width < 600 ? 150 : 170;
    const scale = Math.max(0, Math.min(
      1,
      (height - verticalReserve) / (2 * layout.radiusY + layout.cardH),
      (width - 16) / (2 * layout.radiusX + layout.cardW),
    ));
    const radiusX = layout.radiusX * scale;
    const radiusY = layout.radiusY * scale;
    const cardW = layout.cardW * scale;
    const cardH = layout.cardH * scale;
    tunnelEl.style.setProperty("--card-w", `${cardW}px`);
    tunnelEl.style.setProperty("--card-h", `${cardH}px`);

    for (const layer of layerData) {
      for (const { el, angle } of layer.cards) {
        el.style.left = `${Math.cos(angle) * radiusX - cardW / 2}px`;
        el.style.top = `${Math.sin(angle) * radiusY - cardH / 2}px`;
      }
    }
  }

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fullStretchBudget = Math.max(0, Math.min(MAX_DEFORM, CONFIG.speedStretch));
  let reducedMotion = prefersReducedMotion ?? motionQuery.matches;
  let stretchBudget = reducedMotion ? 0 : fullStretchBudget;

  let targetScroll = INITIAL_SCROLL;
  let currentScroll = INITIAL_SCROLL;
  let smoothedVelocity = 0;
  let nearestLayer = null;
  let atPlaneLayer = null;
  let nearestFilm = null;
  let selectedId = null;
  let selectedLayer = null;
  let pendingFlyTo = null;
  let reportedProgress = -1;
  let fps = 0;
  let paused = false;
  let touch = null;
  let hover = null;

  function reportNearest() {
    if (!nearestLayer) return;
    const { filmIds } = nearestLayer;
    const filmId = filmIds.includes(selectedId) ? selectedId : filmIds[0];
    const entry = filmsById.get(filmId);
    if (!entry || nearestFilm?.id === filmId) return;
    nearestFilm = entry.film;
    onNearestChange?.(nearestFilm, entry.index, totalFilms);
  }

  function render() {
    const speed = Math.min(1, Math.abs(smoothedVelocity) / VELOCITY_REF);
    let closestLayer = null;
    let closestDistance = Infinity;
    let closestOverlay = 1;

    for (const layer of layerData) {
      const z = wrapZ(layer.baseZ + currentScroll, tunnelDepth);
      const overlay = calculateOverlay(z);
      const proximity = Math.min(1, Math.max(0, (z + VISIBLE_DEPTH) / (VISIBLE_DEPTH + EXIT_POINT)));
      const deform = speed * stretchBudget * proximity;

      gsap.set(layer.el, {
        z,
        "--overlay": Math.min(1, Math.max(0, overlay)),
        "--stretch": 1 + deform,
        "--squash": 1 - deform * SQUASH_RATIO,
        visibility: overlay >= 1 ? "hidden" : "visible",
      });

      const distance = Math.abs(z);
      if (distance < closestDistance) {
        closestLayer = layer;
        closestDistance = distance;
        closestOverlay = overlay;
      }
    }

    // The nearest ring can enter or leave the clickable band between HUD changes.
    const nextAtPlane = closestDistance <= 400 && closestOverlay < 0.3 ? closestLayer : null;
    if (nextAtPlane !== atPlaneLayer) {
      for (const { el } of atPlaneLayer?.cards ?? []) el.classList.remove("at-plane");
      for (const { el } of nextAtPlane?.cards ?? []) el.classList.add("at-plane");
      atPlaneLayer = nextAtPlane;
      if (hover && hover.atPlane !== hover.card.classList.contains("at-plane")) reportHover();
    }

    const nearestChanged = closestLayer !== nearestLayer;
    nearestLayer = closestLayer;
    if (pendingFlyTo?.layer === closestLayer && closestDistance < ARRIVAL_TOLERANCE) {
      const { filmId, layer } = pendingFlyTo;
      pendingFlyTo = null;
      selectFilm(filmId, layer);
      reportNearest();
    } else if (nearestChanged) {
      reportNearest();
    }

    const progress = positiveModulo(currentScroll, tunnelDepth) / tunnelDepth;
    if (Math.abs(progress - reportedProgress) > 0.001) {
      reportedProgress = progress;
      onProgress?.(progress);
    }
  }

  function tick(_time, deltaTime) {
    if (deltaTime > 0) fps = 1000 / deltaTime;

    const previousScroll = currentScroll;
    currentScroll += (targetScroll - currentScroll) * CONFIG.lerp;
    smoothedVelocity += (currentScroll - previousScroll - smoothedVelocity) * VELOCITY_LERP;
    if (Math.abs(smoothedVelocity) < VELOCITY_DEADZONE) smoothedVelocity = 0;

    render();
  }

  function selectFilm(id, layer = null) {
    selectedLayer = layer;
    if (id === selectedId) return;
    const previous = filmsById.get(selectedId);
    const selected = filmsById.get(id);
    for (const card of previous?.cards ?? []) card.classList.remove("is-selected");
    for (const card of selected?.cards ?? []) card.classList.add("is-selected");
    selectedId = id;
    onSelect?.(selected?.film ?? null);
  }

  function snapToTarget() {
    currentScroll = targetScroll;
    smoothedVelocity = 0;
    render();
  }

  function startFlyTo(filmId, layer, scroll, instant = reducedMotion) {
    pendingFlyTo = { filmId, layer };
    targetScroll = scroll;
    if (instant) snapToTarget();
  }

  function cancelFlyTo() {
    if (!pendingFlyTo) return;
    pendingFlyTo = null;
    targetScroll = currentScroll;
  }

  function flyToFilm(id, { instant = reducedMotion } = {}) {
    let closestLayer;
    let closestScroll;
    let closestDelta = Infinity;
    for (const layer of layerData) {
      if (!layer.filmIds.includes(id)) continue;
      const scroll = scrollForLayerAtPlane(layer.baseZ, currentScroll, tunnelDepth);
      const delta = Math.abs(scroll - currentScroll);
      if (delta < closestDelta) {
        closestLayer = layer;
        closestScroll = scroll;
        closestDelta = delta;
      }
    }

    if (closestLayer) startFlyTo(id, closestLayer, closestScroll, instant);
  }

  function step(dir) {
    if (!nearestFilm) return;
    const { index } = filmsById.get(pendingFlyTo?.filmId ?? selectedId ?? nearestFilm.id);
    const nextIndex = positiveModulo(index + dir, totalFilms);
    flyToFilm(films[nextIndex].id);
  }

  function openFilm(film) {
    const url = safeFilmUrl(film);
    if (url) window.open(url, "_blank", "noopener");
  }

  function cardFrom(target) {
    const card = target?.closest?.(".card");
    return card && tunnelEl.contains(card) ? card : null;
  }

  function activateCard(card) {
    if (!card) return;
    const id = card.dataset.filmId;
    const layer = layerByCard.get(card);
    if (card.classList.contains("at-plane")) {
      cancelFlyTo();
      openFilm(filmsById.get(id).film);
      selectFilm(id, layer);
      reportNearest();
    } else {
      const scroll = scrollForLayerAtPlane(layer.baseZ, currentScroll, tunnelDepth);
      startFlyTo(id, layer, scroll);
    }
  }

  function updateTouch(e) {
    if (!touch.dragged) {
      const distance = Math.hypot(e.clientX - touch.startX, e.clientY - touch.startY);
      if (distance < 8) return;
      touch.dragged = true;
    }
    cancelFlyTo();
    targetScroll += -(e.clientY - touch.lastY) * CONFIG.scrollSpeed;
    touch.lastY = e.clientY;
  }

  function clearHover() {
    if (!hover) return;
    const { clientX, clientY } = hover;
    hover = null;
    onHover?.(null, { atPlane: false, clientX, clientY });
  }

  function reportHover() {
    const { card, clientX, clientY } = hover;
    const atPlane = card.classList.contains("at-plane");
    hover.atPlane = atPlane;
    onHover?.(filmsById.get(card.dataset.filmId).film, { atPlane, clientX, clientY });
  }

  function handleHover(e) {
    if (paused || e.pointerType === "touch") return;
    const card = cardFrom(e.target);
    if (!card) return;

    hover = { card, clientX: e.clientX, clientY: e.clientY };
    reportHover();
  }

  const previousTouchAction = stage.style.getPropertyValue("touch-action");
  const previousTouchActionPriority = stage.style.getPropertyPriority("touch-action");
  stage.style.setProperty("touch-action", "none");
  stage.append(tunnelEl);
  layoutCards();

  window.addEventListener("wheel", (e) => {
    if (paused) return;
    cancelFlyTo();
    targetScroll += e.deltaY * CONFIG.scrollSpeed;
  }, { passive: true, signal });

  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(layoutCards, 150);
  }, { signal });

  motionQuery.addEventListener("change", (e) => {
    reducedMotion = e.matches;
    stretchBudget = reducedMotion ? 0 : fullStretchBudget;
    if (reducedMotion && pendingFlyTo) snapToTarget();
  }, { signal });

  stage.addEventListener("click", (e) => {
    if (paused || e.pointerType === "touch" || e.sourceCapabilities?.firesTouchEvents) return;
    activateCard(cardFrom(e.target));
  }, { signal });

  stage.addEventListener("pointerdown", (e) => {
    if (paused || touch || e.pointerType !== "touch" || !e.isPrimary) return;
    cancelFlyTo();
    touch = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      startedAt: e.timeStamp,
      card: cardFrom(e.target),
      dragged: false,
    };
    stage.setPointerCapture(e.pointerId);
  }, { signal });

  stage.addEventListener("pointermove", (e) => {
    if (!paused && touch?.id === e.pointerId) updateTouch(e);
    handleHover(e);
  }, { signal });

  stage.addEventListener("pointerup", (e) => {
    if (paused || touch?.id !== e.pointerId) return;
    updateTouch(e);
    const { card, dragged, startedAt } = touch;
    touch = null;
    if (!dragged && e.timeStamp - startedAt < 300) activateCard(card);
  }, { signal });

  function cancelTouch(e) {
    if (touch?.id === e.pointerId) touch = null;
  }
  stage.addEventListener("pointercancel", cancelTouch, { signal });
  stage.addEventListener("lostpointercapture", cancelTouch, { signal });

  stage.addEventListener("pointerover", handleHover, { signal });
  stage.addEventListener("pointerout", (e) => {
    if (e.pointerType !== "touch" && !cardFrom(e.relatedTarget)) clearHover();
  }, { signal });

  const debug = {
    get fps() { return fps; },
    get currentFilm() { return nearestFilm; },
    get currentScroll() { return currentScroll; },
  };
  window.__tunnelDebug = debug;
  render();
  gsap.ticker.add(tick);

  return {
    flyToFilm,
    step,
    openSelected() {
      if (pendingFlyTo || !selectedLayer || selectedLayer !== atPlaneLayer) return;
      openFilm(filmsById.get(selectedId)?.film);
    },
    reset() {
      pendingFlyTo = null;
      targetScroll = INITIAL_SCROLL;
      if (reducedMotion) snapToTarget();
    },
    clearSelection() {
      cancelFlyTo();
      selectFilm(null);
      reportNearest();
    },
    getSelectedId: () => selectedId,
    isFlying: () => pendingFlyTo !== null,
    getNearestFilm: () => nearestFilm,
    setPaused(value) {
      paused = value;
      if (paused) {
        touch = null;
        clearHover();
      }
    },
    destroy() {
      gsap.ticker.remove(tick);
      listeners.abort();
      window.clearTimeout(resizeTimer);
      if (touch && stage.hasPointerCapture(touch.id)) stage.releasePointerCapture(touch.id);
      touch = null;
      tunnelEl.remove();
      stage.style.setProperty("touch-action", previousTouchAction, previousTouchActionPriority);
      if (window.__tunnelDebug === debug) delete window.__tunnelDebug;
    },
  };
}
