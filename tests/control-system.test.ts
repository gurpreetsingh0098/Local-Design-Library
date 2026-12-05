import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const button = read("ui/src/components/ui/button.tsx");
const input = read("ui/src/components/ui/input.tsx");
const index = read("views/index.html");
const login = read("views/login.html");
const design = read("DESIGN.md");

test("shared control tokens define standard, compact and touch sizes", () => {
  assert.ok(css.includes("--control-height: 36px;"));
  assert.ok(css.includes("--control-height-compact: 32px;"));
  assert.ok(css.includes("--control-height-touch: 44px;"));
  assert.ok(css.includes("--control-radius: var(--radius-control);"));
  assert.ok(css.includes("--control-padding-inline: 0.75rem;"));
  assert.ok(css.includes("--control-font-size: var(--font-size-ui);"));
});

test("React Button variants and sizes have matching Folio CSS", () => {
  assert.ok(button.includes('data-slot="button"'));
  assert.ok(button.includes('data-variant={variant || "default"}'));
  assert.ok(button.includes('data-size={size || "default"}'));
  for (const variant of ["default", "destructive", "outline", "secondary", "ghost", "link"]) {
    assert.ok(button.includes("folio-button--" + variant), "missing Button variant " + variant);
    assert.ok(css.includes(".folio-button--" + variant), "missing CSS for Button variant " + variant);
  }
  for (const size of ["default-size", "xs", "sm", "lg", "icon", "icon-sm"]) {
    assert.ok(button.includes("folio-button--" + size), "missing Button size " + size);
    assert.ok(css.includes(".folio-button--" + size), "missing CSS for Button size " + size);
  }
});

test("React Input delegates styling to the shared Folio input class", () => {
  assert.ok(input.includes('"folio-input"'));
  assert.ok(css.includes(".folio-input {"));
  assert.ok(css.includes(".folio-input::placeholder"));
  assert.ok(css.includes(".folio-input:focus-visible"));
  assert.ok(css.includes(".folio-input:disabled"));
  assert.ok(css.includes('.folio-input[aria-invalid="true"]'));
});

test("server-rendered actions share standard dimensions", () => {
  const actionStyles = css.slice(css.lastIndexOf("/* Server-rendered actions"));
  assert.ok(actionStyles.includes(".source-button,"));
  assert.ok(actionStyles.includes(".load-more,"));
  assert.ok(actionStyles.includes(".empty-action,"));
  assert.ok(actionStyles.includes(".open-original {"));
  assert.match(css, /\.search-form \.search-submit\s*\{[^}]*border-radius:\s*999px/s);
  assert.ok(actionStyles.includes("min-height: var(--control-height);"));
  assert.ok(actionStyles.includes(".gallery-filter-trigger {"));
  assert.ok(css.includes(".gallery-sort-trigger { min-height: var(--control-height); border-radius: var(--control-radius); }"));
});

test("intentional top-bar, touch and inspector control sizes remain explicit", () => {
  assert.ok(css.includes(".topbar .icon-button { width: 44px; height: 44px;"));
  assert.ok(css.includes(".inspector-zoom-button, .inspector-zoom-fit { position: relative; display: grid; width: 32px; height: 32px;"));
  assert.ok(css.includes(".app-dialog-actions .source-button { min-height: var(--control-height-touch); }"));
  assert.ok(css.includes(".source-add-trigger { min-height: var(--control-height-touch); }"));
  assert.ok(css.includes(".project-image-remove { width: var(--control-height-touch); height: var(--control-height-touch); }"));
  assert.ok(css.includes(".notification-close { width: var(--control-height-touch); height: var(--control-height-touch); }"));
});

test("compact category-clear and gallery-density controls keep their established footprints", () => {
  assert.ok(css.includes(".category-filter .category-filter-clear.folio-button--icon-sm {"));
  assert.ok(css.includes("min-height: 28px;"));
  assert.ok(css.includes(".gallery-density .density-button.folio-button--sm {"));
  assert.ok(css.includes("min-height: 30px;"));
  assert.ok(css.includes("height: 30px;"));
});

test("the image inspector retains its historical orthogonal 28px grid", () => {
  assert.ok(css.includes("linear-gradient(to right, color-mix(in srgb, var(--line) 38%, transparent) 1px, transparent 1px)"));
  assert.ok(css.includes("linear-gradient(to bottom, color-mix(in srgb, var(--line) 38%, transparent) 1px, transparent 1px)"));
  assert.ok(css.includes("background-size: 28px 28px;"));
});

test("app and login screens use matching cache-busted stylesheet references", () => {
  const appCssVersion = index.match(/\/static\/css\/app\.css\?v=([^"']+)/)?.[1] || "";
  assert.match(appCssVersion, /^\d{8}-\d+$/);
  assert.ok(index.includes("/static/ui/app.css?v=20261201-1"));
  assert.ok(index.includes("/static/ui/app.js?v=20261204-2"));
  assert.ok(login.includes("/static/css/app.css?v=" + appCssVersion));
});

test("design documentation describes the shared CSS control contract", () => {
  assert.ok(design.includes("React Button variants and size options map to CSS classes"));
  assert.ok(design.includes("Standard action controls use a 36px height and 8px radius"));
  assert.ok(design.includes("global search and top-bar icon actions remain 44px"));
  assert.ok(design.includes("desktop inspector zoom controls remain compact"));
});

test("native and React buttons share a restrained Animate UI-style press response", () => {
  assert.match(css, /:where\(button:not\(:disabled\)\)\s*\{\s*transition: transform var\(--motion-fast\) cubic-bezier\(0\.23, 1, 0\.32, 1\);/s);
  assert.match(css, /button:active:not\(:disabled\):not\(\.gallery-filter-backdrop\):not\(\.gallery-category-scroll-arrow\)\s*\{\s*transform: scale\(\.97\);/s);
  assert.match(css, /\.gallery-category-scroll-arrow:active:not\(:disabled\)\s*\{\s*transform: translateY\(-50%\) scale\(\.97\);/s);
  assert.match(css, /\.gallery-filter-trigger:active\s*\{\s*transform: scale\(\.97\);/s);
  assert.match(css, /\.folio-button:active:not\(:disabled\)\s*\{\s*transform: scale\(\.97\);/s);
  assert.match(css, /\.inspector-zoom-button:active:not\(:disabled\), \.inspector-zoom-fit:active:not\(:disabled\)\s*\{\s*transform: scale\(\.97\);/s);
  assert.match(css, /\.open-original:active:not\(:disabled\)\s*\{\s*transform: scale\(\.97\);/s);

  const reducedMotion = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reducedMotion, /button:active:not\(:disabled\)[\s\S]*?transform: none;/);
  assert.match(reducedMotion, /\.folio-button:active:not\(:disabled\)/);
  assert.match(reducedMotion, /\.inspector-zoom-button:active:not\(:disabled\)/);
  assert.match(reducedMotion, /\.open-original:active:not\(:disabled\)/);
  assert.match(reducedMotion, /\.gallery-color-swatch:active/);
  assert.ok(design.includes("Button press feedback uses a 0.97 scale over the 120ms fast-motion token"));
});

