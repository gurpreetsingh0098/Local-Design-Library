import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const settings = readFileSync(path.join(root, "views/settings.html"), "utf8");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");
const settingsStart = css.indexOf("/* Settings uses its own section navigation");
const serverStylesStart = css.indexOf(".server-status-dot", settingsStart);
const settingsStyles = css.slice(settingsStart, serverStylesStart);
const touchStyles = css.slice(css.lastIndexOf("@media (hover: none)"));

test("Settings navigation presents Libraries and Server as the two clear destinations", () => {
  assert.ok(settings.includes('data-settings-section="folders"'));
  assert.ok(settings.includes('data-settings-section="server"'));
  assert.ok(!settings.includes("settings-section-label"), "redundant group labels should not repeat the link names");
});

test("mobile Settings uses a compact two-column destination switcher", () => {
  assert.ok(settingsStyles.includes(".settings-section-nav { position: static; grid-template-columns: repeat(2, minmax(0, 1fr)); }"));
  assert.ok(settingsStyles.includes(".settings-section-arrow { display: none; }"));
  assert.ok(settingsStyles.includes(".settings-section-link { min-height: 44px; justify-content: center; }"));
});

test("server restart actions move beneath the description on narrow screens", () => {
  assert.ok(css.includes(".server-restart-option { grid-template-columns: 42px minmax(0, 1fr); }"));
  assert.ok(css.includes(".server-restart-form { grid-column: 1 / -1; justify-items: stretch; }"));
  assert.ok(css.includes(".server-restart-button { width: 100%; justify-content: center; }"));
});

test("Settings folder and server controls have touch-sized hit areas", () => {
  assert.ok(touchStyles.includes(".settings-section-link { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".source-path-control input[data-slot=\"input\"] { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".source-row-actions .source-button { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".source-add-trigger { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".server-restart-button { min-height: var(--control-height-touch); }"));
});
