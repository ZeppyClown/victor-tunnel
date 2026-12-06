#!/usr/bin/env node
// Regenerates the <noscript> film list in index.html from data/films.json.
// Usage (from the site root):  node scripts/build-noscript.mjs
// Re-run after adding or editing a film. Everything between the
// NOSCRIPT_FILMS:START and NOSCRIPT_FILMS:END comments is replaced.

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const htmlPath = path.join(root, "index.html");
const dataPath = path.join(root, "data", "films.json");

const START = /<!-- NOSCRIPT_FILMS:START[\s\S]*?-->/;
const END = "<!-- NOSCRIPT_FILMS:END -->";

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const isSafeUrl = (url) => typeof url === "string" && /^https?:/i.test(url.trim());

function renderFilm(film) {
  const title = film.title ? escapeHtml(film.title) : "Untitled (title to confirm)";
  const meta = [film.year, film.category].filter((v) => v != null && v !== "").map(escapeHtml).join(" · ");
  const name = isSafeUrl(film.url)
    ? `<a href="${escapeHtml(film.url)}">${title}</a>`
    : `<span>${title}</span>`;
  return [
    `        <li id="${escapeHtml(film.id)}">`,
    `          <h2>${name}</h2>`,
    meta ? `          <p class="noscript-meta">${meta}</p>` : "",
    film.blurb ? `          <p>${escapeHtml(film.blurb)}</p>` : "",
    `        </li>`,
  ]
    .filter(Boolean)
    .join("\n");
}

const html = await readFile(htmlPath, "utf8").catch(() => null);
if (html === null) {
  console.log("build-noscript: index.html not found; nothing changed (no-op)");
  process.exit(0);
}
const raw = await readFile(dataPath, "utf8");
const data = JSON.parse(raw);
const films = Array.isArray(data.films) ? data.films : [];

const startMatch = html.match(START);
const endIndex = html.indexOf(END);
if (!startMatch || endIndex === -1 || endIndex < startMatch.index) {
  console.log("build-noscript: NOSCRIPT_FILMS:START / END markers not found in index.html; nothing changed (no-op)");
  process.exit(0);
}

const block = [
  startMatch[0],
  `      <ul class="noscript-list">`,
  ...films.map(renderFilm),
  `      </ul>`,
  `      ${END}`,
].join("\n");

const next = html.slice(0, startMatch.index) + block + html.slice(endIndex + END.length);

if (next === html) {
  console.log(`build-noscript: index.html already up to date (${films.length} films)`);
} else {
  await writeFile(htmlPath, next);
  console.log(`build-noscript: wrote ${films.length} films into index.html`);
}
