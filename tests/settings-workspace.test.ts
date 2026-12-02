import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const settings = readFileSync(path.join(root, "views/settings.html"), "utf8");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");
const touchStyles = css.slice(css.lastIndexOf("@media (hover: none)"));

test("Settings has one Libraries destination rather than a redundant section switcher", () => {
  assert.doesNotMatch(settings, /settings-section-nav|data-settings-section=|\/settings\/server|>\s*Server\s*</);
  assert.match(settings, /settings-panel\.html/);
});

test("Settings content stays in a readable single column at desktop and mobile widths", () => {
  assert.match(css, /\.settings-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.doesNotMatch(css, /\.settings-section-nav|\.settings-section-link|\.settings-server-facts|\.server-restart-/);
});

test("library folder actions retain touch-sized controls", () => {
  assert.ok(touchStyles.includes(".source-path-control input[data-slot=\"input\"] { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".source-row-actions .source-button { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".source-add-trigger { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".source-add-actions .source-button { min-height: var(--control-height-touch); }"));
});
