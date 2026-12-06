import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function filterFormMarkup(template) {
  const markup = template.match(/<form\b[^>]*class="[^"]*gallery-filter-state-form[^"]*"[^>]*>[\s\S]*?<\/form>/);
  assert.ok(markup, 'expected one shared gallery filter form');
  return markup[0];
}

function initialDensity(savedValue, shouldThrow = false) {
  const documentElement = { dataset: {} };
  const sandbox = {
    document: { documentElement },
    localStorage: {
      getItem(key) {
        assert.equal(key, 'local-design-library-density');
        if (shouldThrow) throw new Error('Storage unavailable');
        return savedValue;
      },
    },
  };
  vm.runInNewContext(read('static/js/gallery-density-state.js'), sandbox);
  return (documentElement as { dataset: Record<string, string> }).dataset.galleryDensity;
}

test('saved density is initialized before stylesheets are parsed', () => {
  const html = read('views/index.html');
  const stateScript = html.indexOf('/static/js/gallery-density-state.js');
  const firstStylesheet = html.indexOf('<link rel="stylesheet"');

  assert.ok(stateScript >= 0, 'include the early density-state script');
  assert.ok(stateScript < firstStylesheet, 'read density before CSS determines the first layout');
  assert.doesNotMatch(html.slice(stateScript, html.indexOf('>', stateScript)), /\bdefer\b/);
});

test('early density state restores valid choices and defaults safely', () => {
  assert.equal(initialDensity('roomy'), 'roomy');
  assert.equal(initialDensity('comfortable'), 'comfortable');
  assert.equal(initialDensity('compact'), 'compact');
  assert.equal(initialDensity('unknown'), 'comfortable');
  assert.equal(initialDensity(null), 'comfortable');
  assert.equal(initialDensity(null, true), 'comfortable');
});

test('first-paint density rules cover library and project grids at responsive breakpoints', () => {
  const css = read('static/css/app.css');
  assert.match(css, /:root\[data-gallery-density="roomy"\] \.gallery-grid/);
  assert.match(css, /:root\[data-gallery-density="compact"\] \.gallery-grid/);
  assert.match(css, /:root\[data-gallery-density="roomy"\] \.project-image-grid/);
  assert.match(css, /:root\[data-gallery-density="compact"\] \.project-image-grid/);
  assert.match(css, /@media \(min-width: 1680px\)[\s\S]*?:root\[data-gallery-density="roomy"\] \.gallery-grid/);
  assert.match(css, /@media \(max-width: 1260px\)[\s\S]*?:root\[data-gallery-density="compact"\] \.gallery-grid/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*?:root\[data-gallery-density="roomy"\] \.gallery-grid/);
  assert.match(css, /@media \(max-width: 520px\)[\s\S]*?:root\[data-gallery-density="comfortable"\] \.gallery-grid/);
});

