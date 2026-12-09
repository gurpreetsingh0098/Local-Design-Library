import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const design = read("DESIGN.md");
const index = read("views/index.html");
const gallery = read("views/gallery_items.html");
const imageCard = read("views/macros/image-card.html");
const inspector = read("views/inspector.html");
const projects = read("src/projects/projects.ts");
const app = read("client/app.ts");
const popoverMotion = read("client/popover-motion.ts");
const density = read("ui/src/components/density-control.tsx");
const searchSubmit = read("ui/src/components/search-submit.tsx");
const galleryToolbar = read("views/gallery.html");

function lastRule(selector: string): string {
  const position = css.lastIndexOf(selector + " {");
  assert.ok(position >= 0, "missing CSS rule: " + selector);
  const open = css.indexOf("{", position);
  const close = css.indexOf("}", open);
  assert.ok(close > open, "unclosed CSS rule: " + selector);
  return css.slice(position, close + 1);
}

test("gallery headings use a stable product type scale", () => {
  assert.ok(css.includes(".library-header h1, .library-header h2 { font-family: var(--font-ui); font-size: 32px;"));
  assert.ok(css.includes(".library-header h1, .library-header h2 { font-size: 28px; }"));
  assert.ok(lastRule(".library-subheading").includes("font-size: 14px;"));
});

test("gallery cards use one bottom-left category pill without filename or file-type captions", () => {
  const category = lastRule(".image-category");
  assert.match(css, /\.image-category\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*11px;[^}]*left:\s*11px;/s);
  assert.ok(category.includes("background: var(--surface);"));
  assert.ok(category.includes("font-size: 12px;"));
  assert.ok(design.includes("one bottom-left category pill"));
  assert.ok(design.includes("do not show filename or file-type captions as secondary labels."));
  assert.match(imageCard, /<div class="image-frame"><img[\s\S]*?<span class="image-category" data-slot="badge">{{ image.category }}<\/span>/);
  assert.match(imageCard, /aria-label="Inspect {{ image.file_name }} · {{ image.category }}"/);
  assert.doesNotMatch(gallery, /class="image-type"|class="image-name"|class="image-caption"/);
});

test("gallery image dimensions and first-image loading priority remain unchanged", () => {
  assert.ok(imageCard.includes('width="{{ image.width }}" height="{{ image.height }}"'));
  assert.ok(imageCard.includes('loading="eager" fetchpriority="high"'));
  assert.match(imageCard, /loading="lazy"[^>]*decoding="async"/);
});

test("category rail remains a single overflow-aware row and Filters matches its neutral pill", () => {
  const toolbar = read("views/gallery.html");
  assert.ok(toolbar.includes('class="gallery-category-rail"'));
  assert.ok(toolbar.includes('class="gallery-category-scroll"'));
  assert.ok(toolbar.includes('class="gallery-category-track"'));
  assert.ok(toolbar.includes('class="gallery-category-label">{{ category.label }}</span>'));
  assert.ok(toolbar.includes('data-category-scroll="left"'));
  assert.ok(toolbar.includes('data-category-scroll="right"'));
  assert.ok(!toolbar.includes("data-gallery-layout-option"));
  assert.ok(index.includes('/static/js/gallery-density-state.js'));
  assert.ok(!index.includes("gallery-layout-state.js"));
  assert.ok(lastRule(".gallery-category-chip").includes("border-radius: 999px;"));
  assert.match(css, /\.gallery-category-chip\s*\{[^}]*background:\s*var\(--canvas\)/s);
  assert.match(css, /\.gallery-filter-trigger\s*\{[^}]*border-radius:\s*999px;/s);  const filterHover = css.slice(css.lastIndexOf(".gallery-filter-trigger:hover,"));
  assert.match(filterHover, /\.gallery-filter-trigger:hover,\s*\.gallery-filter-disclosure\[open\] > \.gallery-filter-trigger\s*\{\s*border-color:\s*var\(--line\);\s*background:\s*var\(--surface\);\s*color:\s*var\(--ink\);/);

  assert.match(css, /\.gallery-filter-trigger\s*\{[^}]*min-height:\s*40px/s);
  assert.match(css, /\.gallery-category-track\s*\{[^}]*flex-wrap:\s*nowrap/s);
  assert.match(css, /\.gallery-category-rail\[data-can-scroll-end="true"\]::after/);
  const filterTriggerRules = Array.from(css.matchAll(/\.gallery-filter-trigger\s*\{([^}]*)\}/g), (match) => match[1]);
  assert.ok(filterTriggerRules.some((rule) =>
    /background: var\(--canvas\);/.test(rule) && /border: 1px solid var\(--line\);/.test(rule),
  ));
  assert.doesNotMatch(css, /data-gallery-layout/);
});


