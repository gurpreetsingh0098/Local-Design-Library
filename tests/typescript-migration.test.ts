const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('Node entry points use native TypeScript on the supported runtime', () => {
  const manifest = JSON.parse(read('package.json'));
  assert.equal(manifest.main, 'server.ts');
  assert.equal(manifest.scripts.start, 'node server.ts');
  assert.equal(manifest.scripts['index:batch'], 'node scripts/index-batch.ts');
  assert.equal(manifest.scripts['import:sqlite'], 'node scripts/import-sqlite.ts');
  assert.match(manifest.engines.node, />=24\.15/);
  for (const file of ['server.ts', 'database.ts', 'projects.ts', 'scripts/index-batch.ts', 'scripts/import-sqlite.ts']) {
    assert.equal(fs.existsSync(path.join(root, file)), true, file + ' should exist');
  }
  for (const file of ['server.js', 'database.js', 'projects.js', 'scripts/index-batch.js', 'scripts/import-sqlite.js']) {
    assert.equal(fs.existsSync(path.join(root, file)), false, file + ' should not remain as an application source file');
  }
});


test('local startup validates and builds both generated asset sets before launching the TypeScript server', () => {
  const start = read('Start.bat');
  assert.match(start, /node server\.ts/);
  assert.match(start, /npm run build:browser/);
  assert.match(start, /npm run build:ui/);
  const managerSkip = start.match(/if defined FOLIO_MANAGER \([\s\S]*?goto assets_ready/);
  assert.ok(managerSkip, 'Folio Manager may skip builds only after checking the complete asset set');
  assert.match(managerSkip[0], /static\\ui\\app\.js/);
  assert.match(managerSkip[0], /static\\js\\app\.js/);
  assert.match(managerSkip[0], /static\\js\\inspector-geometry\.js/);
});

test('TypeScript compiler checks server and React UI without emitting files', () => {
  const server = JSON.parse(read('tsconfig.json'));
  const ui = JSON.parse(read('ui/tsconfig.json'));
  assert.equal(server.compilerOptions.noEmit, true);
  assert.equal(server.compilerOptions.module, 'NodeNext');
  assert.equal(server.compilerOptions.moduleResolution, 'NodeNext');
  assert.equal(server.compilerOptions.erasableSyntaxOnly, true);
  assert.equal(server.compilerOptions.allowImportingTsExtensions, true);
  assert.equal(ui.compilerOptions.noEmit, true);
  assert.equal(ui.compilerOptions.jsx, 'react-jsx');
  assert.equal(ui.compilerOptions.moduleResolution, 'Bundler');
  const manifest = JSON.parse(read('package.json'));
  assert.match(manifest.scripts.typecheck, /typecheck:server/);
  assert.match(manifest.scripts.typecheck, /typecheck:ui/);
  assert.match(manifest.scripts.check, /typecheck/);
});

test('browser TypeScript sources build to the existing classic-script URLs', () => {
  const entries = [
    'app', 'gallery-controls', 'gallery-density-state',
    'grayscale-preview', 'inspector-geometry', 'sidebar-state',
  ];
  for (const entry of entries) {
    assert.equal(fs.existsSync(path.join(root, 'static/ts', entry + '.ts')), true, entry + ' TypeScript source should exist');
    assert.equal(fs.existsSync(path.join(root, 'static/js', entry + '.js')), true, entry + ' generated script should exist');
  }
  const workflow = read('.github/workflows/sync-generated-ui.yml');
  assert.match(workflow, /npm run build:browser/);
  assert.match(workflow, /npm run build:ui/);
});

test('pre-paint browser scripts remain blocking before stylesheets', () => {
  const html = read('views/index.html');
  const sidebar = html.indexOf('<script src="/static/js/sidebar-state.js');
  const density = html.indexOf('<script src="/static/js/gallery-density-state.js');
  const stylesheet = html.indexOf('<link rel="stylesheet"');
  assert.ok(sidebar >= 0 && sidebar < stylesheet);
  assert.ok(density >= 0 && density < stylesheet);
  assert.match(html.slice(sidebar, html.indexOf('>', sidebar)), /sidebar-state\.js/);
  assert.match(html.slice(density, html.indexOf('>', density)), /gallery-density-state\.js/);
  assert.doesNotMatch(html.slice(sidebar, html.indexOf('>', sidebar)), /\bdefer\b|\basync\b/);
  assert.doesNotMatch(html.slice(density, html.indexOf('>', density)), /\bdefer\b|\basync\b/);
});
