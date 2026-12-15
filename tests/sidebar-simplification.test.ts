import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath) => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8').replace(/\r\n/g, '\n');

test('sidebar navigation sections share an unboxed surface with one section divider', () => {
  const css = read('static/css/app.css');

  assert.match(
    css,
    /\.sidebar-projects,\s*\.sidebar-categories\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;/s,
  );
  assert.match(
    css,
    /\.sidebar-projects\s*\{[^}]*border-bottom:\s*1px solid var\(--line\);/s,
  );
});

test('selected category navigation uses the theme-aware sidebar active surface', () => {
  const css = read('static/css/app.css');
  const activeRules = Array.from(css.matchAll(/\.category-link\.is-active\s*\{([^}]*)\}/g));

  assert.equal(activeRules.length, 1, 'one active-category rule avoids conflicting cascade overrides');
  assert.match(activeRules[0][1], /background:\s*var\(--sidebar-active\)/);
  assert.match(activeRules[0][1], /color:\s*var\(--sidebar-active-ink\)/);
  assert.doesNotMatch(activeRules[0][1], /var\(--accent(?:-ink)?\)/);
  assert.match(css, /\.category-link:hover:not\(\.is-active\)/);
  assert.match(css, /\.sidebar-project-link:hover:not\(\.is-active\)/);
});

test('sidebar navigation leaves breathing room between content and its scrollbar', () => {
  const css = read('static/css/app.css');
  assert.match(css, /\.sidebar-nav\s*\{[^}]*padding-inline-end:\s*8px;/s);
});