test("category rail arrows stay visible whenever their direction can scroll", () => {
  assert.match(css, /\.gallery-category-scroll-arrow\s*\{[^}]*opacity:\s*1;[^}]*pointer-events:\s*auto;/);
  assert.match(css, /\.gallery-category-scroll-arrow:disabled\s*\{[^}]*opacity:\s*0;[^}]*pointer-events:\s*none;/);
  assert.doesNotMatch(css, /@media \(hover: hover\) and \(pointer: fine\)[\s\S]*?gallery-category-rail:hover[\s\S]*?gallery-category-scroll-arrow/);
});

test("category edge veils are wider than touch arrows and fade outward toward each edge", () => {
  assert.match(css, /color-mix\(in srgb, var\(--canvas\) 32%, transparent\)/);
  assert.match(css, /color-mix\(in srgb, var\(--canvas\) 12%, transparent\)/);
  assert.match(css, /\.gallery-category-rail::before,\s*\.gallery-category-rail::after\s*\{[^}]*width:\s*64px;/s);
  assert.match(css, /\.gallery-category-rail::before\s*\{[^}]*background:\s*linear-gradient\(to right,/s);
  assert.match(css, /\.gallery-category-rail::after\s*\{[^}]*background:\s*linear-gradient\(to left,/s);
  assert.match(css, /mask-image:\s*linear-gradient\(to right, #000 0%, transparent 100%\)/);
  assert.match(css, /mask-image:\s*linear-gradient\(to left, #000 0%, transparent 100%\)/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)[\s\S]*?\.gallery-category-scroll-arrow \{ width: 44px; height: 44px; \}/);
});

test("gallery cards provide separate Add and Open original actions with touch-sized targets", () => {
  assert.ok(gallery.includes('data-gallery-add-to-project'));
  assert.ok(gallery.includes('data-project-picker-trigger'));
  assert.ok(gallery.includes('data-gallery-open-original'));
  assert.ok(gallery.includes('href="{{ image.file_url }}"'));
  assert.ok(gallery.includes('aria-label="Add {{ image.file_name }} to a project"'));
  assert.ok(gallery.includes('aria-controls="project-membership-picker"'));
  assert.match(css, /\.gallery-card-actions\s*\{[^}]*position:\s*absolute;/s);
  assert.ok(lastRule(".image-tile:focus-within .gallery-card-actions").includes("opacity: 1;"));
  assert.ok(lastRule(".image-tile.is-project-picker-open .gallery-card-actions").includes("opacity: 1;"));
  assert.ok(css.includes(".gallery-card-action:focus-visible"));
  assert.ok(css.includes("@media (hover: none), (pointer: coarse) {\n  .search-form .search-submit"));
  assert.ok(css.includes("  .gallery-card-action { width: 44px; height: 44px; }"));
});

test("Filters choices use the shared borderless dropdown item treatment", () => {
  const checkStart = css.indexOf(".gallery-filter-check {");
  const checkEnd = css.indexOf(".gallery-filter-check-control {", checkStart);
  const checkStyle = css.slice(checkStart, checkEnd);
  assert.match(checkStyle, /border-radius: 7px;/);
  assert.match(checkStyle, /border: 1px solid transparent;/);
  assert.match(checkStyle, /background: transparent;/);
  assert.ok(checkStyle.includes(".gallery-filter-check:hover { border-color: transparent; background: var(--accent-wash); color: var(--ink); }"));
  assert.ok(checkStyle.includes(".gallery-filter-check:has(input:checked),"));
  assert.ok(checkStyle.includes(".gallery-filter-check:has(input:indeterminate) { border-color: transparent; background: var(--accent-wash); color: var(--accent-strong); }"));

  const orientationStart = css.indexOf(".gallery-orientation-option {");
  const orientationEnd = css.indexOf(".gallery-orientation-option:has(input:checked)", orientationStart);
  const orientationStyle = css.slice(orientationStart, orientationEnd);
  assert.match(orientationStyle, /border-radius: 7px;/);
  assert.match(orientationStyle, /border: 1px solid transparent;/);
  assert.match(orientationStyle, /background: transparent;/);
});

test("desktop Filters panel keeps its existing anchor and viewport fallback", () => {
  assert.match(css, /\.gallery-filter-trigger \{[^}]*anchor-name: --gallery-filter-panel-anchor;/);
  assert.match(css, /@supports \(position-anchor: --gallery-filter-panel-anchor\)/);
  assert.match(css, /\.gallery-filter-disclosure--panel\[open\] \.gallery-filter-form--panel \{[^}]*position-anchor: --gallery-filter-panel-anchor;[^}]*position-area: block-end span-inline-start;[^}]*position-try-fallbacks: flip-block;/s);
  assert.ok(css.includes(".gallery-filter-form:not(.gallery-filter-form--panel) { position: absolute;"));
  assert.ok(css.includes(".gallery-filter-form:not(.gallery-filter-form--panel) { position: fixed;"));
  assert.ok(css.includes(".gallery-filter-form:not(.gallery-filter-form--panel) {\n  display: flex;"));
  assert.ok(css.includes(".gallery-filter-disclosure--panel:not([open]) > .gallery-filter-form--panel { display: none; }"));
  assert.ok(css.includes(".gallery-filter-disclosure--panel[open] > .gallery-filter-form--panel { display: flex; flex-direction: column; }"));
  assert.match(css, /\.gallery-filter-disclosure--panel\[open\] > \.gallery-filter-form--panel\s*\{\s*opacity:\s*1;\s*transform:\s*scale\(1\);/);
  assert.ok(css.includes(".gallery-filter-form--panel {\n  position: absolute; z-index: 12;"));
  assert.match(css, /max-height: min\(80dvh, calc\(100dvh - 220px\), 790px\)/);
});

test("the gallery CSS update is cache-busted on the application shell", () => {
  assert.match(index, /\/static\/css\/app\.css\?v=\d{8}-\d+/);
  assert.match(index, /\/static\/js\/app\.js\?v=\d{8}-\d+/);
});

test("gallery toolbar remains one horizontal rail and scrolls instead of wrapping at narrow widths", () => {
  const start = css.indexOf("/* A single horizontal gallery control rail");
  const end = css.indexOf(".gallery-category-rail {", start);
  const toolbarRule = css.slice(start, end);
  assert.match(toolbarRule, /flex-wrap:\s*nowrap/);
  assert.match(toolbarRule, /overflow-x:\s*auto/);
  assert.match(toolbarRule, /scrollbar-width:\s*none/);
  assert.match(galleryToolbar, /role="region" aria-label="Gallery browsing controls" tabindex="0"/);
  assert.match(css, /\.gallery-toolbar-actions\s*\{[^}]*flex-wrap:\s*nowrap/s);
  assert.doesNotMatch(css, /\.gallery-toolbar\s*\{[^}]*flex-direction:\s*column/s);
  assert.doesNotMatch(css, /\.gallery-toolbar-actions\s*\{[^}]*flex-wrap:\s*wrap/s);
  assert.doesNotMatch(css, /\.gallery-toolbar-actions\s*\{[^}]*display:\s*grid/s);
  const toolbarStart = css.indexOf("/* A single horizontal gallery control rail");
  const filterStart = css.indexOf(".gallery-filter-trigger {", toolbarStart);
  const filterHover = css.indexOf(".gallery-filter-trigger:hover", filterStart);
  assert.match(css.slice(filterStart, filterHover), /min-height:\s*40px/);
});

test("density is an icon-led three-segment capsule with stable saved values", () => {
  assert.match(density, /Roomy/);
  assert.match(density, /Balanced/);
  assert.match(density, /Compact/);
  assert.match(density, /local-design-library-density/);
  assert.match(density, /value: "comfortable"/);
  assert.match(css, /\.gallery-density \.density-button[^\{]*\{[^}]*width:\s*30px;[^}]*height:\s*30px;[^}]*aspect-ratio:\s*1/s);
  assert.match(css, /\.gallery-density \.density-button\[aria-pressed="true"\]/);
  assert.ok(density.includes("data-selected-index={DENSITIES.findIndex((item) => item.value === density)}"));
  assert.ok(density.includes('<span className="density-selection-indicator" aria-hidden="true" />'));
  assert.match(density, /title=\{/);
  assert.match(css, /\.density-selection-indicator\s*\{[^}]*transition:\s*inset-inline-start/s);
  assert.match(css, /\.gallery-density\[data-selected-index="1"\] \.density-selection-indicator/);
  assert.match(css, /\.gallery-density\[data-selected-index="2"\] \.density-selection-indicator/);
  assert.match(css, /--density-option-size:\s*44px/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)[\s\S]*?\.gallery-density \.density-button[^\{]*\{[^}]*width:\s*44px;[^}]*height:\s*44px/s);
  assert.doesNotMatch(css, /\.density-button[^\{]*\{[^}]*min-width:\s*70px/s);
  assert.match(css, /\.filter-token\s*\{[^}]*border-radius:\s*999px/s);
});

test("gallery and inspector share one lazily loaded, globally anchored project picker", () => {
  assert.match(index, /id="project-membership-picker"[^>]*data-inspector-project-picker[^>]*popover="manual"/);
  assert.equal((index.match(/data-inspector-project-picker/g) || []).length, 1);
  assert.match(inspector, /data-inspector-project-picker-toggle/);
  assert.doesNotMatch(inspector, /data-inspector-project-picker data-image-id/);
  assert.match(projects, /\/projects\/images\/\:imageId\/project-picker/);
  assert.match(projects, /Cache-Control', 'no-store/);
  assert.match(app, /showPopoverFromAnchor\(picker, nextTrigger\)/);
  assert.match(popoverMotion, /anchoredPopover\.showPopover\(\{ source \}\)/);
  assert.match(app, /requestId !== projectPickerRequestId/);
  assert.match(app, /activeProjectPickerImageId !== imageId/);
  assert.match(css, /position-area: block-end span-inline-end/);
  assert.match(css, /position-try-fallbacks: flip-inline;/);
  assert.match(css, /\.inspector-project-picker\[popover\][\s\S]*?border: 1px solid var\(--line\)/);
  assert.doesNotMatch(css, /\.inspector-project-picker(?:-toggle|-search|\s*\[popover\])[^\{]*\{[^}]*border(?:-color)?\s*:[^;}]*var\(--line-strong\)/);
});

test("global search uses a labeled Search pill with an accessible submit action", () => {
  assert.match(lastRule(".search-form"), /border-radius: 999px;/);
  assert.match(css, /\.search-submit\s*\{[^}]*border-radius:\s*999px/s);
  assert.match(css, /\.search-submit-label\s*\{[^}]*font-size:\s*12px/s);
  assert.match(searchSubmit, /<WebAwesomeButton[\\s\\S]*?type="submit"[\\s\\S]*?size="sm"[\\s\\S]*?variant="ghost"[\\s\\S]*?aria-label="Search"/);
  assert.match(searchSubmit, /search-submit-label">Search/);
  assert.match(searchSubmit, /arrow_forward/);
});
