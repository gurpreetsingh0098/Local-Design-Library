import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const index = read("views/index.html");
const gallery = read("views/gallery.html");
const projectMenu = read("views/project-actions-menu.html");
const inspector = read("views/inspector.html");
const design = read("DESIGN.md");
const login = read("views/login.html");

const motionStart = css.indexOf("/* Native Popover dropdown motion");
const motion = motionStart >= 0 ? css.slice(motionStart) : "";

test("dropdown popovers share one spring-like entrance and reverse exit", () => {
  assert.notEqual(motionStart, -1, "shared popover motion contract is missing");
  assert.match(motion, /\.project-actions-panel,\s*\.project-color-panel,\s*\.gallery-sort-options,\s*\.inspector-project-picker\[popover\],\s*\.notification-panel/);
  assert.match(motion, /opacity:\s*0;/);
  assert.match(motion, /transform:\s*scale\(\.8\);/);
  assert.match(motion, /:popover-open\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*scale\(1\);/s);
  assert.match(motion, /opacity 440ms cubic-bezier\(\.2, 1\.25, \.35, 1\)/);
  assert.match(motion, /transform 440ms cubic-bezier\(\.2, 1\.25, \.35, 1\)/);
  assert.match(motion, /@starting-style[\s\S]*?:popover-open[\s\S]*?opacity:\s*0;[\s\S]*?transform:\s*scale\(\.8\);/);
  assert.match(motion, /display 440ms allow-discrete/);
  assert.match(motion, /overlay 440ms allow-discrete/);
});

test("popover origins follow their anchors and the mobile sort fallback", () => {
  assert.match(motion, /\.project-actions-panel\s*\{[^}]*--popover-motion-origin:\s*top right;/s);
  assert.match(motion, /\.project-color-panel\s*\{[^}]*--popover-motion-origin:\s*left bottom;/s);
  assert.match(motion, /\.gallery-sort-options\s*\{[^}]*--popover-motion-origin:\s*top right;/s);
  assert.match(motion, /\.inspector-project-picker\[popover\]\s*\{[^}]*--popover-motion-origin:\s*top right;/s);
  assert.match(motion, /\.notification-panel\s*\{[^}]*--popover-motion-origin:\s*top right;/s);
  assert.match(motion, /--popover-motion-origin:\s*bottom center;/);
});

test("reduced motion keeps an opacity fade and removes popover scaling", () => {
  const reduced = motion.slice(motion.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /opacity 120ms ease-out/);
  assert.match(reduced, /transform:\s*none;/);
  assert.match(reduced, /@starting-style[\s\S]*?:popover-open[\s\S]*?opacity:\s*0;[\s\S]*?transform:\s*none;/);
});

test("native dropdown and picker semantics remain in their existing templates", () => {
  assert.match(projectMenu, /class="project-actions-panel"[^>]*popover="auto"/);
  assert.match(projectMenu, /class="project-color-panel"[^>]*popover="auto"/);
  assert.match(gallery, /class="gallery-sort-options"[^>]*popover="auto"/);
  assert.match(index, /class="notification-panel"[^>]*popover="auto"/);
  assert.match(index, /class="notification-toast-stack"[^>]*popover="manual"/);
  assert.doesNotMatch(motion, /notification-toast-stack/);
  assert.match(index, /class="inspector-project-picker"[^>]*popover="manual"/);
  assert.match(inspector, /data-inspector-project-picker-toggle/);
  assert.match(projectMenu, /data-project-sidebar-action="color"/);
  assert.match(gallery, /role="listbox"/);
  assert.match(css, /\.gallery-sort-options:popover-open \.gallery-sort-option:nth-child\(2\)\s*\{[^}]*transition-delay:\s*18ms/s);
});

test("the popover work does not replace native APIs or add an animation runtime", () => {
  assert.doesNotMatch(css.slice(css.lastIndexOf("/* Native Popover dropdown motion")), /animation:/);
  const packageJson = JSON.parse(read("package.json")) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies };
  assert.equal(dependencies["@animate-ui/react"], undefined);
  assert.equal(dependencies.motion, undefined);
  assert.equal(dependencies["@base-ui/react"], undefined);
  assert.match(index, /\/static\/css\/app\.css\?v=\d{8}-\d+/);
  assert.match(login, /\/static\/css\/app\.css\?v=\d{8}-\d+/);
  assert.ok(design.includes("Native radio selection uses a 300ms 70%-to-full surface reveal"));
});
