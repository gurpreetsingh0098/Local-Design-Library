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
  assert.ok(design.includes("filenames at 13px and category/file-type metadata at 12px"));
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

test("desktop Filters panel anchors to its trigger and flips when the viewport is short", () => {
  assert.match(css, /\.gallery-filter-trigger \{[^}]*anchor-name: --gallery-filter-panel-anchor;/);
  assert.match(css, /@supports \(position-anchor: --gallery-filter-panel-anchor\)/);
  assert.match(css, /\.gallery-filter-form--panel \{[^}]*position-anchor: --gallery-filter-panel-anchor;[^}]*position-area: block-end span-inline-start;[^}]*position-try-fallbacks: flip-block;/s);
  assert.match(css, /max-height: min\(80dvh, calc\(100dvh - 220px\), 790px\)/);
});

test("the gallery CSS update is cache-busted on the application shell", () => {
  assert.ok(index.includes("/static/css/app.css?v=20261201-13"));
});
