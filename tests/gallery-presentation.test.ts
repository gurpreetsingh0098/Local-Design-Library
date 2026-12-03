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
const gallery = read("views/gallery_items.html");
const inspector = read("views/inspector.html");
const density = read("ui/src/components/density-control.tsx");

function lastRule(selector: string): string {
  const position = css.lastIndexOf(selector + " {");
  assert.ok(position >= 0, "missing CSS rule: " + selector);
  const open = css.indexOf("{", position);
  const close = css.indexOf("}", open);
  assert.ok(close > open, "unclosed CSS rule: " + selector);
  return css.slice(position, close + 1);
}

test("gallery headings use a stable product type scale", () => {
  assert.ok(css.includes(".library-header h1, .library-header h2 { font-family: var(--font-ui); font-size: 32px;"));
  assert.ok(css.includes(".library-header h1, .library-header h2 { font-size: 28px; }"));
  assert.ok(lastRule(".library-subheading").includes("font-size: 14px;"));
});

test("gallery filenames and image metadata meet the Folio minimum type size", () => {
  assert.ok(lastRule(".image-name").includes("font-size: 13px;"));
  assert.ok(lastRule(".image-type").includes("font-size: 12px;"));
  assert.ok(lastRule(".image-category").includes("font-size: 12px;"));
  assert.ok(lastRule(".image-category").includes("background: var(--accent-wash);"));
  assert.ok(design.includes("Each image card has one bottom-left category pill over the preview; do not display a filename or file-type caption as a second visual label."));
});

test("gallery cards retain image-first framing and a compact caption rhythm", () => {
  assert.ok(css.includes(".image-tile { overflow: hidden; border: 1px solid var(--line); border-radius: 13px;"));
  assert.ok(lastRule(".image-link, .image-frame").includes("border-radius: 12px;"));
  assert.ok(lastRule(".image-caption").includes("gap: 10px;"));
  assert.ok(lastRule(".image-caption").includes("padding-top: 10px;"));
  assert.ok(gallery.includes('class="image-frame"><img'));
  assert.ok(gallery.includes('class="image-caption"><span class="image-name"'));
});

test("gallery image dimensions and first-image loading priority remain unchanged", () => {
  assert.ok(gallery.includes('width="{{ image.width }}" height="{{ image.height }}"'));
  assert.ok(gallery.includes('loading="eager" fetchpriority="high"'));
  assert.ok(gallery.includes('loading="lazy"{% endif %} decoding="async"'));
});

test("gallery toolbar uses labeled density choices and an overflow-aware category rail", () => {
  const toolbar = read("views/gallery.html");
  assert.ok(toolbar.includes('class="gallery-category-rail"'));
  assert.ok(toolbar.includes('class="gallery-category-scroll"'));
  assert.ok(toolbar.includes('class="gallery-category-track"'));
  assert.ok(toolbar.includes('class="gallery-category-label">{{ category.label }}</span>'));
  assert.ok(toolbar.includes('data-category-scroll="left"'));
  assert.ok(toolbar.includes('data-category-scroll="right"'));
  assert.ok(!toolbar.includes("data-gallery-layout-option"));
  assert.ok(index.includes('/static/js/gallery-density-state.js'));
  assert.ok(!index.includes("gallery-layout-state.js"));
  assert.ok(lastRule(".gallery-category-chip").includes("border-radius: 999px;"));
  assert.ok(lastRule(".gallery-filter-trigger").includes("border-radius: 999px;"));
  assert.match(css, /\.gallery-category-rail\[data-can-scroll-end="true"\]::after/);
  const filterTriggerRules = Array.from(css.matchAll(/\.gallery-filter-trigger\s*\{([^}]*)\}/g), (match) => match[1]);
  assert.ok(filterTriggerRules.some((rule) =>
    /background: var\(--canvas\);/.test(rule) && /border: 1px solid var\(--line\);/.test(rule),
  ), "Filters has a single neutral canvas surface with the density control's border");
  assert.doesNotMatch(css, /data-gallery-layout/);
});

