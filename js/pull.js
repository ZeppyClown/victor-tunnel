// js/pull.js — pull a card off the wall (SPEC §6, SPEC-v3 §6–§7; CONTRACT "js/pull.js").
//
// The card's mesh flies from its wall slot to a camera-locked target, grows,
// and renders on top of everything; the rest of the wall dims (sceneApi.setDim
// + a DOM dim whose "hole" follows the card) and the detail UI staggers in
// bottom-right. Once the card has arrived, a project with a `live` URL gets a
// sandboxed <iframe> laid exactly over the card's on-screen rectangle, so the
// card becomes the live site. Closing (or prev/next) fades the iframe out and
// removes it before the card flies back to its exact home transform.

import * as THREE from "three";
import gsap from "gsap";

const DURATION = 1.1;
const EASE = "power3.inOut";
const MAX_SCALE = 6;          // sanity cap relative to the card's home scale
const OVERLAY_OPACITY = 0.45;
const STAGGER = 0.08;
const FADE = 0.2;             // reduced-motion pull
const LIVE_OUT = 0.2;         // iframe fade-out before the card flies back
const LIVE_TIMEOUT = 15000;   // give up on a live preview that never loads (poster stays)
const LIVE_MAX_VIRTUAL = 1280;
const LIVE_ZOOM_OUT = 1.6;    // render the site wider than the card, scaled down (thumbnail feel)
const WHITE = new THREE.Color(0xffffff);

const pad2 = (n) => String(n).padStart(2, "0");

