import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath: string) => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8').replace(/\r\n/g, '\n');

test('mobile sidebar trigger controls its drawer and the backdrop sits directly after the app shell', () => {
  const index = read('views/index.html');
  const shellStart = index.indexOf('<div class="app-shell" id="app-shell">');
  const sidebar = index.match(/<aside\b[^>]*class="sidebar"[^>]*>[\s\S]*?<\/aside>/)?.[0] || '';
  const trigger = index.match(/<button\b[^>]*data-sidebar-toggle[^>]*>/)?.[0] || '';
  const shellAndBackdrop = index.slice(shellStart);

  assert.ok(shellStart >= 0, 'the application shell exists');
  assert.match(sidebar, /id="library-sidebar"/);
  assert.match(sidebar, /data-sidebar-close/, 'the mobile drawer exposes its own close control');
  assert.match(trigger, /aria-controls="library-sidebar"/);
  assert.match(trigger, /aria-expanded="true"/);
  assert.match(
    shellAndBackdrop,
    /<\/div>\s*<button class="sidebar-backdrop"[^>]*data-sidebar-close[^>]*aria-hidden="true"[^>]*tabindex="-1"/,
  );
});

test('global search and its utility actions form one labelled toolbar group', () => {
  const index = read('views/index.html');
  const searchEnd = index.indexOf('</form>', index.indexOf('class="search-form"'));
  const utilityStart = index.indexOf('<div class="topbar-utilities"');
  const utilityEnd = index.indexOf('</div>', utilityStart);
  const utilityGroup = index.slice(utilityStart, utilityEnd);

  assert.ok(searchEnd >= 0 && utilityStart > searchEnd, 'utilities follow global search');
  assert.match(index.slice(utilityStart), /role="group" aria-label="Workspace controls"/);
  for (const control of ['data-grayscale-toggle', 'data-theme-toggle', 'data-notification-toggle']) {
    assert.ok(utilityGroup.includes(control), control + ' stays in the shared utility group');
  }
  assert.match(utilityGroup, /data-theme-toggle[^>]*aria-pressed="false"/);
  assert.match(utilityGroup, /data-theme-toggle[^>]*title=/);
});

test('mobile drawer makes the workspace inert while open and restores focus to its trigger when closed', () => {
  const app = read('client/app.ts');

  assert.match(app, /mainColumn\.inert\s*=\s*mobileOpen/);
  assert.match(app, /sidebar = document\.getElementById\("library-sidebar"\)/);
  assert.match(app, /mainColumn = document\.querySelector<HTMLElement>\("\.main-column"\)/);
  assert.match(app, /data-mobile-navigation-open/);
  assert.match(app, /function setMobileSidebarOpen\(open: boolean\)/);
  assert.match(app, /sidebarButton\?\.focus\(\)/);
  assert.match(app, /target\.closest\("\[data-sidebar-close\]"\)/);
  assert.match(app, /target\.closest\("\[data-sidebar-toggle\]"\)/);
  assert.match(app, /event\.key !== "Escape"/);
});

test('sidebar and topbar adopt the Folio utility system without changing desktop navigation geometry', () => {
  const css = read('static/css/app.css');

  assert.match(css, /\.topbar-utilities\s*\{[^}]*border-inline-start:\s*1px solid var\(--line\)/s);
  assert.match(css, /\.topbar-utilities\s*\{[^}]*align-items:\s*center/s);
  assert.match(css, /\.app-shell\[data-sidebar-open="true"\]\s+\.sidebar\s*\{[^}]*visibility:\s*visible/s);
  assert.match(css, /html\[data-mobile-navigation-open="true"\]\s*\{[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.sidebar \.sidebar-drawer-close\s*\{[^}]*display:\s*none/s);
  assert.match(css, /@media \(max-width: 760px\)\s*\{[\s\S]*?\.sidebar \.sidebar-drawer-close\s*\{[^}]*display:\s*inline-grid/s);
  assert.match(css, /--sidebar-row-size:\s*2\.5rem/);
  assert.match(css, /--sidebar-action-size:\s*1\.75rem/);
});

test('global search shortcuts ignore repeated, composing and modified-alt key events', () => {
  const app = read('client/app.ts');

  assert.match(app, /event\.isComposing/);
  assert.match(app, /event\.repeat/);
  assert.match(app, /!event\.altKey/);
});
