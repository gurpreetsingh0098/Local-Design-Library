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

test('sidebar footer stacks library status and Settings without a card container', () => {
  const css = read('static/css/app.css');

  assert.match(
    css,
    /\.sidebar-bottom\s*\{[^}]*flex-direction:\s*column;[^}]*border-top:\s*1px solid var\(--line\);[^}]*border-radius:\s*0;[^}]*background:\s*transparent;/s,
  );
});

test('sidebar retains project, category search, and settings navigation contracts', () => {
  const index = read('views/index.html');
  const projects = read('views/project-sidebar-list.html');
  const projectSection = index.indexOf('class="sidebar-projects"');
  const categorySection = index.indexOf('class="sidebar-categories"');
  const footer = index.indexOf('class="sidebar-bottom"');

  assert.ok(projectSection >= 0 && categorySection > projectSection && footer > categorySection);
  assert.match(index, /data-projects-toggle/);
  assert.match(index, /data-open-project-create/);
  assert.match(index, /data-shadcn-widget="category-filter"/);
  assert.match(index, /href="\/settings"/);
  assert.match(projects, /sidebar-archived-projects/);
  assert.match(projects, /data-project-pin-toggle/);
});

test('sidebar footer keeps its stacked layout in the mobile drawer and touch controls remain visible', () => {
  const css = read('static/css/app.css');

  assert.match(css, /\.sidebar-bottom\s*\{[^}]*flex-direction:\s*column;/s);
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
  assert.match(css, /:root\[data-sidebar-collapsed="true"\] \.app-shell :is\([\s\S]*?\.category-link,[\s\S]*?min-block-size: 44px;/);
});

test('Folio brand lives in the global header instead of consuming sidebar navigation space', () => {
  const index = read('views/index.html');
  const sidebarStart = index.indexOf('<aside class="sidebar"');
  const sidebarEnd = index.indexOf('</aside>', sidebarStart);
  const topbarStart = index.indexOf('<header class="topbar">');
  const topbarEnd = index.indexOf('</header>', topbarStart);
  assert.ok(sidebarStart >= 0 && sidebarEnd > sidebarStart);
  assert.ok(topbarStart >= 0 && topbarEnd > topbarStart);

  const sidebar = index.slice(sidebarStart, sidebarEnd);
  const topbar = index.slice(topbarStart, topbarEnd);
  const brand = topbar.indexOf('class="topbar-brand"');
  const menu = topbar.indexOf('data-sidebar-toggle');
  const search = topbar.indexOf('class="search-form"');

  assert.doesNotMatch(sidebar, /brand-row|brand-logo-full|brand-logo-mark/);
  assert.ok(menu >= 0 && brand > menu && search > brand, 'header order is menu, Folio brand, then search');
  assert.match(topbar, /brand-logo-full--light/);
  assert.match(topbar, /brand-logo-full--dark/);
  assert.match(topbar, /brand-logo-mark/);
  assert.match(topbar, /aria-label="Folio home"/);
});

test('desktop collapse preserves the expanded navigation icon lane and row inset', () => {
  const css = read('static/css/app.css');
  const desktopBlocks = Array.from(css.matchAll(/@media \(min-width: 761px\) \{/g), (match) => {
    const start = match.index;
    const opening = css.indexOf('{', start);
    let depth = 0;
    let end = opening;
    for (; end < css.length; end++) {
      if (css[end] === '{') depth++;
      else if (css[end] === '}' && --depth === 0) break;
    }
    return css.slice(start, end + 1);
  });
  const collapsedBlock = desktopBlocks.find((block) => block.includes(':root[data-sidebar-collapsed="true"] .app-shell'));
  assert.ok(collapsedBlock, 'desktop collapsed navigation styles exist');

  assert.match(collapsedBlock, /--sidebar-width:\s*86px/);
  const shellRule = collapsedBlock.match(/:root\[data-sidebar-collapsed="true"\] \.app-shell\s*\{[^}]*\}/)?.[0] ?? "";
  assert.ok(shellRule, "collapsed shell rule exists");
  assert.doesNotMatch(shellRule, /padding-inline/);
  assert.match(
    collapsedBlock,
    /:is\(\s*\.category-link,\s*\.sidebar-project-link\s*\)\s*\{[^}]*justify-content:\s*flex-start;[^}]*padding-inline:\s*10px;/s,
  );
  assert.match(collapsedBlock, /\.sidebar-archived-projects > summary\s*\{[^}]*justify-content:\s*flex-start;[^}]*padding-inline:\s*8px;/s);
  assert.doesNotMatch(collapsedBlock, /\.category-link\s*\{[^}]*justify-content:\s*center/s);
  assert.doesNotMatch(collapsedBlock, /\.sidebar-project-link\s*\{[^}]*justify-content:\s*center/s);
  assert.doesNotMatch(collapsedBlock, /\.sidebar-archived-projects > summary\s*\{[^}]*justify-content:\s*center/s);
  assert.doesNotMatch(collapsedBlock, /\.sidebar-categories-title\s*\{[^}]*justify-content:\s*center/s);
  assert.doesNotMatch(collapsedBlock, /\.sidebar-projects-title-group\s*\{[^}]*justify-content:\s*center/s);
});

test('collapsed navigation hides copy without changing Material Symbol sizing or centering its remaining icons', () => {
  const css = read('static/css/app.css');
  const compactStart = css.indexOf(':root[data-sidebar-collapsed="true"] .app-shell');
  assert.ok(compactStart >= 0);
  const compactEnd = css.indexOf('\n}\n\n.project-actions-menu {', compactStart);
  assert.ok(compactEnd > compactStart);
  const compact = css.slice(compactStart, compactEnd);

  assert.match(compact, /\.category-name/);
  assert.match(compact, /\.sidebar-project-name/);
  assert.match(compact, /\.source-manage-label/);
  assert.doesNotMatch(compact, /--sidebar-icon-size\s*:/);
  assert.match(compact, /:is\([\s\S]*?\.category-link,\s*\.sidebar-project-link[\s\S]*?\)\s*\{[^}]*justify-content:\s*flex-start/s);
  assert.doesNotMatch(compact, /\.category-link\s*\{[^}]*justify-content:\s*center/s);
  assert.doesNotMatch(compact, /\.sidebar-project-link\s*\{[^}]*justify-content:\s*center/s);
  assert.doesNotMatch(compact, /\.source-manage\s*\{[^}]*justify-content:\s*center/s);
});
