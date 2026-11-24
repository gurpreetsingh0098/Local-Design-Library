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

test('all quick and More filters submit one shared complete filter state', () => {
  const gallery = read('views/gallery.html');
  const form = filterFormMarkup(gallery);

  assert.equal((gallery.match(/<form\b[^>]*gallery-filter-state-form/g) || []).length, 1);
  const formContents = form.slice(form.indexOf('>') + 1, form.lastIndexOf('</form>'));
  assert.doesNotMatch(formContents, /<form\b/, 'filter controls must not contain nested independent forms');

  for (const field of [
    'orientation', 'file_type', 'color', 'color_match', 'color_tolerance',
    'ratio_preset', 'ratio_min', 'ratio_max', 'min_width', 'max_width',
    'min_height', 'max_height', 'format', 'min_size_mb', 'max_size_mb',
    'modified_from', 'modified_to', 'source_id',
  ]) {
    assert.ok(form.includes('name="' + field + '"'), 'shared form must submit ' + field);
  }

  const applyButtons = Array.from(form.matchAll(/<button\b[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/g));
  assert.equal(applyButtons.length, 1, 'the unified panel has one Apply action');
  assert.equal((form.match(/type="submit" formnovalidate/g) || []).length, 1, 'Apply bypasses unrelated custom HEX editor validation');
  assert.match(form, /name="q"/);
  assert.match(form, /name="category"/);
  assert.match(form, /name="sort"/);
});

test('filter panels do not mirror other filter groups through hidden-field exclusion lists', () => {
  const gallery = read('views/gallery.html');
  const form = filterFormMarkup(gallery);

  assert.doesNotMatch(form, /input\.name\s*!=/);
  assert.doesNotMatch(form, /page\.filter_hidden_inputs/);
  assert.match(form, /name="color" value="{{ color }}" data-gallery-selected-color/);
  assert.doesNotMatch(form, /<input type="hidden" name="(?:orientation|file_type|format|ratio_preset|min_width|max_width|min_height|max_height|min_size_mb|max_size_mb|modified_from|modified_to|source_id)"/);
});

test('orientation retains the combined portrait-and-landscape icon in its group', () => {
  const gallery = read('views/gallery.html');
  const shapeGroup = gallery.slice(gallery.indexOf('<legend>Shape and dimensions</legend>'), gallery.indexOf('</fieldset>', gallery.indexOf('<legend>Shape and dimensions</legend>')));
  assert.ok(shapeGroup.includes('gallery-filter-field-label--icon'));
  assert.ok(shapeGroup.indexOf('gallery-filter-field-label--icon') < shapeGroup.indexOf('screen_rotation_alt'));
  assert.ok(shapeGroup.includes('name="orientation"'));
});

test('the Filters trigger reports the active filter group count', () => {
  const gallery = read('views/gallery.html');
  assert.ok(gallery.includes('{% if page.filter_count %}<span class="gallery-filter-count">{{ page.filter_count }}</span>'));
});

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
  assert.match(css, /\.gallery-sort-form select:hover/);
});


test('gallery filters share one grouped panel and one persistent Apply/Reset footer', () => {
  const gallery = read('views/gallery.html');
  const form = filterFormMarkup(gallery);
  const disclosures = form.match(/<details/g) || [];
  assert.equal(disclosures.length, 1, 'all filter groups belong to one disclosure');

  assert.match(form, /gallery-filter-disclosure--panel/);
  assert.match(form, /aria-label="Open library filters"/);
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

test('filter panel reset clears filter groups while retaining search, category and sorting', () => {
  const server = read('server.ts');
  assert.ok(server.includes('clear_filter_groups_href: queryHref("/", { q, category, sort: sortParam })'));
  assert.ok(server.includes('clear_filter_groups_partial_href: queryHref("/gallery", { q, category, sort: sortParam })'));
});

test('unified filter panel has the mobile sheet and backdrop styles', () => {
  const css = read('static/css/app.css');
  assert.ok(css.includes('.gallery-filter-backdrop'));
  assert.ok(css.includes('.gallery-filter-disclosure--panel[open]'));
  assert.ok(css.includes('.gallery-filter-form--panel'));
  assert.ok(css.includes('position: fixed'));
});

test('filter panel close controls close the disclosure and restore focus to its trigger', () => {
  const app = read('client/app.ts');
  assert.ok(app.includes('closest("[data-gallery-filter-close]")'));
  assert.ok(app.includes('disclosure.open = false'));
  assert.ok(app.includes('querySelector<HTMLElement>(":scope > summary")?.focus()'));
});

test('gallery cards retain reserved dimensions and first-image loading priority', () => {
  const galleryItems = read('views/gallery_items.html');
  assert.ok(galleryItems.includes('width="{{ image.width }}" height="{{ image.height }}"'));
  assert.match(galleryItems, /loading="eager" fetchpriority="high"/);
  assert.ok(galleryItems.includes('loading="lazy"{% endif %} decoding="async"'));
});
