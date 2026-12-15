import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath: string) => fs.readFileSync(path.join(root, relativePath), "utf8").replace(/\r\n/g, "\n");
const index = read("views/index.html");
const css = read("static/css/folio-workspace.css");
const design = read("DESIGN.md");
const product = read("PRODUCT.md");
const surface = read(".impeccable/surfaces/views-index-html.md");
const legacySurface = read(".impeccable/surfaces/templates-index-html.md");

function sidebarMarkup(): string {
  const start = index.indexOf('<aside class="sidebar"');
  const end = index.indexOf("</aside>", start);
  assert.ok(start >= 0 && end > start, "the persistent Folio sidebar exists");
  return index.slice(start, end);
}

test("Folio uses a primary icon rail beside its existing contextual Library navigation", () => {
  const sidebar = sidebarMarkup();
  assert.match(sidebar, /<nav class="sidebar-rail-nav" aria-label="Primary workspace">/);
  assert.match(sidebar, /class="sidebar-rail-link[^"]*"[^>]*data-sidebar-rail-link="library"/);
  assert.match(sidebar, /data-sidebar-rail-link="projects"/);
  assert.match(sidebar, /data-sidebar-rail-link="categories"/);
  assert.match(sidebar, /data-sidebar-rail-link="settings"/);
  assert.match(sidebar, /class="sidebar-context"/);
  assert.match(sidebar, /<nav class="sidebar-nav" aria-label="Library navigation">/);
  assert.match(sidebar, /id="sidebar-projects-heading"/);
  assert.match(sidebar, /id="sidebar-categories-heading"/);
  assert.match(sidebar, /include "project-sidebar-list.html"/);
  assert.match(sidebar, /data-projects-toggle/);
  assert.match(sidebar, /data-open-project-create/);
  assert.match(sidebar, /data-shadcn-widget="category-filter"/);
});

test("new primary navigation uses real destinations and exposes the active Settings page", () => {
  const sidebar = sidebarMarkup();
  assert.ok(sidebar.includes('data-sidebar-rail-link="library" href="/"') && sidebar.includes('{% if not settings_page %} aria-current="page"{% endif %}'));
  assert.match(sidebar, /data-sidebar-rail-link="projects" href="#sidebar-projects-heading"/);
  assert.match(sidebar, /data-sidebar-rail-link="categories" href="#sidebar-categories-heading"/);
  assert.ok(sidebar.includes('data-sidebar-rail-link="settings" href="/settings"') && sidebar.includes('{% if settings_page %} aria-current="page"{% endif %}'));
  assert.doesNotMatch(sidebar, /href="#"(?=[^>]*data-sidebar-rail-link)/);
});

test("Folio's established brand, drawer controls, search, account and image picker remain in the shell", () => {
  const sidebar = sidebarMarkup();
  assert.match(sidebar, /<div class="brand-row">/);
  assert.match(sidebar, /href="\/" aria-label="Folio home"/);
  assert.match(sidebar, /brand-logo-full--light/);
  assert.match(sidebar, /brand-logo-full--dark/);
  assert.match(sidebar, /brand-logo-mark/);
  assert.match(sidebar, /data-sidebar-toggle aria-controls="library-sidebar"/);
  assert.match(sidebar, /data-sidebar-close/);
  assert.match(index, /role="search"/);
  assert.match(index, /data-theme-toggle/);
  assert.match(index, /data-notification-toggle/);
  assert.match(index, /data-account-trigger/);
  assert.match(index, /data-inspector-project-picker/);
  assert.match(index, /id="inspector"/);
});

test("warm workspace stylesheet is loaded after the base app stylesheet", () => {
  const base = index.indexOf("/static/css/app.css");
  const workspace = index.indexOf("/static/css/folio-workspace.css");
  const projectColors = index.indexOf('id="project-color-stylesheet"');
  assert.ok(base >= 0 && workspace > base && projectColors > workspace);
  assert.match(index, /<meta name="theme-color" content="#F4F1ED">/);
  assert.match(index, /folio-workspace.css\?v=20261216-2/);
});

test("desktop layout has separate rail and contextual tracks and preserves the saved collapsed rail", () => {
  assert.match(css, /\.app-shell\s*\{[^}]*grid-template-columns:\s*var\(--sidebar-width\) minmax\(0,\s*1fr\)/s);
  assert.match(css, /\.sidebar\s*\{[^}]*grid-template-columns:\s*var\(--rail-width\) minmax\(0,\s*1fr\)/s);
  assert.match(css, /\.sidebar-rail-nav\s*\{[^}]*grid-column:\s*1;[^}]*grid-row:\s*2;/s);
  assert.match(css, /\.sidebar-context\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*2;/s);
  assert.match(css, /:root\[data-sidebar-collapsed="true"\] \.app-shell \.sidebar-context\s*\{[^}]*display:\s*none/s);
  assert.match(css, /:root\[data-sidebar-collapsed="true"\] \.app-shell \.brand-row\s*\{[^}]*width:\s*100%;[^}]*margin-inline:\s*0;/s);
  assert.ok(css.includes('@media (min-width: 761px) and (pointer: coarse) {\\n  :root[data-sidebar-collapsed="true"] .app-shell { --sidebar-width:92px; }\\n  :root[data-sidebar-collapsed="true"] .app-shell .brand-row { padding-inline:3px; }'));
  assert.match(css, /:root\[data-sidebar-collapsed="true"\] \.app-shell \.sidebar\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.match(css, /--rail-width:\s*72px/);
  assert.match(css, /--sidebar-width:\s*352px/);
  assert.match(css, /--sidebar-context:\s*#F7F4EF/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{[^}]*--sidebar-context:#22211F/s);
  assert.match(css, /\.sidebar-rail-nav\s*\{[^}]*background:\s*var\(--sidebar\)/s);
  assert.match(css, /\.sidebar-context\s*\{[^}]*background:\s*var\(--sidebar-context\)/s);
});