test('density selection synchronizes the page-wide first-paint state without changing the generated React bundle', () => {
  const app = read('static/js/app.js');
  const component = read('ui/src/components/density-control.tsx');

  assert.match(component, /useState<GalleryDensity>\(readDensity\)/);
  assert.match(component, /localStorage\.setItem\(STORAGE_KEY, density\)/);
  assert.match(app, /document\.addEventListener\("click", \(event\) => \{[\s\S]*?closest\("\.gallery-density \.density-button"\)/);
  assert.match(app, /const density = \["roomy", "comfortable", "compact"\]\[index\]/);
  assert.match(app, /document\.documentElement\.dataset\.galleryDensity = density/);
});

test('filter and toolbar controls share polished interactive states', () => {
  const css = read('static/css/app.css');
  assert.match(css, /\.gallery-filter-state-form\s*\{[^}]*display:\s*flex[^}]*min-width:\s*0/);
  assert.match(css, /\.gallery-filter-trigger:focus-visible/);
  assert.match(css, /\.gallery-filter-backdrop/);
  assert.match(css, /\.gallery-filter-form--panel/);
  assert.match(css, /\.gallery-filter-check:has\(input:checked\)/);
  assert.match(css, /\.gallery-filter-check:focus-within/);
  assert.match(css, /\.density-button\[aria-pressed="true"\]/);
  assert.match(css, /\.gallery-sort-trigger:hover/);
});


test('gallery filters share one grouped panel and one persistent Apply/Reset footer', () => {
  const gallery = read('views/gallery.html');
  const form = filterFormMarkup(gallery);
  const disclosures = form.match(/<details/g) || [];
  assert.equal(disclosures.length, 1, 'all filter groups belong to one disclosure');

  assert.match(form, /gallery-filter-disclosure--panel/);
  assert.ok(form.includes('<summary class="gallery-filter-trigger">'));
  assert.ok(form.includes('<span>Filters</span>'));
  assert.doesNotMatch(form, /<summary class="gallery-filter-trigger"[^>]*aria-label=/);
  assert.match(form, /class="gallery-filter-form gallery-filter-form--panel"/);
  for (const legend of [
    'Shape and dimensions',
    'Colour',
    'File type and format',
    'File size and modified date',
    'Source folders',
  ]) {
    assert.ok(form.includes('<legend>' + legend + '</legend>'), 'panel includes ' + legend);
  }

  const applyButtons = form.match(/<button[^>]*type="submit"/g) || [];
  assert.equal(applyButtons.length, 1, 'the panel has exactly one Apply action');
  assert.match(form, /class="gallery-filter-reset"/);
  assert.equal((form.match(/data-gallery-filter-close/g) || []).length, 2, 'mobile backdrop and panel close action are present');
});

test('gallery cards retain reserved dimensions and first-image loading priority', () => {
  const imageCard = read('views/macros/image-card.html');
  assert.ok(imageCard.includes('width="{{ image.width }}" height="{{ image.height }}"'));
  assert.match(imageCard, /loading="eager" fetchpriority="high"/);
  assert.match(imageCard, /loading="lazy"[^>]*decoding="async"/);
});


test("Sort By keeps a native form value and exposes an accessible animated listbox", () => {
  const gallery = read("views/gallery.html");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.match(gallery, /<input type="hidden" id="gallery-sort" name="sort" value="{{ page\.sort }}" data-gallery-sort>/);
  assert.match(gallery, /role="combobox"[^>]*data-gallery-sort-trigger/);
  assert.match(gallery, /role="listbox"[^>]*data-gallery-sort-options/);
  assert.equal((gallery.match(/data-gallery-sort-option\b/g) || []).length, 1,
    "the option data attribute appears on each option and the template loop");
  assert.match(gallery, /data-value="{{ option\.value }}"/);
  for (const value of ["name", "name_desc", "changed", "size"]) {
    assert.ok(gallery.includes('value:"' + value + '"'), "the sort option " + value + " is retained");
  }

  for (const key of ["ArrowDown", "ArrowUp", "Home", "End", "Escape", "aria-activedescendant"]) {
    assert.ok(client.includes(key), "the custom combobox handles " + key);
  }
  assert.match(client, /input\.dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/);
  assert.match(css, /\.gallery-sort-options:popover-open/);
  assert.match(css, /\.gallery-sort-option\[aria-selected="true"\]/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.gallery-sort-options/);
});


test('opening Filters does not automatically focus the colour HEX editor', () => {
  const client = read('client/gallery-controls.ts');
  const gallery = read('views/gallery.html');

  assert.equal(client.includes('disclosure.addEventListener("toggle"'), false,
    'the outer Filters disclosure does not own Colour editor focus');
  assert.equal(client.includes('hexInput.focus({ preventScroll: true })'), false,
    'the HEX field focuses only through explicit user interaction');
  assert.equal(gallery.includes('<summary class="gallery-filter-trigger" aria-label="Open library filters">'), false,
    'the native summary uses its visible Filters label and disclosure state');
});

test('filter form typography and touch targets follow the shared control contract', () => {
  const css = read('static/css/app.css');

  assert.ok(css.includes('.gallery-filter-section > label, .gallery-filter-pair > label { display: grid; min-width: 0; gap: 6px; color: var(--ink-soft); font-size: 12px;'),
    'filter field labels remain comfortably readable');
  assert.ok(css.includes('.gallery-filter-section select, .gallery-filter-section input:not([type="checkbox"]) { width: 100%; min-width: 0; min-height: 40px;'),
    'filter controls provide a 40px desktop baseline');
  assert.ok(css.includes('@media (max-width: 760px), (pointer: coarse) {'),
    'mobile and coarse-pointer controls receive touch sizing');
  assert.ok(css.includes('  .gallery-filter-trigger,\n  .gallery-filter-section .gallery-filter-check,'),
    'the Filters trigger and choice rows share the touch-size rule');
});