test("gallery cards provide separate project and original-file actions", () => {
  assert.ok(gallery.includes('data-gallery-add-to-project'));
  assert.ok(gallery.includes('data-gallery-open-original'));
  assert.ok(gallery.includes('href="{{ image.file_url }}"'));
  assert.ok(gallery.includes('aria-label="Add {{ image.file_name }} to a project"'));
  assert.ok(lastRule(".gallery-card-actions").includes("position: absolute;"));
  assert.ok(lastRule(".image-tile:focus-within .gallery-card-actions").includes("opacity: 1;"));
  assert.ok(css.includes(".gallery-card-action:focus-visible"));
  assert.ok(css.includes("@media (hover: none), (pointer: coarse) {\n  .gallery-card-actions { opacity: 1; pointer-events: auto; }"));
  assert.ok(css.includes("  .gallery-card-action { width: 44px; height: 44px; }"));
});

test("desktop Filters panel anchors to its trigger and legacy dropdown positioning excludes the panel", () => {
  assert.match(css, /\.gallery-filter-trigger \{[^}]*anchor-name: --gallery-filter-panel-anchor;/);
  assert.match(css, /@supports \(position-anchor: --gallery-filter-panel-anchor\)/);
  assert.match(css, /\.gallery-filter-disclosure--panel\[open\] \.gallery-filter-form--panel \{[^}]*position-anchor: --gallery-filter-panel-anchor;[^}]*position-area: block-end span-inline-start;[^}]*position-try-fallbacks: flip-block;/s);
  assert.ok(css.includes(".gallery-filter-form:not(.gallery-filter-form--panel) { position: absolute;"));
  assert.ok(css.includes(".gallery-filter-form:not(.gallery-filter-form--panel) { position: fixed;"));
  assert.ok(css.includes(".gallery-filter-form:not(.gallery-filter-form--panel) {\n  display: flex;"));
  assert.ok(css.includes(".gallery-filter-disclosure--panel:not([open]) > .gallery-filter-form--panel { display: none; }"));
  assert.ok(css.includes(".gallery-filter-disclosure--panel[open] > .gallery-filter-form--panel { display: flex; flex-direction: column; }"));
  assert.ok(css.includes(".gallery-filter-form--panel {\n  position: absolute; z-index: 12;"));
  assert.match(css, /max-height: min\(80dvh, calc\(100dvh - 220px\), 790px\)/);
});

test("the gallery CSS update is cache-busted on the application shell", () => {
  assert.match(index, /\/static\/css\/app\.css\?v=20261203-1/);
});


test("gallery toolbar wraps Filters below 380px rather than overflowing its action row", () => {
  assert.ok(css.includes("@media (max-width: 420px) {\n  .gallery-toolbar-actions { grid-template-columns: minmax(0, 1fr) auto; }"));
  assert.ok(css.includes(".gallery-filter-state-form {\n    grid-column: 1 / -1;"));
});


test("gallery previews render one category pill and keep filename only as accessible image text", () => {
  assert.match(gallery, /<div class="image-frame">[\s\S]*?<span class="image-category" data-slot="badge">{{ image.category }}<\/span>/);
  assert.match(gallery, /aria-label="Inspect {{ image.file_name }} · {{ image.category }}"/);
  assert.doesNotMatch(gallery, /class="image-type"|class="image-name"|class="image-caption"/);
});

test("density is an icon-led three-segment capsule with the existing persisted labels", () => {
  assert.match(density, /Roomy/);
  assert.match(density, /Balanced/);
  assert.match(density, /Compact/);
  assert.match(density, /local-design-library-density/);
  assert.match(css, /\.gallery-density\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.density-button\s*\{[^}]*border-radius:\s*50%/s);
  assert.match(css, /\.density-label\s*\{[^}]*clip-path:\s*inset\(50%\)/s);
  assert.match(css, /\.density-button\[aria-pressed="true"\]/);
});

test("the shared project picker is global and lazy rather than duplicated in inspector markup", () => {
  assert.match(index, /id="project-membership-picker"[^>]*data-inspector-project-picker[^>]*popover="manual"/);
  assert.match(inspector, /data-inspector-project-picker-toggle/);
  assert.doesNotMatch(inspector, /data-inspector-project-picker data-image-id/);
  assert.match(gallery, /data-gallery-add-to-project/);
  assert.match(gallery, /aria-controls="project-membership-picker"/);
});

test("global search is a full neutral pill with a circular submit affordance", () => {
  assert.match(css, /\.search-form\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.search-submit\s*\{[^}]*border-radius:\s*999px/s);
});
