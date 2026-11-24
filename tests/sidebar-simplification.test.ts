import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath) => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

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
