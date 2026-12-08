import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const gallery = read("views/gallery.html");
const css = read("static/css/app.css");
const packageJson = read("package.json");

function filterGroup(name: string): string {
  const marker = 'name="' + name + '"';
  const position = gallery.indexOf(marker);
  assert.ok(position >= 0, "Gallery retains the " + name + " filter input");
  const start = gallery.lastIndexOf("<fieldset", position);
  const end = gallery.indexOf("</fieldset>", position);
  assert.ok(start >= 0 && end > position, name + " remains inside its original fieldset");
  return gallery.slice(start, end + "</fieldset>".length);
}

test("all Gallery checkbox groups preserve native input values and add one decorative inline indicator", () => {
  for (const name of ["file_type", "format", "source_id"]) {
    const group = filterGroup(name);
    const position = group.indexOf('name="' + name + '"');
    const rowStart = group.lastIndexOf('<label class="gallery-filter-check', position);
    const rowEnd = group.indexOf("</label>", position);
    assert.ok(rowStart >= 0 && rowEnd > position, name + " remains inside its associated label");
    const row = group.slice(rowStart, rowEnd + "</label>".length);

    assert.match(row, new RegExp('<input type="checkbox" name="' + name + '"'));
    assert.match(row, /<span class="gallery-filter-check-control">[\s\S]*?<input type="checkbox"/);
    assert.match(row, /<span class="gallery-filter-check-fill" aria-hidden="true"><\/span>/);
    assert.match(row, /<svg class="gallery-filter-check-indicator"[^>]*aria-hidden="true"/);
    assert.match(row, /gallery-filter-check-tick/);
    assert.match(row, /gallery-filter-check-dash/);
    assert.doesNotMatch(row, /role="checkbox"|aria-checked=|style=/);
  }
});

test("Gallery checkbox fill and drawn tick follow native checked and indeterminate state", () => {
  assert.match(css, /\.gallery-filter-check-control\s*\{[^}]*width:\s*16px[^}]*height:\s*16px/);
  assert.match(css, /\.gallery-filter-check-control input\[type="checkbox"\]\s*\{[^}]*appearance:\s*none/);
  assert.match(css, /\.gallery-filter-check-fill\s*\{[^}]*transform:\s*scale\(\.7\)/);
  assert.match(css, /input\[type="checkbox"\]:checked ~ \.gallery-filter-check-fill/);
  assert.match(css, /input\[type="checkbox"\]:checked ~ \.gallery-filter-check-indicator \.gallery-filter-check-tick/);
  assert.match(css, /input\[type="checkbox"\]:indeterminate ~ \.gallery-filter-check-indicator \.gallery-filter-check-dash/);
  assert.match(css, /input\[type="checkbox"\]:indeterminate ~ \.gallery-filter-check-indicator \.gallery-filter-check-tick\s*\{[^}]*opacity:\s*0/);
  assert.match(css, /\.gallery-filter-check:focus-within\s*\{[^}]*outline:\s*2px/);
  assert.match(css, /\.gallery-filter-check:has\(input:disabled\)/);
  assert.match(css, /@media \(forced-colors:\s*active\)[\s\S]*?appearance:\s*auto/);
  const reducedMotion = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reducedMotion, /\.gallery-filter-check-fill[\s\S]*?transform:\s*none/);
  assert.match(reducedMotion, /\.gallery-filter-check-indicator[\s\S]*?stroke-dashoffset/);
  assert.doesNotMatch(reducedMotion, /gallery-filter-check-fill[^}]*transition:[^}]*transform/);
  assert.match(css, /@media \(max-width: 760px\), \(pointer: coarse\)[\s\S]*?\.gallery-filter-section \.gallery-filter-check[\s\S]*?min-height:\s*44px/);
  assert.doesNotMatch(packageJson, /@animate-ui\/react|\bmotion\b/);
});

test("Gallery checkbox rows retain their quiet selected surface and shared focus target", () => {
  assert.match(css, /\.gallery-filter-check:has\(input:checked\),\s*\.gallery-filter-check:has\(input:indeterminate\)\s*\{[^}]*background:\s*var\(--accent-wash\)/);
  assert.match(css, /\.gallery-filter-check:hover\s*\{[^}]*border-color:\s*transparent;[^}]*background:\s*var\(--accent-wash\)/);
  assert.match(css, /\.gallery-filter-check:has\(input:checked\),\s*\.gallery-filter-check:has\(input:indeterminate\)\s*\{[^}]*border-color:\s*transparent/);
  assert.match(css, /\.gallery-filter-check:focus-within\s*\{[^}]*outline-offset:\s*1px/);
  assert.match(css, /\.gallery-filter-check:has\(input:disabled\)/);
});