test('sidebar does not repeat source connection and visibility totals', () => {
  const index = read('views/index.html');
  const css = read('static/css/app.css');
  const sidebarStart = index.indexOf('<aside class="sidebar"');
  const sidebarEnd = index.indexOf('</aside>', sidebarStart);
  const sidebar = index.slice(sidebarStart, sidebarEnd);

  assert.ok(sidebarStart >= 0 && sidebarEnd > sidebarStart);
  assert.doesNotMatch(sidebar, /sidebar-bottom|source-status|source-copy|available_source_count|visible_source_count|hidden_source_count/);
  assert.doesNotMatch(css, /\.sidebar-bottom\s*\{|\.source-status\s*\{|\.source-copy\b/);
});

test('sidebar keeps project/category navigation with Settings available in the rail and Account', () => {
  const index = read('views/index.html');
  const projects = read('views/project-sidebar-list.html');
  const projectRow = read('views/project-sidebar-row.html');
  const projectSection = index.indexOf('class="sidebar-projects"');
  const categorySection = index.indexOf('class="sidebar-categories"');
  const sidebarStart = index.indexOf('<aside class="sidebar"');
  const sidebarEnd = index.indexOf('</aside>', sidebarStart);
  const sidebar = index.slice(sidebarStart, sidebarEnd);
  const accountStart = index.indexOf('class="account-popover"');
  const accountEnd = index.indexOf('</section>', accountStart);
  const account = index.slice(accountStart, accountEnd);

  assert.ok(projectSection >= 0 && categorySection > projectSection);
  assert.ok(sidebarStart >= 0 && sidebarEnd > sidebarStart);
  assert.ok(accountStart >= 0 && accountEnd > accountStart);
  assert.match(sidebar, /data-sidebar-rail-link="settings" href="\/settings"/);
  assert.match(account, /href="\/settings"/);
  assert.match(index, /data-projects-toggle/);
  assert.match(index, /data-open-project-create/);
  assert.match(index, /data-shadcn-widget="category-filter"/);
  assert.match(projects, /sidebar-archived-projects/);
  assert.match(projects, /include "project-sidebar-row.html"/);
  assert.match(projectRow, /data-project-pin-toggle/);
});

test('mobile drawer retains its full navigation and visible touch controls', () => {
  const css = read('static/css/app.css');

  assert.match(css, /\.sidebar\s*\{[^}]*flex-direction:\s*column;/s);
  const mobileBlocks = Array.from(css.matchAll(/@media \(max-width: 760px\) \{/g), (match) => {
    const start = match.index;
    const opening = css.indexOf("{", start);
    let depth = 0;
    let end = opening;
    for (; end < css.length; end++) {
      if (css[end] === "{") depth++;
      else if (css[end] === "}" && --depth === 0) break;
    }
    return css.slice(start, end + 1);
  });
  assert.ok(mobileBlocks.length > 0);
  mobileBlocks.forEach((block) => assert.doesNotMatch(block, /data-sidebar-collapsed/));
  assert.match(css, /@media \(hover: none\) \{\s*\.sidebar-project-toggle, \.sidebar-projects-controls \{\s*opacity: 1;\s*pointer-events: auto;/);
  assert.match(css, /:root\[data-sidebar-collapsed="true"\] \.app-shell :is\([\s\S]*?\.category-link,[\s\S]*?min-block-size: var\(--sidebar-row-size\);/);
});

test('Folio brand remains at the top of the sidebar, outside the global header', () => {
  const index = read('views/index.html');
  const sidebarStart = index.indexOf('<aside class="sidebar"');
  const sidebarEnd = index.indexOf('</aside>', sidebarStart);
  const topbarStart = index.indexOf('<header class="topbar">');
  const topbarEnd = index.indexOf('</header>', topbarStart);
  assert.ok(sidebarStart >= 0 && sidebarEnd > sidebarStart);
  assert.ok(topbarStart >= 0 && topbarEnd > topbarStart);

  const sidebar = index.slice(sidebarStart, sidebarEnd);
  const topbar = index.slice(topbarStart, topbarEnd);
  const brandRow = sidebar.indexOf('class="brand-row"');
  const nav = sidebar.indexOf('<nav class="sidebar-nav"');

  assert.ok(brandRow >= 0 && nav > brandRow, 'brand row must precede sidebar navigation');
  assert.match(sidebar, /<a class="brand" href="\/" aria-label="Folio home">/);
  assert.match(sidebar, /brand-logo-full--light/);
  assert.match(sidebar, /brand-logo-full--dark/);
  assert.match(sidebar, /brand-logo-mark/);
  assert.doesNotMatch(topbar, /topbar-brand|brand-logo-full|brand-logo-mark/);
});

test('collapsed desktop navigation retains the expanded 40px row height', () => {
  const css = read('static/css/app.css');
  const desktopStart = css.indexOf(':root[data-sidebar-collapsed="true"] .app-shell');
  assert.ok(desktopStart >= 0);
  const desktopEnd = css.indexOf('\n}\n\n.project-actions-menu {', desktopStart);
  assert.ok(desktopEnd > desktopStart);
  const collapsed = css.slice(desktopStart, desktopEnd);

  assert.match(css, /--sidebar-row-size:\s*2\.5rem/);
  assert.match(collapsed, /min-block-size:\s*var\(--sidebar-row-size\)/);
  assert.doesNotMatch(collapsed, /min-block-size:\s*44px/);
});

test('Projects heading keeps its 28px height when labels and controls are hidden', () => {
  const css = read('static/css/app.css');
  assert.match(css, /--sidebar-action-size:\s*1\.75rem/);
  assert.match(css, /\.sidebar-projects-heading\s*\{[^}]*min-height:\s*var\(--sidebar-action-size\)/s);

  const desktopStart = css.indexOf(':root[data-sidebar-collapsed="true"] .app-shell');
  const desktopEnd = css.indexOf('\n}\n\n.project-actions-menu {', desktopStart);
  const collapsed = css.slice(desktopStart, desktopEnd);
  assert.doesNotMatch(collapsed, /\.sidebar-projects-heading\s*\{[^}]*min-height:\s*(?:18px|auto)/s);
});


test('desktop collapse lives in the sidebar brand row while the mobile menu stays in the topbar', () => {
  const index = read('views/index.html');
  const sidebarStart = index.indexOf('<aside class="sidebar"');
  const sidebarEnd = index.indexOf('</aside>', sidebarStart);
  const sidebar = index.slice(sidebarStart, sidebarEnd);
  const brandStart = sidebar.indexOf('<div class="brand-row">');
  const brandEnd = sidebar.indexOf('</div>', brandStart);
  const brand = sidebar.slice(brandStart, brandEnd + '</div>'.length);
  const topbarStart = index.indexOf('<header class="topbar">');
  const topbarEnd = index.indexOf('</header>', topbarStart);
  const topbar = index.slice(topbarStart, topbarEnd);

  assert.ok(brandStart >= 0 && brandEnd > brandStart);
  assert.match(brand, /class="icon-button sidebar-collapse-toggle"[^>]*data-sidebar-toggle/);
  assert.match(brand, /aria-label="Collapse navigation"/);
  assert.match(topbar, /class="icon-button [^"]*sidebar-mobile-toggle"[^>]*data-sidebar-toggle/);
  assert.match(topbar, /aria-label="Open navigation"/);
  assert.doesNotMatch(topbar, /sidebar-collapse-toggle/);
});
