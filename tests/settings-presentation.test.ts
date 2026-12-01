import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const design = read("DESIGN.md");
const settings = read("views/settings.html");
const serverPanel = read("views/settings-panel.html");
const index = read("views/index.html");
const login = read("views/login.html");
const marker = "/* Settings presentation refinement — quiet navigation and compact system facts. */";
const refinement = css.slice(css.indexOf(marker));

test("desktop Settings uses a quiet section rail with a clear active marker", () => {
  assert.ok(refinement.includes(marker));
  assert.match(refinement, /\.settings-section-nav \{\s*gap: 4px;\s*padding: 0;\s*border: 0;\s*border-radius: 0;\s*background: transparent;/);
  assert.match(refinement, /\.settings-section-link::before \{[^}]*width: 2px;[^}]*background: transparent;/s);
  assert.match(refinement, /\.settings-section-link\.is-active::before \{ background: var\(--accent\); \}/);
  assert.match(refinement, /\.settings-section-link:hover \.settings-section-arrow,\s*\.settings-section-link\.is-active \.settings-section-arrow/);
});

test("laptop Settings compresses the section rail after the base presentation styles", () => {
  const laptopStart = css.lastIndexOf("@media (min-width: 761px) and (max-width: 1360px)");
  assert.ok(laptopStart > css.indexOf("/* Settings presentation refinement"), "laptop Settings rule must follow the general presentation rule");
  const laptopRule = css.slice(laptopStart, css.indexOf("\n}", laptopStart) + 2);
  assert.match(laptopRule, /grid-template-columns: minmax\(144px, 160px\) minmax\(0, 1fr\)/);
  assert.match(laptopRule, /gap: 12px/);
});
test("tablet Settings uses the horizontal section switcher before its content becomes constrained", () => {
  const tabletStart = css.lastIndexOf("@media (min-width: 761px) and (max-width: 900px)");
  assert.ok(tabletStart > css.indexOf("/* Settings presentation refinement"), "tablet Settings rule must follow the general presentation rule");
  const tabletRule = css.slice(tabletStart);
  assert.match(tabletRule, /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(tabletRule, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(tabletRule, /\.settings-section-arrow \{ display: none; \}/);
});

test("mobile Settings keeps its content in one column beneath the section switcher", () => {
  const mobileStart = refinement.lastIndexOf("@media (max-width: 760px)");
  const mobileEnd = refinement.indexOf("@media (max-width: 620px)", mobileStart);
  assert.ok(mobileStart >= 0 && mobileEnd > mobileStart);
  const mobile = refinement.slice(mobileStart, mobileEnd);
  assert.match(mobile, /\.settings-layout\s*\{\s*grid-template-columns: minmax\(0, 1fr\);\s*gap: 18px;/);
});

test("mobile Settings retains two clear, touch-sized section destinations", () => {
  const mobileStart = refinement.indexOf("@media (max-width: 760px)");
  const mobileEnd = refinement.indexOf("@media (max-width: 620px)");
  assert.ok(mobileStart >= 0 && mobileEnd > mobileStart);
  const mobile = refinement.slice(mobileStart, mobileEnd);
  assert.match(mobile, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(mobile, /padding: 4px;\s*border: 1px solid var\(--line\)/);
  assert.match(mobile, /min-height: 44px/);
  assert.match(mobile, /\.settings-section-arrow \{ display: none; \}/);
});

test("coarse-pointer Settings navigation retains the shared touch target height", () => {
  const touchStart = css.lastIndexOf("@media (hover: none)");
  assert.ok(touchStart >= 0);
  const touchRules = css.slice(touchStart);
  assert.match(touchRules, /\.settings-section-link \{ min-height: var\(--control-height-touch\); \}/);
  assert.ok(css.indexOf(marker) < touchStart, "the Settings override must precede the shared touch-target contract");
});

test("Server facts share one restrained surface and stack as labelled rows on narrow screens", () => {
  assert.match(refinement, /\.settings-server-facts \{[^}]*border: 1px solid var\(--line\);[^}]*border-radius: 12px;/s);
  assert.match(refinement, /\.settings-server-facts > div \{[^}]*border-right: 1px solid var\(--line\);/s);
  const narrowStart = refinement.indexOf("@media (max-width: 620px)");
  assert.ok(narrowStart >= 0);
  const narrow = refinement.slice(narrowStart);
  assert.match(narrow, /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(narrow, /grid-template-columns: minmax\(88px, \.4fr\) minmax\(0, 1fr\)/);
  assert.match(narrow, /border-bottom: 1px solid var\(--line\)/);
});

test("Settings continues to expose the existing Libraries, Server, and restart contracts", () => {
  assert.match(settings, /data-settings-section="folders"/);
  assert.match(settings, /data-settings-section="server"/);
  assert.match(serverPanel, /settings-server-facts/);
  assert.match(serverPanel, /\{\% if can_restart_server \%\}/);
  assert.match(serverPanel, /data-restart-server/);
  assert.match(serverPanel, /Restart this app from your hosting control panel/);
  assert.match(serverPanel, /Start\.bat to restart it from Settings/);
});

test("Settings design documentation and stylesheet cache keys match", () => {
  assert.match(design, /quiet and unboxed/);
  assert.match(design, /one restrained facts surface/);
  assert.match(design, /two-destination switcher/);
  assert.match(index, /\/static\/css\/app\.css\?v=20261201-\d+/);
  assert.match(login, /\/static\/css\/app\.css\?v=20261201-\d+/);
});
