import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath) => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

function initialSidebarState(storedValue, shouldThrow = false) {
  const documentElement = { dataset: {} };
  const sandbox = {
    document: { documentElement },
    localStorage: {
      getItem(key) {
        assert.equal(key, 'local-design-library-sidebar');
        if (shouldThrow) throw new Error('Storage unavailable');
        return storedValue;
      },
    },
  };

  vm.runInNewContext(read('static/js/sidebar-state.js'), sandbox);
  return (documentElement as { dataset: Record<string, string> }).dataset.sidebarCollapsed;
}

test('saved sidebar state is available before the application CSS is parsed', () => {
  const html = read('views/index.html');
  const stateScript = html.indexOf('/static/js/sidebar-state.js');
  const firstStylesheet = html.indexOf('<link rel="stylesheet"');

  assert.ok(stateScript >= 0, 'the synchronous sidebar-state script is included');
  assert.ok(stateScript < firstStylesheet, 'sidebar state is set before stylesheets load');
  assert.doesNotMatch(html.slice(stateScript, html.indexOf('>', stateScript)), /\bdefer\b/);
});

test('browser controller entrypoints keep their public URLs and first-paint execution order', () => {
  const html = read('views/index.html');
  const bootstraps = ['sidebar-state', 'gallery-density-state'];
  const firstStylesheet = html.indexOf('<link rel="stylesheet"');

  for (const name of bootstraps) {
    const scriptStart = html.indexOf(`/static/js/${name}.js`);
    assert.ok(scriptStart >= 0, name + ' bootstrap keeps its public script URL');
    assert.ok(scriptStart < firstStylesheet, name + ' runs before stylesheets');
    const openingTagStart = html.lastIndexOf('<script', scriptStart);
    const openingTagEnd = html.indexOf('>', scriptStart);
    const openingTag = html.slice(openingTagStart, openingTagEnd + 1);
    assert.doesNotMatch(openingTag, /type=["']module["']/);
    assert.doesNotMatch(openingTag, /\bdefer\b/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'static/js', name + '.js')));
  }

  for (const name of ['gallery-controls', 'grayscale-preview', 'app']) {
    const scriptStart = html.indexOf(`/static/js/${name}.js`);
    assert.ok(scriptStart >= 0, name + ' keeps its public script URL');
    const openingTagStart = html.lastIndexOf('<script', scriptStart);
    const openingTagEnd = html.indexOf('>', scriptStart);
    const openingTag = html.slice(openingTagStart, openingTagEnd + 1);
    assert.match(openingTag, /type="module"/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'static/js', name + '.js')));
  }

  assert.match(read('client/app.ts'), /from ["']\\.\\/inspector-geometry\\.js["']/);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'static/js/inspector-geometry.js')));
  assert.match(html, /src=["']\\/static\\/js\\/htmx\\.min\\.js["']/);
});

test('sidebar state restores the saved collapsed preference', () => {
  assert.equal(initialSidebarState('true'), 'true');
  assert.equal(initialSidebarState('false'), 'false');
  assert.equal(initialSidebarState(null), 'false');
});

test('sidebar state safely defaults to expanded when local storage is unavailable', () => {
  assert.equal(initialSidebarState(null, true), 'false');
});

test('collapsed styles use one root state and are scoped to desktop', () => {
  const css = read('static/css/app.css');

  assert.doesNotMatch(css, /\.app-shell\[data-sidebar-collapsed=/);
  assert.match(
    css,
    /@media \(min-width: 761px\)\s*\{[\s\S]*?:root\[data-sidebar-collapsed="true"\]\s+\.app-shell\s*\{\s*--sidebar-width:\s*86px;/,
  );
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
  mobileBlocks.forEach((block) => assert.doesNotMatch(block, /data-sidebar-collapsed/));
});

test('application toggles the same root state that controls the sidebar CSS', () => {
  const app = read('static/js/app.js');

  assert.match(app, /document\.documentElement\.dataset\.sidebarCollapsed/);
  assert.doesNotMatch(app, /shell\.dataset\.sidebarCollapsed/);
  assert.doesNotMatch(app, /savedCollapse/);
});

test('expanded footer text aligns with the standard sidebar link inset', () => {
  const css = read('static/css/app.css');

  assert.match(css, /\.sidebar-bottom\s*\{[^}]*padding:\s*10px 4px 0;/s);
  assert.match(css, /\.source-status\s*\{[^}]*padding:\s*4px 6px 8px 18px;/s);
  assert.match(css, /\.source-manage\s*\{[^}]*padding:\s*0 8px;/s);
});
