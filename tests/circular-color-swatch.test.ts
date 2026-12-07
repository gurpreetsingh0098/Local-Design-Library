import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const index = read("views/index.html");
const gallery = read("views/gallery.html");
const controller = read("client/gallery-controls.ts");
const css = read("static/css/app.css");

test("project editor keeps native single-choice radios and marks the checked swatch in place", () => {
  const start = index.indexOf('<fieldset class="project-color-options">');
  const end = index.indexOf("</fieldset>", start);
  assert.ok(start >= 0 && end > start, "project colour fieldset exists");
  const fieldset = index.slice(start, end);

  assert.match(fieldset, /<input type="radio" name="color" value="none" checked><span class="project-color-swatch-wrap">/);
  assert.match(fieldset, /<input type="radio" name="color" value="{{ color\.value }}"><span class="project-color-swatch-wrap">/);
  assert.match(fieldset, /project-color-selection-check/);
  assert.match(fieldset, /<svg class="project-color-swatch" viewBox="0 0 28 28"/);
  assert.match(fieldset, /<input id="project-editor-custom-color-mode" type="radio" name="color" value="custom">/);
  assert.match(fieldset, /data-project-color-picker name="custom_color" type="color"/);
  assert.match(fieldset, /project-color-wheel/);
});

test("Gallery colour filters show selected state on each circular swatch with count-only feedback", () => {
  const start = gallery.indexOf('<fieldset class="gallery-filter-section gallery-filter-section--colour">');
  const end = gallery.indexOf("</fieldset>", start);
  assert.ok(start >= 0 && end > start, "Gallery colour fieldset exists");
  const fieldset = gallery.slice(start, end);

  assert.match(fieldset, /<circle[^>]+fill="{{ swatch }}"/);
  assert.match(fieldset, /aria-pressed="{% if swatch in page\.filter_state\.colors %}true{% else %}false{% endif %}"/);
  assert.match(fieldset, /<span class="gallery-color-swatch-check" aria-hidden="true"><\/span>/);
  assert.match(fieldset, /role="status" aria-live="polite"><strong data-gallery-color-count>{{ page\.filter_state\.colors\.length }}<\/strong> of 5 selected/);
  assert.match(fieldset, /<input type="hidden" name="color" value="{{ color }}" data-gallery-selected-color>/);
  assert.doesNotMatch(fieldset, /data-gallery-selected-swatches|data-gallery-remove-selected-color|gallery-color-selected-list|Selected colours/);
  assert.match(fieldset, /Any selected colour/);
  assert.match(fieldset, /All selected colours/);
  assert.match(fieldset, /data-gallery-color-tolerance/);
});

test("Gallery client selection remains native-button and hidden-form state without a duplicate chip list", () => {
  assert.match(controller, /querySelectorAll<HTMLElement>\("\[data-gallery-color-swatch\]"\)/);
  assert.match(controller, /button\.setAttribute\("aria-pressed", String\(selected\.has\(value\)\)\)/);
  assert.match(controller, /const selectedInputs = \(\): HTMLInputElement\[\] =>/);
  assert.match(controller, /existing\.remove\(\);[\s\S]*?renderSelectedColors\(\);/);
  assert.match(controller, /You can select up to five colours/);
  assert.match(controller, /dataset\.gallerySelectedColor/);
  assert.match(controller, /data-gallery-remove-custom-swatch/);
  assert.doesNotMatch(controller, /data-gallery-selected-swatches|data-gallery-remove-selected-color|gallery-color-selected-list/);
  assert.match(controller, /createElementNS\(SVG_NS, "circle"\)/);
  assert.match(controller, /circle\.setAttribute\("fill", color\)/);
});

test("swatch rings, check badges, focus and coarse-pointer targets follow the Folio design contract", () => {
  assert.match(css, /\.project-color-option input\[type="radio"\]:checked \+ \.project-color-swatch-wrap \.project-color-selection-check/);
  assert.match(css, /\.gallery-color-swatch\[aria-pressed="true"\] > \.gallery-color-swatch-check/);
  assert.match(css, /box-shadow: 0 0 0 2px var\(--surface\), 0 0 0 4px var\(--accent-strong\)/);
  assert.match(css, /\.project-color-option input\[type="radio"\]:focus-visible \+ \.project-color-swatch-wrap/);
  assert.match(css, /\.gallery-color-swatch:focus-visible/);
  assert.match(css, /\.project-color-swatch-wrap \{ width: 44px; height: 44px; \}/);
  assert.match(css, /\.gallery-color-swatch,\s*\.gallery-color-custom-item \{ width: 44px; height: 44px; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.gallery-color-swatch:active[\s\S]*?transform: none;/);
  assert.doesNotMatch(css, /\.gallery-color-swatch:active\s*\{\s*transform:\s*scale/);
});
