import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const design = read("DESIGN.md");
const index = read("views/index.html");
const login = read("views/login.html");

test("image inspector backdrop matches the Create Project dialog blur", () => {
  const projectBackdrops = Array.from(css.matchAll(/\.app-dialog::backdrop\s*\{([^}]*)\}/g), (match) => match[1]);
  const inspectorBackdrops = Array.from(css.matchAll(/\.inspector-dialog::backdrop\s*\{([^}]*)\}/g), (match) => match[1]);
  assert.ok(projectBackdrops.some((styles) => /backdrop-filter:\s*blur\(2px\)/.test(styles)));
  assert.ok(inspectorBackdrops.some((styles) => /backdrop-filter:\s*blur\(2px\)/.test(styles)));
});

test("image inspector shared morph avoids additive snapshot blending and uses calmer travel", () => {
  const group = css.match(/::view-transition-group\(inspector-shared-image\)\s*\{([^}]*)\}/)?.[1] || "";
  const snapshots = css.match(/::view-transition-old\(inspector-shared-image\),\s*::view-transition-new\(inspector-shared-image\)\s*\{([^}]*)\}/)?.[1] || "";
  assert.ok(group.includes("animation-duration: 480ms"));
  assert.ok(group.includes("animation-timing-function: cubic-bezier(0.4, 0, 0.2, 1)"));
  assert.ok(snapshots.includes("animation: none"));
  assert.ok(snapshots.includes("mix-blend-mode: normal"));
  assert.ok(css.includes("html.is-inspector-image-transitioning:not(:has(.inspector-dialog[open])) ::view-transition-old(inspector-shared-image) { z-index: 1; }"));
  assert.ok(css.includes("html.is-inspector-image-transitioning:not(:has(.inspector-dialog[open])) ::view-transition-new(inspector-shared-image) { z-index: 0; }"));
});

test("inspector metadata uses readable labels, values, and category text", () => {
  const sectionStart = css.indexOf("/* Inspector metadata readability and touch ergonomics. */");
  assert.notEqual(sectionStart, -1);
  const section = css.slice(sectionStart);
  assert.match(section, /\.inspector-header \.detail-category \{ font-size: 12px; \}/);
  assert.match(section, /\.inspector-details \.detail-list dt \{ font-size: 12px; \}/);
  assert.match(section, /\.inspector-details \.detail-list dd \{ font-size: 13px; \}/);
});

test("mobile inspector groups short facts in two columns and keeps paths full width", () => {
  const section = css.slice(css.indexOf("/* Inspector metadata readability and touch ergonomics. */"));
  const mobileStart = section.indexOf("@media (max-width: 760px)");
  const mobileEnd = section.indexOf("@media (max-width: 420px)");
  assert.ok(mobileStart >= 0 && mobileEnd > mobileStart);
  const mobile = section.slice(mobileStart, mobileEnd);
  assert.match(mobile, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(mobile, /div:nth-child\(n \+ 5\) \{ grid-column: 1 \/ -1; \}/);
  assert.match(css, /\.inspector-details \{[^}]*overflow: auto;/s); // The existing details rail remains independently scrollable.
});

test("coarse-pointer inspector actions have 44px minimum hit areas", () => {
  const section = css.slice(css.indexOf("/* Inspector metadata readability and touch ergonomics. */"));
  const coarseStart = section.indexOf("@media (pointer: coarse)");
  assert.ok(coarseStart >= 0);
  const coarse = section.slice(coarseStart);
  assert.match(coarse, /\.inspector-close \{ width: 44px; height: 44px; flex-basis: 44px; \}/);
  assert.match(coarse, /\.inspector-nav-arrow \{ width: 44px; height: 44px; \}/);
  assert.match(coarse, /\.inspector-project-picker-toggle \{ min-height: 44px; \}/);
  assert.match(coarse, /\.open-original \{ min-height: 44px; \}/);
});

test("inspector design notes and both stylesheet references match the refinement", () => {
  assert.match(design, /two-column facts grid/);
  assert.match(design, /12px metadata labels and 13px values/);
  assert.match(design, /44px minimum hit areas/);
  const appCssVersion = index.match(/\/static\/css\/app\.css\?v=([^"']+)/)?.[1] || "";
  assert.match(appCssVersion, /^\d{8}-\d+$/);
  assert.ok(login.includes("/static/css/app.css?v=" + appCssVersion));
});
