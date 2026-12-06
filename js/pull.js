// js/pull.js — pull a card off the wall (SPEC §6; CONTRACT "js/pull.js").
//
// The card's mesh flies from its wall slot to a camera-locked target (from
// sceneApi.pullTarget()), grows, and renders on top of everything; the rest of
// the wall dims (sceneApi.setDim + a DOM dim whose "hole" follows the card),
// and the detail UI staggers in. Closing reverses to the exact home transform.
// Prev/next is one continuous timeline: the current card flies home while the
// next one flies out.

import * as THREE from "three";
import gsap from "gsap";

const DURATION = 1.1;
const EASE = "power3.inOut";
const SCALE = 2.4;
const OVERLAY_OPACITY = 0.45;
const STAGGER = 0.08;
const FADE = 0.2; // reduced-motion pull
const WHITE = new THREE.Color(0xffffff);

const pad2 = (n) => String(n).padStart(2, "0");

/** Absolute http(s) URL or null. */
export function safeFilmUrl(film) {
  const raw = typeof film?.url === "string" ? film.url.trim() : "";
  if (!raw) return null;
  try {
    const url = new URL(raw, location.href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function createPull({ sceneApi, flight, films, reducedMotion, onOpen = () => {}, onClose = () => {} }) {
  const { camera } = sceneApi;
  const byId = new Map(films.map((film, i) => [film.id, i]));
  const root = document.documentElement;

  const dom = {
    detail: document.querySelector("[data-detail]"),
    items: [...document.querySelectorAll("[data-detail-item]")],
    counter: document.querySelector("[data-detail-counter]"),
    title: document.querySelector("[data-detail-title]"),
    category: document.querySelector("[data-detail-category]"),
    blurb: document.querySelector("[data-detail-blurb]"),
    step: document.querySelector("[data-detail-step]"),
    tab: document.querySelector("[data-detail-tab]"),
    pending: document.querySelector("[data-detail-pending]"),
    dim: document.querySelector("[data-dim]"),
    catcher: document.querySelector("[data-dim-catcher]"),
  };

  // ---------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------

  const state = {
    phase: "closed",        // closed | opening | open | swapping | closing
    card: null,             // the card that is (or is becoming) the open one
    filmIndex: -1,
    timeline: null,
    queued: null,           // one pending action while a timeline runs
    holeCard: null,         // card whose screen rect the dim hole follows
  };
  const dim = { value: 0 };
  const lifts = new Map();  // card -> lift record
  let liftSeq = 0;

  // Camera-local target for the open card (recomputed on resize).
  const targetLocal = new THREE.Vector3();
  let targetScale = SCALE;

  // Scratch (no per-frame allocation).
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  const rect = { left: 0, top: 0, right: 0, bottom: 0, valid: false };

  // ---------------------------------------------------------------------
  // Lifting: material clones that render on top, at full brightness
  // ---------------------------------------------------------------------

  function cardBox(card) {
    const box = new THREE.Box3();
    const part = new THREE.Box3();
    for (const child of card.mesh.children) {
      if (!child.isMesh || child.material?.transparent) continue;
      if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
      child.updateMatrix();
      part.copy(child.geometry.boundingBox).applyMatrix4(child.matrix);
      box.union(part);
    }
    if (box.isEmpty()) box.set(new THREE.Vector3(-1.1, -1.4, 0), new THREE.Vector3(1.1, 1.4, 0));
    return box;
  }

  function lift(card) {
    let rec = lifts.get(card);
    if (rec) return rec;
    const base = 1000 + 10 * (++liftSeq % 1000);
    const meshes = card.mesh.children
      .filter((child) => child.isMesh && !child.material?.transparent && !Array.isArray(child.material))
      .sort((a, b) => a.position.z - b.position.z); // back plane first, face last
    const parts = meshes.map((mesh, i) => {
      const original = mesh.material;
      const clone = original.clone();
      clone.transparent = true;
      clone.depthTest = false;
      clone.depthWrite = false;
      // The face keeps its colour at full brightness while lifted (setDim may tint it).
      const restColor = original.color ? original.color.clone() : null;
      mesh.material = clone;
      const renderOrder = mesh.renderOrder;
      mesh.renderOrder = base + i;
      return { mesh, original, clone, restColor, renderOrder };
    });
    rec = { card, parts, box: cardBox(card), opacity: 1 };
    lifts.set(card, rec);
    syncLift(rec);
    return rec;
  }

  function syncLift(rec) {
    for (const part of rec.parts) {
      const { clone, original, restColor } = part;
      if (clone.map !== original.map && clone.map == null && original.map) {
        clone.map = original.map;
        clone.needsUpdate = true;
      }
      if (clone.color && restColor) clone.color.copy(clone.map ? WHITE : restColor);
      clone.opacity = rec.opacity;
    }
  }

  function drop(card) {
    const rec = lifts.get(card);
    if (!rec) return;
    lifts.delete(card);
    for (const part of rec.parts) {
      const { mesh, original, clone } = part;
      // A texture that finished loading while lifted landed on the clone.
      if (clone.map && original.map !== clone.map) {
        original.map = clone.map;
        original.needsUpdate = true;
      }
      mesh.material = original;
      mesh.renderOrder = part.renderOrder;
      clone.map = null;
      clone.dispose();
    }
    card.mesh.position.copy(card.home.position);
    card.mesh.quaternion.copy(card.home.quaternion);
    card.mesh.scale.copy(card.home.scale);
    // Re-tint the restored material for the current dim state.
    sceneApi.setDim(dim.value, state.phase === "closed" ? null : state.card);
  }

  // ---------------------------------------------------------------------
  // Target transform (camera-locked) + fit
  // ---------------------------------------------------------------------

  function computeTarget(card) {
    const target = sceneApi.pullTarget();
    camera.updateMatrixWorld();
    targetLocal.copy(target.position);
    camera.worldToLocal(targetLocal);

    const box = lifts.get(card)?.box ?? cardBox(card);
    const size = box.getSize(v).multiply(card.home.scale);
    const depth = Math.max(0.5, -targetLocal.z);
    const halfH = depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfW = halfH * camera.aspect;
    const narrow = window.innerWidth < 600;

    if (narrow) {
      // Stacked layout: card centred in the upper part, detail below.
      const topFrac = Math.min(0.14, 70 / Math.max(1, window.innerHeight));
      const maxHFrac = window.innerHeight < 700 ? 0.4 : 0.44;
      targetScale = Math.min(SCALE, (maxHFrac * 2 * halfH) / size.y, (0.84 * 2 * halfW) / size.x);
      const hFrac = (targetScale * size.y) / (2 * halfH);
      targetLocal.x = 0;
      targetLocal.y = (1 - 2 * (topFrac + hFrac / 2)) * halfH;
    } else {
      // Left of frame: keep it on screen, clear of the HUD and the detail column.
      const topFrac = Math.min(0.16, 84 / Math.max(1, window.innerHeight));
      const bottomFrac = Math.min(0.08, 32 / Math.max(1, window.innerHeight));
      const maxHFrac = Math.min(0.86, 1 - topFrac - bottomFrac);
      const xNdc = targetLocal.x / halfW;
      const room = Math.max(0.2, Math.min(xNdc + 0.96, -xNdc - 0.02));
      targetScale = Math.min(SCALE, (maxHFrac * 2 * halfH) / size.y, (room * halfW) / (size.x / 2));
      const hFrac = (targetScale * size.y) / (2 * halfH);
      const centre = Math.min(Math.max(0.5, topFrac + hFrac / 2), 1 - bottomFrac - hFrac / 2);
      targetLocal.y = (1 - 2 * centre) * halfH;
    }
  }

  function targetWorld(outPos, outQuat) {
    camera.updateMatrixWorld();
    outPos.copy(targetLocal).applyMatrix4(camera.matrixWorld);
    outQuat.copy(camera.quaternion);
  }

  function setTargetScale(card, out) {
    return out.copy(card.home.scale).multiplyScalar(targetScale);
  }

  // ---------------------------------------------------------------------
  // Screen rect of a card (for the dim hole and the detail layout)
  // ---------------------------------------------------------------------

  function projectRect(rec, matrixWorld) {
    const { min, max } = rec.box;
    let i = 0;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      corners[i++].set(x, y, z);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    rect.left = Infinity; rect.top = Infinity; rect.right = -Infinity; rect.bottom = -Infinity;
    rect.valid = true;
    for (const c of corners) {
      c.applyMatrix4(matrixWorld).project(camera);
      if (c.z < -1 || c.z > 1) { rect.valid = false; return rect; }
      const px = (c.x + 1) / 2 * w;
      const py = (1 - c.y) / 2 * h;
      if (px < rect.left) rect.left = px;
      if (px > rect.right) rect.right = px;
      if (py < rect.top) rect.top = py;
      if (py > rect.bottom) rect.bottom = py;
    }
    return rect;
  }

  const quad = Array.from({ length: 4 }, () => new THREE.Vector3());
  let lastClip = "";

  function setClip(value) {
    if (value === lastClip) return;
    lastClip = value;
    dom.dim.style.clipPath = value;
  }

  /** Cut the card's face (a convex quad on screen) out of the DOM dim. */
  function updateHole() {
    const rec = state.holeCard && lifts.get(state.holeCard);
    if (!rec) { setClip(""); return; }
    const mesh = rec.card.mesh;
    mesh.updateMatrixWorld();
    camera.updateMatrixWorld();
    const { min, max } = rec.box;
    quad[0].set(min.x, max.y, max.z);
    quad[1].set(max.x, max.y, max.z);
    quad[2].set(max.x, min.y, max.z);
    quad[3].set(min.x, min.y, max.z);
    const w = window.innerWidth;
    const h = window.innerHeight;
    let cx = 0;
    let cy = 0;
    for (const p of quad) {
      p.applyMatrix4(mesh.matrixWorld).project(camera);
      if (p.z < -1 || p.z > 1) { setClip(""); return; }
      p.set((p.x + 1) / 2 * w, (1 - p.y) / 2 * h, 0);
      cx += p.x / 4;
      cy += p.y / 4;
    }
    // Pull each corner a pixel inward so no lit seam shows at the edge.
    const pts = quad.map((p) => {
      const dx = cx - p.x;
      const dy = cy - p.y;
      const len = Math.hypot(dx, dy) || 1;
      return `${(p.x + dx / len).toFixed(1)}px ${(p.y + dy / len).toFixed(1)}px`;
    });
    setClip(`polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pts.join(", ")}, ${pts[0]})`);
  }

  /** Publish the card's final on-screen rect so CSS can lay the detail out around it. */
  function publishTargetRect(card) {
    const rec = lifts.get(card);
    if (!rec) return;
    targetWorld(v, q);
    setTargetScale(card, s);
    m.compose(v, q, s);
    const r = projectRect(rec, m);
    if (!r.valid) return;
    root.style.setProperty("--hole-right", `${Math.round(r.right)}px`);
    root.style.setProperty("--hole-bottom", `${Math.round(r.bottom)}px`);
  }

  // ---------------------------------------------------------------------
  // Motions (driven by tween onUpdate)
  // ---------------------------------------------------------------------

  function motion(card, toTarget) {
    return {
      card,
      toTarget,
      fromPos: card.mesh.position.clone(),
      fromQuat: card.mesh.quaternion.clone(),
      fromScale: card.mesh.scale.clone(),
    };
  }

  function applyMotion(mo, t) {
    const mesh = mo.card.mesh;
    if (mo.toTarget) {
      targetWorld(v, q);
      setTargetScale(mo.card, s);
    } else {
      v.copy(mo.card.home.position);
      q.copy(mo.card.home.quaternion);
      s.copy(mo.card.home.scale);
    }
    mesh.position.lerpVectors(mo.fromPos, v, t);
    mesh.quaternion.slerpQuaternions(mo.fromQuat, q, t);
    mesh.scale.lerpVectors(mo.fromScale, s, t);
  }

  function tweenMotion(tl, mo, at, duration = DURATION) {
    const p = { t: 0 };
    tl.to(p, {
      t: 1,
      duration,
      ease: EASE,
      onUpdate: () => applyMotion(mo, p.t),
    }, at);
  }

  // Per-frame: keep lifted materials in sync, lock the open card to the camera
  // (parallax eases the camera even while the scroll is disabled), move the hole.
  function frame() {
    if (!lifts.size) return;
    for (const rec of lifts.values()) syncLift(rec);
    if (state.phase === "open" && state.card) {
      targetWorld(v, q);
      state.card.mesh.position.copy(v);
      state.card.mesh.quaternion.copy(q);
      setTargetScale(state.card, state.card.mesh.scale);
    }
    updateHole();
  }
  sceneApi.onFrame(frame);

  // ---------------------------------------------------------------------
  // Detail DOM
  // ---------------------------------------------------------------------

  function fillDetail(index) {
    const film = films[index];
    const total = films.length;
    dom.counter.textContent = `${pad2(index + 1)} / ${pad2(total)}`;
    dom.counter.setAttribute("aria-label", `Film ${index + 1} of ${total}`);
    dom.title.textContent = film.title || "Untitled";
    dom.category.textContent = [film.category || "Film", film.year].filter((x) => x != null && x !== "").join(" · ");
    dom.blurb.textContent = film.blurb || "";
    dom.blurb.hidden = !film.blurb;
    const url = safeFilmUrl(film);
    dom.step.hidden = dom.tab.hidden = !url;
    dom.pending.hidden = !!url;
    if (url) {
      dom.step.href = url;
      dom.tab.href = url;
      dom.tab.setAttribute("aria-label", `Open ${film.title || "this film"} in a new tab`);
    } else {
      dom.step.removeAttribute("href");
      dom.tab.removeAttribute("href");
    }
    dom.detail.style.setProperty("--film-accent", film.accent || "#d9a441");
  }

  const narrow = () => window.innerWidth < 600;

  function itemsIn(tl, at) {
    if (reducedMotion) {
      tl.fromTo(dom.items, { autoAlpha: 0 }, { autoAlpha: 1, duration: FADE, ease: "none", immediateRender: false }, at);
    } else {
      const from = narrow() ? { autoAlpha: 0, y: 18, x: 0 } : { autoAlpha: 0, x: 28, y: 0 };
      tl.fromTo(dom.items, from, {
        autoAlpha: 1, x: 0, y: 0, duration: 0.6, stagger: STAGGER, ease: "power3.out", immediateRender: false,
      }, at);
    }
  }

  function itemsOut(tl, at) {
    if (reducedMotion) {
      tl.to(dom.items, { autoAlpha: 0, duration: FADE, ease: "none" }, at);
    } else {
      tl.to(dom.items, {
        autoAlpha: 0, x: narrow() ? 0 : 14, y: narrow() ? 8 : 0, duration: 0.24, stagger: 0.03, ease: "power2.in",
      }, at);
    }
  }

  // ---------------------------------------------------------------------
  // Timelines
  // ---------------------------------------------------------------------

  function run(tl, onDone) {
    state.timeline = tl;
    tl.eventCallback("onComplete", () => {
      state.timeline = null;
      onDone?.();
      const next = state.queued;
      state.queued = null;
      next?.();
    });
    tl.play(0);
  }

  function busy() {
    return state.phase === "opening" || state.phase === "swapping" || state.phase === "closing";
  }

  function whenIdle(action) {
    if (busy()) state.queued = action;
    else action();
  }

  function open(card) {
    const index = byId.get(card.film.id);
    if (index === undefined) return;
    state.phase = "opening";
    state.card = card;
    state.filmIndex = index;
    state.holeCard = card;

    flight.disable();
    sceneApi.setParallaxEnabled(false);
    sceneApi.setHovered(null);
    sceneApi.ensureTexture(card);
    sceneApi.setDim(dim.value, card);
    const rec = lift(card);
    computeTarget(card);
    publishTargetRect(card);

    fillDetail(index);
    gsap.set(dom.items, { autoAlpha: 0 });
    dom.detail.hidden = false;
    dom.dim.classList.add("is-active");
    dom.catcher.classList.add("is-active");
    root.classList.add("is-pulled");
    window.__tunnelDebug && (window.__tunnelDebug.pulledFilm = card.film.id);
    onOpen(card.film, index);

    targetWorld(v, q);
    sceneApi.figureLookAt(v.clone());

    const tl = gsap.timeline({ paused: true });
    const dimTo = (value, duration, ease) =>
      tl.to(dim, { value, duration, ease, onUpdate: () => sceneApi.setDim(dim.value, state.card) }, 0);

    if (reducedMotion) {
      applyMotion(motion(card, true), 1);
      rec.opacity = 0;
      tl.to(rec, { opacity: 1, duration: FADE, ease: "none" }, 0);
      tl.to(dom.dim, { opacity: OVERLAY_OPACITY, duration: FADE, ease: "none" }, 0);
      dimTo(1, FADE, "none");
      itemsIn(tl, 0);
    } else {
      tweenMotion(tl, motion(card, true), 0);
      tl.to(dom.dim, { opacity: OVERLAY_OPACITY, duration: DURATION, ease: EASE }, 0);
      dimTo(1, DURATION, EASE);
      itemsIn(tl, DURATION * 0.55);
    }

    focusDetail();
    run(tl, () => { state.phase = "open"; });
  }

  function swap(nextCard, direction = 1) {
    const prevCard = state.card;
    const index = byId.get(nextCard.film.id);
    if (!prevCard || index === undefined || nextCard === prevCard) return;
    state.phase = "swapping";
    state.card = nextCard;
    state.filmIndex = index;
    state.holeCard = nextCard;

    sceneApi.ensureTexture(nextCard);
    sceneApi.setDim(1, nextCard);           // next card undims; the lifted previous card stays bright
    const nextRec = lift(nextCard);         // lifted later → renders above the previous card
    computeTarget(nextCard);
    publishTargetRect(nextCard);
    window.__tunnelDebug && (window.__tunnelDebug.pulledFilm = nextCard.film.id);
    onOpen(nextCard.film, index);
    targetWorld(v, q);
    sceneApi.figureLookAt(v.clone());

    const tl = gsap.timeline({ paused: true });
    const back = motion(prevCard, false);
    const out = motion(nextCard, true);
    const prevRec = lifts.get(prevCard);

    if (reducedMotion) {
      applyMotion(out, 1);
      nextRec.opacity = 0;
      tl.to(prevRec, { opacity: 0, duration: FADE, ease: "none" }, 0);
      tl.to(nextRec, { opacity: 1, duration: FADE, ease: "none" }, 0);
      itemsOut(tl, 0);
      tl.call(() => fillDetail(index), null, FADE);
      tl.fromTo(dom.items, { autoAlpha: 0 }, { autoAlpha: 1, duration: FADE, ease: "none", immediateRender: false }, FADE);
    } else {
      tweenMotion(tl, back, 0);
      tweenMotion(tl, out, 0.12);
      itemsOut(tl, 0);
      tl.call(() => fillDetail(index), null, 0.34);
      itemsIn(tl, 0.12 + DURATION * 0.55);
    }
    // direction is implicit in which card is next; kept for API symmetry.
    void direction;

    run(tl, () => {
      if (prevRec) prevRec.opacity = 1;
      drop(prevCard);
      state.phase = "open";
    });
  }

  function closeNow() {
    const card = state.card;
    if (!card) return;
    state.phase = "closing";
    state.holeCard = card;
    sceneApi.figureLookAt(null);
    onClose(card.film);
    window.__tunnelDebug && (window.__tunnelDebug.pulledFilm = null);
    const rec = lifts.get(card);

    const tl = gsap.timeline({ paused: true });
    const dimTo = (value, duration, ease, at) =>
      tl.to(dim, { value, duration, ease, onUpdate: () => sceneApi.setDim(dim.value, card) }, at);

    if (reducedMotion) {
      itemsOut(tl, 0);
      tl.to(rec, { opacity: 0, duration: FADE, ease: "none" }, 0);
      tl.to(dom.dim, { opacity: 0, duration: FADE, ease: "none" }, 0);
      dimTo(0, FADE, "none", 0);
    } else {
      itemsOut(tl, 0);
      tweenMotion(tl, motion(card, false), 0.08, DURATION * 0.92);
      tl.to(dom.dim, { opacity: 0, duration: DURATION * 0.85, ease: EASE }, 0.08);
      dimTo(0, DURATION * 0.85, EASE, 0.08);
    }

    run(tl, () => {
      if (rec) rec.opacity = 1;
      state.phase = "closed";
      state.card = null;
      state.filmIndex = -1;
      state.holeCard = null;
      dim.value = 0;
      drop(card);
      sceneApi.setDim(0, null);
      dom.detail.hidden = true;
      dom.dim.classList.remove("is-active");
      dom.catcher.classList.remove("is-active");
      root.classList.remove("is-pulled");
      updateHole();
      sceneApi.setParallaxEnabled(true);
      flight.enable();
    });
  }

  function focusDetail() {
    dom.detail.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------------
  // Resize while open: re-fit and re-lock the card
  // ---------------------------------------------------------------------

  let resizeFrame = 0;
  function onResize() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (state.phase === "closed" || !state.card) return;
      computeTarget(state.card);
      publishTargetRect(state.card);
      if (state.phase === "open") frame();
    });
  }
  window.addEventListener("resize", onResize);

  // ---------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------

  function pull(card) {
    if (!card || !card.film) return;
    whenIdle(() => {
      if (state.phase === "closed") open(card);
      else if (state.card?.film.id !== card.film.id) swap(card);
    });
  }

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  async function pullFilm(filmId) {
    if (!byId.has(filmId)) return false;
    if (state.phase !== "closed" && state.phase !== "closing") {
      pull(sceneApi.nearestCardForFilm(filmId));
      return true;
    }
    if (flight.getChapter() !== 3) {
      flight.goTo(0.8, { instant: true });
      for (let i = 0; i < 90 && flight.getChapter() !== 3; i++) await nextFrame();
      if (flight.getChapter() !== 3) return false;
    }
    await nextFrame(); // let the camera settle on its resting pose
    pull(sceneApi.nearestCardForFilm(filmId));
    return true;
  }

  function step(delta) {
    whenIdle(() => {
      if (state.phase !== "open") return;
      const n = films.length;
      if (n < 2) return;
      const index = (state.filmIndex + delta + n) % n;
      const card = sceneApi.nearestCardForFilm(films[index].id);
      if (card) swap(card, delta);
    });
  }

  function close() {
    if (state.phase === "closed" || state.phase === "closing") return;
    whenIdle(() => {
      if (state.phase === "open") closeNow();
    });
  }

  /** True if (clientX, clientY) is over the open card on screen. */
  function hitsOpenCard(x, y) {
    if (!state.card || !lifts.get(state.card)) return false;
    const rec = lifts.get(state.card);
    state.card.mesh.updateMatrixWorld();
    const r = projectRect(rec, state.card.mesh.matrixWorld);
    return r.valid && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  return {
    pull,
    pullFilm,
    next: () => step(1),
    prev: () => step(-1),
    close,
    isOpen: () => state.phase !== "closed",
    isBusy: busy,
    currentFilm: () => (state.phase === "closed" || state.phase === "closing" ? null : films[state.filmIndex] ?? null),
    hitsOpenCard,
    destroy() {
      sceneApi.offFrame(frame);
      window.removeEventListener("resize", onResize);
      state.timeline?.kill();
    },
  };
}
