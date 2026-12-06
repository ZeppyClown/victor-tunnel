// js/main.js — bootstrap (CONTRACT "ui.js / main.js").
// Load films.json → build the tunnel → hand both to the UI.

import { initUI, showLoadError, tunnelCallbacks } from "./ui.js";

const FILMS_URL = "data/films.json";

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
  if (!data || !Array.isArray(data.films) || data.films.length === 0) {
    throw new Error("it contains no films");
  }
  // Drop entries without an id: they can't be deep-linked or selected.
  data.films = data.films.filter((film) => film && typeof film.id === "string" && film.id);
  if (data.films.length === 0) throw new Error("none of its films has a usable id");
  return data;
}

async function buildTunnel(films, prefersReducedMotion) {
  // Imported dynamically so a tunnel failure still leaves the list view usable.
  try {
    const { createTunnel } = await import("./tunnel.js");
    return createTunnel({
      stage: document.querySelector(".spotlight"),
      films,
      prefersReducedMotion,
      ...tunnelCallbacks,
    });
  } catch (error) {
    console.error("[tunnel] could not be built; falling back to the list view.", error);
    return null;
  }
}

async function boot() {
  let data;
  try {
    data = await loadFilms();
  } catch (error) {
    console.warn(`[films] ${FILMS_URL} failed to load: ${error.message}`);
    showLoadError(error);
    return;
  }

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tunnel = await buildTunnel(data.films, prefersReducedMotion);

  initUI({ films: data.films, data, tunnel, prefersReducedMotion });
}

boot();