test("responsive sidebar keeps the contextual panel in the mobile drawer and respects touch geometry", () => {
  const mobile = css.match(/@media \(max-width: 760px\)\s*\{[\s\S]*?\n\}/g)?.join("\n") ?? "";
  assert.match(mobile, /\.sidebar\s*\{[^}]*width:\s*min\(92vw,\s*380px\)/s);
  assert.match(mobile, /\.sidebar-context\s*\{[^}]*grid-column:\s*2/s);
  assert.match(mobile, /\.sidebar-rail-nav\s*\{[^}]*grid-column:\s*1/s);
  assert.match(mobile, /\.sidebar-rail-link\s*\{[^}]*min-height:\s*44px/s);
  assert.match(mobile, /\.sidebar-rail-link\s*\{[^}]*min-width:\s*44px/s);
  assert.match(css, /@media \(hover:\s*none\),\s*\(pointer:\s*coarse\)/);
  assert.match(css, /\.sidebar-rail-link\[aria-current="page"\]/);
  assert.ok(mobile.length > 0);
});

test("workspace controls preserve visible focus, reduced motion and forced-colour navigation cues", () => {
  assert.match(css, /\.sidebar-rail-link:focus-visible/);
  assert.match(css, /\.sidebar-context a:focus-visible/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  assert.doesNotMatch(css, /transition\s*:\s*all\b/);
  assert.doesNotMatch(index, /<aside\b[^>]*\bstyle=/i);
  assert.doesNotMatch(index, /<a\b[^>]*\bstyle=/i);
  const appSource = read("client/app.ts");
  assert.match(appSource, /data-sidebar-rail-link="projects"[\s\S]*?sidebarCollapsed === "true"/);
  assert.match(appSource, /localStorage\.setItem\("local-design-library-sidebar", "false"\)/);
});

test("mobile brand and topbar share the documented compact 64px header row", () => {
  assert.match(css, /@media \(max-width: 760px\)\s*\{\s*:root\s*\{\s*--topbar-height:\s*64px;/);
  assert.match(index, /folio-workspace\.css\?v=20261216-2/);
});

test("Apple-inspired squircle geometry is selective and progressively enhanced", () => {
  assert.match(css, /\.app-shell\s*\{[^}]*border-radius:\s*24px/s);
  assert.match(css, /\.sidebar-rail-link\s*\{\s*border-radius:\s*14px;/);
  assert.match(css, /@supports \(corner-shape:\s*squircle\)[\s\S]*?\.app-shell\s*\{[^}]*corner-shape:\s*squircle;[\s\S]*?\.sidebar-rail-link\s*\{[^}]*corner-shape:\s*squircle;/s);
  assert.doesNotMatch(css, /\.image-frame\s*\{[^}]*corner-shape/);
  assert.doesNotMatch(css, /\.gallery-category-chip\s*\{[^}]*corner-shape/);
});

test("warm workspace radius, elevation and metadata tokens stay internally consistent", () => {
  assert.match(design, /rounded:\s*\n\s+control:\s*"8px"\s*\n\s+surface:\s*"14px"\s*\n\s+dialog:\s*"22px"/);
  assert.match(design, /card-raised:\s*"0 1px 2px rgb\(38 35 31 \/ 4%\), 0 8px 22px rgb\(38 35 31 \/ 4%\)"/);
  assert.match(css, /--shadow-card-raised:\s*0 1px 2px rgb\(38 35 31 \/ 4%\), 0 8px 22px rgb\(38 35 31 \/ 4%\)/);
  assert.doesNotMatch(index, /sidebar-context-kicker|YOUR LIBRARY/);
  assert.match(index, /<header class="sidebar-context-header">\s*<h2>Library<\/h2>/);
});

test("product and Impeccable surface guidance describe the same warm two-level Folio world", () => {
  for (const source of [design, surface, legacySurface]) {
    assert.match(source, /warm mineral|warm-neutral/i);
    assert.match(source, /amber|ochre/i);
    assert.match(source, /icon rail/i);
    assert.match(source, /contextual (?:Library|navigation) panel/i);
    assert.doesNotMatch(source, /#[0-9A-Fa-f]{6}.*(?:indigo|cobalt)/i);
    assert.match(source, /Human Interface Guidelines/i);
    assert.match(source, /squircle/i);
    assert.match(source, /progressive enhancement/i);
  }
  assert.match(product, /warm-neutral.*Folio/i);
  assert.match(product, /masonry/i);
  assert.match(product, /read-only/i);
});
