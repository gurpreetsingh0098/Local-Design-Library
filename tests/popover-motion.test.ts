import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { calculatePopoverMotionOrigin } from "../client/popover-motion.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const index = read("views/index.html");
const gallery = read("views/gallery.html");
const projectMenu = read("views/project-actions-menu.html");
const inspector = read("views/inspector.html");
const design = read("DESIGN.md");
const app = read("client/app.ts");
const popoverMotion = read("client/popover-motion.ts");
const notifications = read("client/notifications.ts");
const login = read("views/login.html");

const motionStart = css.indexOf("/* Native Popover dropdown motion");
const motion = motionStart >= 0 ? css.slice(motionStart) : "";

test("dropdown popovers share one spring-like entrance and reverse exit", () => {
  assert.notEqual(motionStart, -1, "shared popover motion contract is missing");
  assert.match(motion, /\.project-actions-panel,\s*\.project-color-panel,\s*\.gallery-sort-options,\s*\.inspector-project-picker\[popover\],\s*\.account-popover,\s*\.notification-panel,\s*\.gallery-filter-form--panel/);
  assert.match(motion, /opacity:\s*0;/);
  assert.match(motion, /transform:\s*scale\(\.8\);/);
  assert.match(motion, /:popover-open,\s*\.gallery-filter-disclosure--panel\[open\] > \.gallery-filter-form--panel\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*scale\(1\);/s);
  assert.ok(css.includes("--motion-dropdown-duration: 440ms;"));
  assert.ok(css.includes("--ease-dropdown: cubic-bezier(.2, 1.25, .35, 1);"));
  assert.match(motion, /opacity var\(--motion-dropdown-duration\) var\(--ease-dropdown\)/);
  assert.match(motion, /transform var\(--motion-dropdown-duration\) var\(--ease-dropdown\)/);
  assert.match(motion, /@starting-style[\s\S]*?:popover-open[\s\S]*?opacity:\s*0;[\s\S]*?transform:\s*scale\(\.8\);/);
  assert.match(motion, /display var\(--motion-dropdown-duration\) allow-discrete/);
  assert.match(motion, /overlay var\(--motion-dropdown-duration\) allow-discrete/);
});

test("auto-popover trigger clicks retain the pre-light-dismiss open state", () => {
  assert.match(app, /pendingNativePopoverToggle/);
  assert.match(app, /nativePopoverWasOpenBeforeTriggerClick\(actionTrigger, popover, event\)/);
  assert.match(app, /nativePopoverWasOpenBeforeTriggerClick\(trigger, popup, event\)/);
  assert.match(notifications, /notificationToggleWasOpenOnPointerDown/);
  assert.match(notifications, /event\.detail > 0 && notificationToggleWasOpenOnPointerDown !== null/);
});

test("popover origins follow their actual anchor point, including flipped placements", () => {
  const below = calculatePopoverMotionOrigin(
    { left: 170, top: 20, width: 40, height: 20 },
    { left: 100, top: 45, width: 180, height: 120 },
  );
  assert.deepEqual(below, { x: 90, y: 0, fallback: "center top" });

  const above = calculatePopoverMotionOrigin(
    { left: 240, top: 150, width: 40, height: 24 },
    { left: 180, top: 30, width: 180, height: 120 },
  );
  assert.deepEqual(above, { x: 80, y: 120, fallback: "center bottom" });

  const submenu = calculatePopoverMotionOrigin(
    { left: 180, top: 110, width: 80, height: 28 },
    { left: 258, top: 70, width: 160, height: 120 },
  );
  assert.deepEqual(submenu, { x: 0, y: 54, fallback: "left center" });

  const rightFlipped = calculatePopoverMotionOrigin(
    { left: 260, top: 140, width: 40, height: 24 },
    { left: 100, top: 90, width: 140, height: 120 },
  );
  assert.deepEqual(rightFlipped, { x: 140, y: 62, fallback: "right center" });
});

test("popover animation measures the untransformed anchored box before its first frame", () => {
  assert.match(motion, /data-popover-origin-measuring/);
  assert.match(motion, /transform:\s*none\s*!important/);
  assert.match(motion, /transition:\s*none\s*!important/);
  assert.match(motion, /data-popover-origin-initializing/);
  assert.match(motion, /opacity:\s*0\s*!important/);
  assert.match(motion, /transform:\s*scale\(\.8\)\s*!important/);
  assert.match(motion, /data-popover-origin-x/);
  assert.match(motion, /data-popover-origin-y/);
  assert.match(motion, /data-popover-motion-origin="center bottom"/);
  assert.match(motion, /@supports \(transform-origin: attr\(data-popover-origin-x px\) attr\(data-popover-origin-y px\)\)/);
  assert.match(motion, /transform-origin: attr\(data-popover-origin-x px, 0px\) attr\(data-popover-origin-y px, 0px\)/);
});

test("reduced motion keeps an opacity fade and removes popover scaling", () => {
  const reduced = motion.slice(motion.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /opacity 120ms ease-out/);
  assert.match(reduced, /transform:\s*none;/);
  assert.match(reduced, /data-popover-origin-initializing[\s\S]*?transform:\s*none\s*!important/);
  assert.doesNotMatch(reduced, /data-popover-motion-restarting/);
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
  const indexCssVersion = index.match(/\/static\/css\/app\.css\?v=(\d{8}-\d+)/)?.[1] || "";
  const loginCssVersion = login.match(/\/static\/css\/app\.css\?v=(\d{8}-\d+)/)?.[1] || "";
  assert.ok(indexCssVersion, "the app stylesheet uses an explicit cache version");
  assert.equal(loginCssVersion, indexCssVersion, "the app and login screens ship the same stylesheet version");
  assert.ok(design.includes("Native radio selection uses a 300ms 70%-to-full surface reveal"));
});

