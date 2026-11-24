import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(root, "views/projects.html"), "utf8");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");

test("active empty projects offer a direct route back to the library", () => {
  assert.match(template, /class="[^"]*\\bproject-empty-action\\b[^"]*"[^>]*href="\\/"[^>]*hx-get="\\/gallery"/);
  assert.match(template, /Browse library/);
});

test("archived empty projects explain that they must be restored before adding images", () => {
  assert.match(template, /This archived project is read-only/);
  assert.match(template, /Restore it from More options to add images/);
});

test("hidden project images link directly to Settings for recovery", () => {
  assert.match(template, /href="\/settings"[^>]*hx-get="\/settings"[^>]*hx-target="#content-region"/);
  assert.match(template, /Show connected libraries in Settings/);
});

test("project image removal and suggestion actions meet touch target sizing", () => {
  assert.match(css, /@media\s*\(hover:\s*none\)\s*\{[^}]*\.project-image-remove[^}]*width:\s*44px[^}]*height:\s*44px/s);
  assert.match(css, /@media\s*\(hover:\s*none\)\s*\{[^}]*\.project-suggestion-add[^}]*min-height:\s*44px/s);
});
