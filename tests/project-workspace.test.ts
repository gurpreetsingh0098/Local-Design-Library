import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(root, "views/projects.html"), "utf8");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");

test("active empty projects offer a direct route back to the library", () => {
  assert.ok(
    template.includes('class="source-button source-button--quiet project-empty-action" href="/" hx-get="/gallery"'),
    "active empty state should link to the gallery",
  );
  assert.ok(template.includes("Browse library"));
});

test("archived empty projects explain that they must be restored before adding images", () => {
  assert.ok(template.includes("This archived project is read-only"));
  assert.ok(template.includes("Restore it from More options to add images"));
});

test("hidden project images link directly to Settings for recovery", () => {
  assert.ok(template.includes('href="/settings" hx-get="/settings" hx-target="#content-region"'));
  assert.ok(template.includes("Show connected libraries in Settings"));
});

test("project image removal and suggestion actions meet touch target sizing", () => {
  const touchStyles = css.slice(css.lastIndexOf("@media (hover: none)"));
  assert.ok(touchStyles.includes(".project-image-remove { width: 44px; height: 44px; }"));
  assert.ok(touchStyles.includes(".project-suggestion-add { min-height: 44px; }"));
});