/** Absolute http(s) URL or null. */
export function safeUrl(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  try {
    const url = new URL(value, location.href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
export const safeFilmUrl = (film) => safeUrl(film?.url);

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
    links: document.querySelector("[data-detail-links]"),
    dim: document.querySelector("[data-dim]"),
    catcher: document.querySelector("[data-dim-catcher]"),
    live: document.querySelector("[data-live]"),
    liveFrame: document.querySelector("[data-live-frame]"),
    liveLabel: document.querySelector("[data-live-label]"),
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
  let targetScale = 1;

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

  const opaqueMeshes = (card) => card.mesh.children
    .filter((child) => child.isMesh && !child.material?.transparent && !Array.isArray(child.material));

  function meshBox(mesh, out) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    mesh.updateMatrix();
    return out.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrix);
  }

  /** Box of the whole card (face + dark edge) in the card group's space. */
  function cardBox(card) {
    const box = new THREE.Box3();
    const part = new THREE.Box3();
    for (const child of opaqueMeshes(card)) box.union(meshBox(child, part));
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.8, -0.5, 0), new THREE.Vector3(0.8, 0.5, 0));
    return box;
  }

  /** Box of the poster face only (the frontmost opaque mesh). */
  function faceBox(card) {
    const meshes = opaqueMeshes(card);
    if (!meshes.length) return cardBox(card);
    const face = meshes.reduce((a, b) => (b.position.z > a.position.z ? b : a));
    return meshBox(face, new THREE.Box3());
  }

  function lift(card) {
    let rec = lifts.get(card);
    if (rec) return rec;
    const base = 1000 + 10 * (++liftSeq % 1000);
    // Measure before the clones below make every part transparent.
    const box = cardBox(card);
    const face = faceBox(card);
    const meshes = opaqueMeshes(card).sort((a, b) => a.position.z - b.position.z); // back first, face last
    const parts = meshes.map((mesh, i) => {
      const original = mesh.material;
      const clone = original.clone();
      clone.transparent = true;
      clone.depthTest = false;
      clone.depthWrite = false;
      const restColor = original.color ? original.color.clone() : null;
      mesh.material = clone;
      const renderOrder = mesh.renderOrder;
      mesh.renderOrder = base + i;
      return { mesh, original, clone, restColor, renderOrder };
    });
    rec = { card, parts, box, face, opacity: 1 };
    lifts.set(card, rec);
    sceneApi.setCardLifted(card, true);
    syncLift(rec);
    return rec;
  }

  function syncLift(rec) {
    for (const part of rec.parts) {
      const { clone, original, restColor } = part;
      if (original.map && clone.map !== original.map) {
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
    sceneApi.setCardLifted(card, false);
    sceneApi.setDim(dim.value, state.phase === "closed" ? null : state.card);
  }

  // ---------------------------------------------------------------------
  // Target transform (camera-locked), fitted to a screen-space box
  // ---------------------------------------------------------------------

  const narrow = () => window.innerWidth < 600;

  /** Width of the bottom-right detail column (CSS reads --detail-w). */
  function detailWidth(w) {
    return Math.round(Math.min(460, Math.max(300, 0.34 * w)));
  }

  /**
   * Where the card's face should sit on screen (CSS px). Desktop: upper-left,
   * clear of the HUD and of the detail column bottom-right. Narrow: full width
   * near the top, the detail stacks below it.
   */
  function screenBox(aspect) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const edge = Math.min(44, Math.max(18, 0.032 * w));
    if (narrow()) {
      const top = Math.min(76, Math.max(56, 0.09 * h));
      const maxW = w - 2 * Math.max(14, edge - 4);
      const maxH = 0.36 * h;
      const width = Math.min(maxW, maxH * aspect);
      return { left: (w - width) / 2, top, width, height: width / aspect };
    }
    const short = h < 520;
    const top = short ? 52 : Math.min(96, Math.max(72, 0.1 * h));
    const bottom = short ? h - 20 : 0.8 * h;
    const left = edge;
    const right = w - edge - detailWidth(w) - Math.min(56, Math.max(24, 0.03 * w));
    const boxW = Math.max(160, Math.min(right - left, 0.62 * w));
    const boxH = Math.max(100, bottom - top);
    const width = Math.min(boxW, boxH * aspect);
    const height = width / aspect;
    // Hug the left edge's column, centred in what's left; top-biased vertically.
    const x = left + (Math.max(boxW, right - left) - width) / 2;
    const y = top + Math.max(0, boxH - height) * 0.3;
    return { left: x, top: y, width, height };
  }

  function computeTarget(card) {
    const target = sceneApi.pullTarget();
    camera.updateMatrixWorld();
    targetLocal.copy(target.position);
    camera.worldToLocal(targetLocal);
    const depth = Math.max(0.5, -targetLocal.z);
    targetLocal.z = -depth;

    const face = lifts.get(card)?.face ?? faceBox(card);
    const size = face.getSize(v).multiply(card.home.scale);
    const centre = face.getCenter(s).multiply(card.home.scale); // face offset inside the group
    const w = window.innerWidth;
    const h = window.innerHeight;
    const halfH = depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const halfW = halfH * camera.aspect;
    const pxPerUnit = h / (2 * halfH);

    const box = screenBox(size.x / Math.max(1e-6, size.y));
    targetScale = Math.min(MAX_SCALE, box.width / (size.x * pxPerUnit));
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    targetLocal.x = ((cx / w) * 2 - 1) * halfW - centre.x * targetScale;
    targetLocal.y = (1 - (cy / h) * 2) * halfH - centre.y * targetScale;
    root.style.setProperty("--detail-w", `${detailWidth(w)}px`);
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
  // Screen rects (dim hole, detail layout, live iframe)
  // ---------------------------------------------------------------------

  function projectBox(box, matrixWorld, out = rect) {
    const { min, max } = box;
    let i = 0;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      corners[i++].set(x, y, z);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    out.left = Infinity; out.top = Infinity; out.right = -Infinity; out.bottom = -Infinity;
    out.valid = true;
    for (const c of corners) {
      c.applyMatrix4(matrixWorld).project(camera);
      if (c.z < -1 || c.z > 1) { out.valid = false; return out; }
      const px = (c.x + 1) / 2 * w;
      const py = (1 - c.y) / 2 * h;
      if (px < out.left) out.left = px;
      if (px > out.right) out.right = px;
      if (py < out.top) out.top = py;
      if (py > out.bottom) out.bottom = py;
    }
    return out;
  }

  const quad = Array.from({ length: 4 }, () => new THREE.Vector3());
  let lastClip = "";

  function setClip(value) {
    if (value === lastClip) return;
    lastClip = value;
    dom.dim.style.clipPath = value;
  }

  /** Cut the card (a convex quad on screen) out of the DOM dim. */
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
    const r = projectBox(rec.box, m);
    if (!r.valid) return;
    root.style.setProperty("--hole-left", `${Math.round(r.left)}px`);
    root.style.setProperty("--hole-top", `${Math.round(r.top)}px`);
    root.style.setProperty("--hole-right", `${Math.round(r.right)}px`);
    root.style.setProperty("--hole-bottom", `${Math.round(r.bottom)}px`);
  }

  // ---------------------------------------------------------------------
  // Live preview iframe
  // ---------------------------------------------------------------------

  const live = {
    card: null,
    iframe: null,
    timer: 0,
    loaded: false,
    rect: { left: NaN, top: NaN, width: NaN, height: NaN },
    virtualW: 0,
  };
  const faceRectScratch = { left: 0, top: 0, right: 0, bottom: 0, valid: false };
  const sceneRectScratch = { left: 0, top: 0, width: 0, height: 0 }; // reused per frame (no allocation)

  /** On-screen rect of the card's face: the scene's own if it offers one, else projected here. */
  function liveRect(card) {
    const fromScene = typeof sceneApi.cardScreenRect === "function" ? sceneApi.cardScreenRect(card, sceneRectScratch) : null;
    if (fromScene && Number.isFinite(fromScene.width) && fromScene.width > 1 && fromScene.height > 1) return fromScene;
    const rec = lifts.get(card);
    if (!rec) return null;
    card.mesh.updateMatrixWorld();
    camera.updateMatrixWorld();
    const r = projectBox(rec.face, card.mesh.matrixWorld, faceRectScratch);
    if (!r.valid) return null;
    return { left: r.left, top: r.top, width: r.right - r.left, height: r.bottom - r.top };
  }

  function layoutLive(force = false) {
    if (!live.iframe || !live.card) return;
    const r = liveRect(live.card);
    if (!r) return;
    const last = live.rect;
    if (!force &&
        Math.abs(r.left - last.left) < 0.25 && Math.abs(r.top - last.top) < 0.25 &&
        Math.abs(r.width - last.width) < 0.25 && Math.abs(r.height - last.height) < 0.25) return;
    last.left = r.left; last.top = r.top; last.width = r.width; last.height = r.height;
    const el = dom.live;
    el.style.transform = `translate3d(${r.left.toFixed(2)}px, ${r.top.toFixed(2)}px, 0)`;
    el.style.width = `${r.width.toFixed(2)}px`;
    el.style.height = `${r.height.toFixed(2)}px`;
    // Render the site at a wider "virtual" viewport and scale it into the card,
    // so it reads like a website thumbnail rather than a squeezed mobile layout.
    const vw = Math.round(Math.max(r.width, Math.min(LIVE_MAX_VIRTUAL, r.width * LIVE_ZOOM_OUT)));
    const k = r.width / vw;
    if (vw !== live.virtualW) {
      live.virtualW = vw;
      live.iframe.style.width = `${vw}px`;
    }
    live.iframe.style.height = `${(r.height / k).toFixed(2)}px`;
    live.iframe.style.transform = `scale(${k.toFixed(5)})`;
  }

  function showLive(card) {
    removeLive();
    const film = card.film;
    const src = safeUrl(film.live);
    if (!src || state.card !== card || state.phase !== "open") return;
    const iframe = document.createElement("iframe");
    iframe.className = "live-iframe";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-forms");
    iframe.setAttribute("referrerpolicy", "no-referrer");
    iframe.setAttribute("loading", "lazy");
    iframe.setAttribute("title", film.title || "Project");
    live.card = card;
    live.iframe = iframe;
    live.loaded = false;
    live.virtualW = 0;
    live.rect.left = NaN;
    dom.live.classList.remove("is-loaded");
    dom.liveLabel.textContent = "Loading live preview";
    // A focused iframe swallows Esc / arrow keys. Hand focus back to the page
    // as soon as the pointer leaves the live site, so the keyboard keeps working.
    iframe.addEventListener("mouseleave", () => {
      if (document.activeElement === iframe) {
        (document.getElementById("stage") || document.body).focus({ preventScroll: true });
      }
    });
    iframe.addEventListener("load", () => {
      if (live.iframe !== iframe) return;
      live.loaded = true;
      window.clearTimeout(live.timer);
      dom.live.classList.add("is-loaded");
      dom.liveLabel.textContent = "Live preview";
    });
    live.timer = window.setTimeout(() => {
      if (live.iframe === iframe && !live.loaded) removeLive(); // poster stays
    }, LIVE_TIMEOUT);
    // src before insertion, so the only load event is the real page (not the initial about:blank).
    iframe.src = src;
    gsap.set(dom.live, { autoAlpha: 1 });
    dom.live.hidden = false;
    layoutLive(true);
    dom.liveFrame.replaceChildren(iframe);
    root.classList.add("has-live");
  }

  function removeLive() {
    window.clearTimeout(live.timer);
    live.iframe?.remove();
    live.iframe = null;
    live.card = null;
    live.loaded = false;
    dom.live.hidden = true;
    dom.live.classList.remove("is-loaded");
    gsap.set(dom.live, { clearProps: "opacity,visibility" });
    root.classList.remove("has-live");
  }

  /** Add "fade the iframe out, then remove it" to the start of a timeline; returns its duration. */
  function liveOut(tl) {
    if (!live.iframe) return 0;
    // Hand focus back to the page if it was inside the iframe.
    if (document.activeElement === live.iframe) dom.detail.focus({ preventScroll: true });
    tl.to(dom.live, { autoAlpha: 0, duration: LIVE_OUT, ease: "power1.in" }, 0);
    tl.call(removeLive, null, LIVE_OUT);
    return LIVE_OUT;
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

  // Per-frame: keep lifted materials in sync, lock the open card to the camera,
  // move the hole, and keep the live iframe on the card (only writes on change).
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
    if (live.iframe) layoutLive();
  }
  sceneApi.onFrame(frame);

  // ---------------------------------------------------------------------
  // Detail DOM
  // ---------------------------------------------------------------------

  function fillDetail(index) {
    const film = films[index];
    const total = films.length;
    dom.counter.textContent = `${pad2(index + 1)} / ${pad2(total)}`;
    dom.counter.setAttribute("aria-label", `Project ${index + 1} of ${total}`);
    dom.title.textContent = film.title || "Untitled";
    // Long titles step down a size so the block stays a few lines tall.
    const len = dom.title.textContent.length;
    dom.title.dataset.len = len > 38 ? "xlong" : len > 22 ? "long" : "short";
    dom.category.textContent = [film.category || "Project", film.year].filter((x) => x != null && x !== "").join(" · ");
    dom.blurb.textContent = film.blurb ? `“${film.blurb.replace(/^[“"]|[”"]$/g, "")}”` : "";
    dom.blurb.hidden = !film.blurb;
    const url = safeFilmUrl(film);
    dom.step.hidden = dom.tab.hidden = !url;
    dom.pending.hidden = !!url;
    if (url) {
      dom.step.href = url;
      dom.tab.href = url;
      dom.tab.setAttribute("aria-label", `Open ${film.title || "this project"} in a new tab`);
    } else {
      dom.step.removeAttribute("href");
      dom.tab.removeAttribute("href");
    }
    const links = (Array.isArray(film.links) ? film.links : [])
      .map((link) => ({ label: String(link?.label || "").trim(), url: safeUrl(link?.url) }))
      .filter((link) => link.label && link.url && link.url !== url);
    dom.links.replaceChildren(...links.map((link) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.className = "detail-extra";
      a.href = link.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = link.label;
      li.append(a);
      return li;
    }));
    dom.links.hidden = !links.length;
    const accent = /^#[0-9a-f]{3,8}$/i.test(film.accent || "") ? film.accent : "#d9a441";
    dom.detail.style.setProperty("--film-accent", accent);
  }

  function itemsIn(tl, at) {
    const items = dom.items;
    if (reducedMotion) {
      tl.fromTo(items, { autoAlpha: 0 }, { autoAlpha: 1, duration: FADE, ease: "none", immediateRender: false }, at);
    } else {
      const from = narrow() ? { autoAlpha: 0, y: 18, x: 0 } : { autoAlpha: 0, y: 22, x: 0 };
      tl.fromTo(items, from, {
        autoAlpha: 1, x: 0, y: 0, duration: 0.6, stagger: STAGGER, ease: "power3.out", immediateRender: false,
      }, at);
    }
  }

  function itemsOut(tl, at) {
    if (reducedMotion) {
      tl.to(dom.items, { autoAlpha: 0, duration: FADE, ease: "none" }, at);
    } else {
      tl.to(dom.items, { autoAlpha: 0, y: 8, duration: 0.24, stagger: 0.03, ease: "power2.in" }, at);
    }
  }

  // ---------------------------------------------------------------------
  // Timelines
  // ---------------------------------------------------------------------

  function run(tl, onDone) {
    state.timeline = tl;
    tl.eventCallback("onUpdate", sceneApi.invalidate);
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

  function arrived(card) {
    state.phase = "open";
    showLive(card);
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
    run(tl, () => arrived(card));
  }

  function swap(nextCard) {
    const prevCard = state.card;
    const index = byId.get(nextCard.film.id);
    if (!prevCard || index === undefined || nextCard === prevCard) return;
    state.phase = "swapping";
    state.card = nextCard;
    state.filmIndex = index;

    const tl = gsap.timeline({ paused: true });
    const lead = liveOut(tl); // iframe gone before anything moves

    tl.call(() => {
      state.holeCard = nextCard;
      sceneApi.ensureTexture(nextCard);
      sceneApi.setDim(1, nextCard);
      const nextRec = lift(nextCard);         // lifted later → renders above the previous card
      computeTarget(nextCard);
      publishTargetRect(nextCard);
      window.__tunnelDebug && (window.__tunnelDebug.pulledFilm = nextCard.film.id);
      onOpen(nextCard.film, index);
      targetWorld(v, q);
      sceneApi.figureLookAt(v.clone());
      if (reducedMotion) {
        applyMotion(motion(nextCard, true), 1);
        nextRec.opacity = 0;
      }
    }, null, lead);

    const prevRec = lifts.get(prevCard);
    // Motions are created lazily (at their start time) so they read the right "from" pose.
    const lazyMotion = (card, toTarget, at, duration = DURATION) => {
      let mo = null;
      const p = { t: 0 };
      tl.to(p, {
        t: 1, duration, ease: EASE,
        onStart: () => { mo = motion(card, toTarget); },
        onUpdate: () => mo && applyMotion(mo, p.t),
      }, at);
    };

    if (reducedMotion) {
      tl.to(prevRec, { opacity: 0, duration: FADE, ease: "none" }, lead);
      tl.to({}, { duration: FADE, onUpdate() { const r = lifts.get(nextCard); if (r) r.opacity = this.progress(); } }, lead);
      itemsOut(tl, 0);
      tl.call(() => fillDetail(index), null, lead + FADE);
      tl.fromTo(dom.items, { autoAlpha: 0 }, { autoAlpha: 1, duration: FADE, ease: "none", immediateRender: false }, lead + FADE);
    } else {
      lazyMotion(prevCard, false, lead);
      lazyMotion(nextCard, true, lead + 0.12);
      itemsOut(tl, 0);
      tl.call(() => fillDetail(index), null, Math.max(0.34, lead + 0.1));
      itemsIn(tl, lead + 0.12 + DURATION * 0.55);
    }

    run(tl, () => {
      if (prevRec) prevRec.opacity = 1;
      drop(prevCard);
      arrived(nextCard);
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
    const lead = liveOut(tl);
    const dimTo = (value, duration, ease, at) =>
      tl.to(dim, { value, duration, ease, onUpdate: () => sceneApi.setDim(dim.value, card) }, at);

    if (reducedMotion) {
      itemsOut(tl, 0);
      tl.to(rec, { opacity: 0, duration: FADE, ease: "none" }, lead);
      tl.to(dom.dim, { opacity: 0, duration: FADE, ease: "none" }, lead);
      dimTo(0, FADE, "none", lead);
    } else {
      itemsOut(tl, 0);
      const p = { t: 0 };
      let mo = null;
      tl.to(p, {
        t: 1, duration: DURATION * 0.92, ease: EASE,
        onStart: () => { mo = motion(card, false); },
        onUpdate: () => mo && applyMotion(mo, p.t),
      }, Math.max(0.08, lead));
      tl.to(dom.dim, { opacity: 0, duration: DURATION * 0.85, ease: EASE }, Math.max(0.08, lead));
      dimTo(0, DURATION * 0.85, EASE, Math.max(0.08, lead));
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
  // Resize while open: re-fit and re-lock the card (and the iframe)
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
      layoutLive(true);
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
      if (card) swap(card);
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
    const r = projectBox(rec.box, state.card.mesh.matrixWorld);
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
    /** Debug/QA: the live iframe and the rect it was laid over. */
    liveState: () => ({ src: live.iframe?.src ?? null, loaded: live.loaded, rect: { ...live.rect }, faceRect: live.card ? liveRect(live.card) : null }),
    destroy() {
      sceneApi.offFrame(frame);
      window.removeEventListener("resize", onResize);
      state.timeline?.kill();
      removeLive();
    },
  };
}
