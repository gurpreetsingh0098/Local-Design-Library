import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('gallery filters are not restored from browser storage after a reload', () => {
  const controls = read('static/js/gallery-controls.js');
  const app = read('static/js/app.js');

  assert.match(controls, /removeItem\("folio\.gallery\.last-gallery-state\.v1"\)/);
  assert.doesNotMatch(controls, /GALLERY_STATE_KEY|readStoredGalleryState|writeStoredGalleryState|restoreGalleryLocation|rememberGalleryLocation/);
  assert.doesNotMatch(app, /current\.searchParams\.getAll\(name\)/);
  assert.match(app, /currentGalleryFilterParams\(\)/);
});

test('category links use clean browser hrefs and current in-page filter values for HTMX', () => {
  const server = read('server.ts');
  const app = read('static/js/app.js');
  const view = read('views/index.html');

  assert.match(server, /href: queryHref\("\/", cleanParams\),\s*partial_href: queryHref\("\/gallery", params\)/);
  assert.match(app, /function currentGalleryFilterParams\(\)/);
  assert.match(app, /filterParams\.getAll\(name\)/);
  assert.match(view, /<a class="brand" href="\/" aria-label="Folio home">/);
  assert.ok(view.indexOf('class="brand-row"') < view.indexOf('<nav class="sidebar-nav"'));
  assert.doesNotMatch(view.slice(view.indexOf('<header class="topbar">'), view.indexOf('</header>')), /topbar-brand/);
});

test('filter and sort responses update the address bar with a filter-free canonical URL', () => {
  const server = read('server.ts');
  const app = read('static/js/app.js');
  const gallery = read('views/gallery.html');
  const index = read('views/index.html');

  assert.match(server, /clean_url: queryHref\("\/", cleanQuery\)/);
  assert.match(gallery, /data-clean-url="{{ page\.clean_url }}"/);
  assert.match(app, /function pushCleanGalleryUrl\(\)/);
  assert.match(app, /function replaceLegacyGalleryUrl\(\)/);
  assert.match(app, /history\.replaceState\(history\.state, "", targetPath\)/);
  assert.match(index, /hx-trigger="[^"]*, submit"/);
  assert.match(app, /const isGalleryPage = location\.pathname === "\/" \|\| location\.pathname === "\/gallery"/);
  assert.ok(app.includes('const isImagePage = /^\\/images\\/\\d+$/.test(location.pathname);'));
  assert.match(app, /galleryFilterParameterNames\.forEach\(\(name\) => target\.searchParams\.delete\(name\)\)/);
  assert.match(app, /window\.htmx\.pushUrl\(targetPath\)/);
  assert.match(index, /hx-push-url="false"/);
  assert.doesNotMatch(gallery, /hx-push-url="{{/);
});

test('full page requests ignore legacy filter query parameters', () => {
  const server = read('server.ts');

  assert.match(server, /pageData\(req\.query\.q, req\.query\.category, 0, req\.query\.sort, isHtmx\(req\) \? req\.query : \{\}\)/);
  assert.match(server, /pageData\(req\.query\.q, req\.query\.category, req\.query\.offset, req\.query\.sort, isHtmx\(req\) \? req\.query : \{\}\)/);
});

test('image inspection keeps filter values in its request only, not its browser URL', () => {
  const server = read('server.ts');
  const galleryItems = read('views/gallery_items.html');
  const inspector = read('views/inspector.html');

  assert.match(server, /detail_url: queryHref\('\/images\/' \+ row\.id,[\s\S]*?detail_request_url: queryHref\('\/images\/' \+ row\.id/);
  assert.match(galleryItems, /href="{{ image\.detail_url }}" hx-get="{{ image\.detail_request_url }}"/);
  assert.match(inspector, /href="{{ image\.previous_url }}" hx-get="{{ image\.previous_request_url }}"/);
  assert.match(inspector, /href="{{ image\.next_url }}" hx-get="{{ image\.next_request_url }}"/);
});

test('category navigation preserves applied filter values from the hidden gallery state', () => {
  const gallery = read('views/gallery.html');
  const app = read('static/js/app.js');

  assert.match(gallery, /<form hidden data-gallery-state-form>/);
  assert.doesNotMatch(gallery, /gallery-filter-form--compact" data-gallery-state-form/);
  assert.match(app, /new FormData\(form\)/);
  assert.match(app, /for \(const name of galleryFilterParameterNames\)/);
});