test("Projects More uses a fresh application bundle after its delegated opener changes", () => {
  assert.match(index, /\/static\/js\/app\.js\?v=20261209-1/);
  assert.match(app, /showPopoverFromAnchor\(popover, actionTrigger\)/);
});

test("native Filters reopens commit one guarded frame before revealing", () => {
  assert.match(popoverMotion, /export function restartPopoverMotionFromOrigin\(panel: HTMLElement\): void/);
  const restartStart = popoverMotion.indexOf("export function restartPopoverMotionFromOrigin");
  const restartEnd = popoverMotion.indexOf("export function showPopoverFromAnchor", restartStart);
  const restart = popoverMotion.slice(restartStart, restartEnd);
  assert.match(restart, /panel\.setAttribute\("data-gallery-filter-reopening", ""\)/);
  assert.match(restart, /requestAnimationFrame\([\s\S]*?getBoundingClientRect\(\)[\s\S]*?requestAnimationFrame/);
  assert.doesNotMatch(restart, /queueMicrotask/,
    "native summary activation must finish before the guarded frame is measured");
  assert.match(app, /details\.gallery-filter-disclosure--panel > \.gallery-filter-trigger/);
  assert.match(app, /restartPopoverMotionFromOrigin\(panel\)/);
  assert.match(app, /if \(!trigger \|\| !panel \|\| initializedGalleryFilterPanels\.has\(panel\)\) return;/);
  const toggleHandler = app.slice(app.indexOf('document.addEventListener("toggle"'));
  assert.match(toggleHandler, /if \(!target\.open\) \{[\s\S]*?removeAttribute\("data-gallery-filter-reopening"\)/,
    "closing the disclosure clears a cancelled reopen frame");
  assert.doesNotMatch(toggleHandler, /restartPopoverMotionFromOrigin/,
    "the asynchronous toggle event must not restart an entrance already in flight");
  assert.match(css, /\.gallery-filter-disclosure--panel\[open\] > \.gallery-filter-form--panel\[data-gallery-filter-reopening\]\s*\{[\s\S]*?opacity:\s*0\s*!important;[\s\S]*?transform:\s*scale\(\.8\)\s*!important;[\s\S]*?transition:\s*none\s*!important;/,
    "the guarded open frame must suppress its own transition before the single reveal");
  assert.ok(css.includes(".gallery-filter-form--panel:not([data-popover-origin-initializing]):not([data-gallery-filter-reopening])"),
    "native @starting-style is excluded only while the manually committed reopen frame is active");
});

test("Filters uses the shared dropdown motion without a separate restart animation", () => {
  assert.doesNotMatch(app, /restartGalleryFilterPanelReveal|data-popover-motion-restarting/);
  assert.doesNotMatch(css, /data-popover-motion-restarting/);
  assert.match(app, /initializeGalleryFilterPanelMotion\(target\)/);
});

test("the native Filters disclosure shares measured-origin dropdown motion", () => {
  assert.match(gallery, /gallery-filter-disclosure--panel/);
  assert.match(app, /initializeGalleryFilterPanelMotion\(target\)/);
  assert.match(app, /initializePopoverMotionOriginFromAnchor\(panel, trigger\)/);
  assert.match(css, /:where\([\s\S]*?\.gallery-filter-form--panel[\s\S]*?\)\[data-popover-origin-measuring\][\s\S]*?transform:\s*none\s*!important/);
  assert.match(css, /\[data-popover-origin-initializing\]\s*\{[^}]*transform:\s*scale\(\.8\)\s*!important/);
  assert.match(css, /:where\([\s\S]*?\.gallery-filter-form--panel[\s\S]*?\)\[data-popover-motion-origin="center top"\]/);
  assert.match(css, /:where\([\s\S]*?\.gallery-filter-form--panel[\s\S]*?\)\[data-popover-origin-x\][\s\S]*?transform-origin:\s*attr\(data-popover-origin-x px/);
  assert.match(css, /\.gallery-filter-disclosure--panel\[open\] > \.gallery-filter-form--panel[\s\S]*?transform:\s*scale\(1\)/);
  assert.ok(css.includes("--motion-dropdown-duration: 440ms;"));
  assert.ok(css.includes("--ease-dropdown: cubic-bezier(.2, 1.25, .35, 1);"));
  assert.ok(css.includes("opacity var(--motion-dropdown-duration) var(--ease-dropdown)"));
  assert.ok(css.includes("transform var(--motion-dropdown-duration) var(--ease-dropdown)"));
  assert.ok(css.includes("display var(--motion-dropdown-duration) allow-discrete"));
  assert.ok(css.includes("transition-duration: var(--motion-dropdown-duration), var(--motion-dropdown-duration), var(--motion-dropdown-duration);"));
  assert.match(css, /transition-property:\s*opacity, transform, display[\s\S]*?transition-behavior:\s*allow-discrete/);
  assert.match(css, /\.gallery-filter-form--panel[\s\S]*?transition-property:\s*opacity, transform, display/);
});
