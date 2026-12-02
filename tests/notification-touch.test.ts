import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");
const touchStyles = css.slice(css.lastIndexOf("@media (hover: none)"));

test("notification history and toast close controls keep a full touch target", () => {
  assert.ok(touchStyles.includes(".notification-close { width: var(--control-height-touch); height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".notification-entry, .notification-toast { grid-template-columns: 24px minmax(0, 1fr) var(--control-height-touch); }"));
});

test("notification history Clear all control meets touch target sizing", () => {
  assert.ok(touchStyles.includes(".notification-clear-all { min-height: var(--control-height-touch); }"));
});
