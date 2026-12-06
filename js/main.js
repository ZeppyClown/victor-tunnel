// js/main.js — bootstrap (CONTRACT "js/ui.js + main.js", SPEC-v3).
// projects.json → createScene (WebGL) → createFlight → createPull → initUI.
// The scene API keeps the name `films` for the project list.
// The 3D modules are imported dynamically so any failure there still leaves
// the plain list view working as the page.

import { initUI, showLoadError, onChapterChange, pullCallbacks } from "./ui.js";

const DATA_URL = "data/projects.json";
const root = document.documentElement;
const loader = document.querySelector("[data-intro]");
const loadingStatus = document.querySelector("[data-loading-status]");
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

function reportProgress(percent) {
  loadingStatus.textContent = `Loading portfolio… ${percent}%`;
}

const debug = (window.__tunnelDebug ??= {});
debug.pulledFilm ??= null;

async function loadProjects() {
  let response;
  try {
    response = await fetch(DATA_URL, { cache: "no-cache" });
  } catch {
    throw new Error("the browser couldn’t reach it");
  }
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("it isn’t valid JSON");
  }
  const projects = Array.isArray(data?.projects)
    ? data.projects.filter((p) => p && typeof p.id === "string" && p.id)
    : [];
  if (!projects.length) throw new Error("it contains no projects");
  // Unique by id (the counter and index count unique projects).
  const seen = new Set();
  data.projects = projects.filter((p) => !seen.has(p.id) && seen.add(p.id));
  return data;
}

/** Probe for WebGL without letting three.js log a console error on failure. */
function webglAvailable() {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Ref-counted disable/enable so the pull and the UI overlays can both lock the flight. */
function withLock(flight) {
  let locks = 0;
  return {
    getProgress: () => flight.getProgress(),
    getChapter: () => flight.getChapter(),
    goTo: (p, opts) => flight.goTo(p, opts),
    startTour: () => flight.startTour(),
    nudge: (delta) => flight.nudge(delta),
    disable() { if (locks++ === 0) flight.disable(); },
    enable() { if (locks > 0 && --locks === 0) flight.enable(); },
    destroy: () => flight.destroy(),
  };
}

async function build3d(projects, reducedMotion, isTouch) {
  if (!webglAvailable()) return { error: "webgl" };
  let sceneApi = null;
  try {
    const [{ createScene }, { createFlight }, { createPull }] = await Promise.all([
      import("./scene.js"),
      import("./flight.js"),
      import("./pull.js"),
    ]);
    sceneApi = createScene({ canvas: document.getElementById("scene-canvas"), films: projects, reducedMotion, isTouch });
    reportProgress(15);
    await Promise.all([
      sceneApi.prepare((fraction) => reportProgress(15 + Math.round(80 * fraction))),
      document.fonts.ready,
    ]);
    reportProgress(100);
    await nextFrame();
    await nextFrame(); // give the browser a chance to paint the completed loader
    root.classList.remove("boot-loading");
    window.scrollTo({ top: 0, behavior: "instant" });
    const flight = withLock(createFlight({
      sceneApi,
      trackEl: document.getElementById("scroll-track"),
      reducedMotion,
      onChapterChange,
    }));
    const pull = createPull({ sceneApi, flight, films: projects, reducedMotion, ...pullCallbacks });
    debug.live = () => pull.liveState(); // QA: the live iframe and the rect it is laid over
    return { sceneApi, flight, pull };
  } catch (error) {
    console.warn("[tunnel] 3D view could not start; showing the list instead.", error);
    try { sceneApi?.dispose(); } catch { /* ignore */ }
    return { error: "module" };
  }
}

async function boot() {
  if (document.documentElement.classList.contains("boot-failed")) return; // file://

  let data;
  try {
    data = await loadProjects();
  } catch (error) {
    console.warn(`[projects] ${DATA_URL} failed to load: ${error.message}`);
    showLoadError(error);
    return;
  }

  const site = { owner: data.owner, contact: data.contact ?? {}, mainSite: data.mainSite ?? null };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isTouch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (location.hash.length <= 1) window.scrollTo(0, 0);

  const result = await build3d(data.projects, reducedMotion, isTouch);
  if (result.error) {
    initUI({
      films: data.projects,
      site,
      mode: "list",
      note: result.error === "webgl"
        ? "This browser can’t show the 3D tunnel, so here is the work as a list."
        : "The 3D tunnel couldn’t start, so here is the work as a list.",
    });
    return;
  }

  loader.classList.add("is-leaving");
  if (reducedMotion) loader.hidden = true;
  else window.setTimeout(() => { loader.hidden = true; }, 250);
  initUI({ films: data.projects, site, mode: "3d", reducedMotion, isTouch, ...result });
}

boot();
