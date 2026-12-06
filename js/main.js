// js/main.js — bootstrap (CONTRACT "js/ui.js + main.js").
// films.json → createScene (WebGL) → createFlight → createPull → initUI.
// The 3D modules are imported dynamically so any failure there still leaves
// the plain list view working as the page.

import { initUI, showLoadError, onChapterChange, pullCallbacks } from "./ui.js";

const FILMS_URL = "data/films.json";
const debug = (window.__tunnelDebug ??= {});
debug.pulledFilm ??= null;

async function loadFilms() {
  let response;
  try {
    response = await fetch(FILMS_URL, { cache: "no-cache" });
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
  const films = Array.isArray(data?.films)
    ? data.films.filter((film) => film && typeof film.id === "string" && film.id)
    : [];
  if (!films.length) throw new Error("it contains no films");
  // Unique by id (the counter and index count unique films).
  const seen = new Set();
  data.films = films.filter((film) => !seen.has(film.id) && seen.add(film.id));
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
    nudge: (delta) => flight.nudge(delta),
    disable() { if (locks++ === 0) flight.disable(); },
    enable() { if (locks > 0 && --locks === 0) flight.enable(); },
    destroy: () => flight.destroy(),
  };
}

async function build3d(films, reducedMotion, isTouch) {
  if (!webglAvailable()) return { error: "webgl" };
  let sceneApi = null;
  try {
    const [{ createScene }, { createFlight }, { createPull }] = await Promise.all([
      import("./scene.js"),
      import("./flight.js"),
      import("./pull.js"),
    ]);
    sceneApi = createScene({ canvas: document.getElementById("scene-canvas"), films, reducedMotion, isTouch });
    const flight = withLock(createFlight({
      sceneApi,
      trackEl: document.getElementById("scroll-track"),
      reducedMotion,
      onChapterChange,
    }));
    const pull = createPull({ sceneApi, flight, films, reducedMotion, ...pullCallbacks });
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
    data = await loadFilms();
  } catch (error) {
    console.warn(`[films] ${FILMS_URL} failed to load: ${error.message}`);
    showLoadError(error);
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isTouch = window.matchMedia("(hover: none) and (pointer: coarse)").matches;

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  if (!/^#film-/.test(location.hash)) window.scrollTo(0, 0);

  const result = await build3d(data.films, reducedMotion, isTouch);
  if (result.error) {
    initUI({
      films: data.films,
      mode: "list",
      note: result.error === "webgl"
        ? "This browser can’t show the 3D tunnel, so here are the films as a list."
        : "The 3D tunnel couldn’t start, so here are the films as a list.",
    });
    return;
  }

  initUI({ films: data.films, mode: "3d", reducedMotion, isTouch, ...result });
}

boot();
