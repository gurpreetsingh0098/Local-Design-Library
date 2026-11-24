import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function formMarkup(template, className, fieldName) {
  const forms = Array.from(template.matchAll(/<form\b[\s\S]*?<\/form>/g), (match) => match[0]);
  const markup = forms.find((form) => form.includes(className) && (!fieldName || form.includes('name="' + fieldName + '"')));
  assert.ok(markup, 'expected ' + className + ' form containing ' + (fieldName || 'filter controls'));
  return markup;
}

function hiddenFieldExclusions(markup) {
  return Array.from(markup.matchAll(/input\.name != "([^"]+)"/g), (match) => match[1]);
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

test('the advanced filter form does not duplicate its own exact-format checkbox values', () => {
  const gallery = read('views/gallery.html');
  const advanced = formMarkup(gallery, 'gallery-filter-form--advanced', 'format');

  assert.ok(
    hiddenFieldExclusions(advanced).includes('format'),
    'selected format values must come from the live checkboxes, not duplicated hidden inputs',
  );
});

test('every multiselect filter form excludes its own fields from preserved hidden state', () => {
  const gallery = read('views/gallery.html');
  const expected = [
    ['gallery-filter-form--compact', 'file_type', 'file_type'],
    ['gallery-filter-form--colour', 'color', 'color'],
    ['gallery-filter-form--colour', 'color_match', 'color_match'],
    ['gallery-filter-form--colour', 'color_tolerance', 'color_tolerance'],
  ];

  expected.unshift(['gallery-filter-form--compact', 'orientation', 'orientation']);
  for (const [className, field, ownField] of expected) {
    const markup = formMarkup(gallery, className, ownField);
    assert.ok(hiddenFieldExclusions(markup).includes(field), className + ' must not duplicate ' + field);
  }

  const advanced = formMarkup(gallery, 'gallery-filter-form--advanced', 'format');
  const advancedFields = [
    'format', 'ratio_preset', 'ratio_min', 'ratio_max',
    'min_width', 'max_width', 'min_height', 'max_height', 'min_size_mb', 'max_size_mb',
    'modified_from', 'modified_to', 'source_id',
  ];
  for (const field of advancedFields) {
    assert.ok(hiddenFieldExclusions(advanced).includes(field), 'advanced form must not duplicate ' + field);
  }

  for (const quickField of ['orientation', 'file_type', 'color', 'color_match', 'color_tolerance']) {
    assert.ok(
      !hiddenFieldExclusions(advanced).includes(quickField),
      'advanced form must preserve the active quick filter ' + quickField,
    );
  }
});

test('quick filter forms preserve active More Filters selections', () => {
  const gallery = read('views/gallery.html');
  const advancedFields = [
    'format', 'ratio_preset', 'ratio_min', 'ratio_max',
    'min_width', 'max_width', 'min_height', 'max_height',
    'min_size_mb', 'max_size_mb', 'modified_from', 'modified_to', 'source_id',
  ];
  const quickForms = [
    ['gallery-filter-form--compact', 'orientation'],
    ['gallery-filter-form--compact', 'file_type'],
    ['gallery-filter-form--colour', 'color'],
  ];

  for (const [className, fieldName] of quickForms) {
    const exclusions = hiddenFieldExclusions(formMarkup(gallery, className, fieldName));
    for (const field of advancedFields) {
      assert.ok(!exclusions.includes(field), className + ' must preserve the active More Filters value ' + field);
    }
  }
});

test('orientation filter uses a combined portrait-and-landscape icon', () => {
  const gallery = read('views/gallery.html');
  const orientationTrigger = formMarkup(gallery, 'gallery-filter-form--compact', 'orientation');
  const summary = gallery.slice(gallery.indexOf('aria-label="Filter by orientation"'), gallery.indexOf('</summary>', gallery.indexOf('aria-label="Filter by orientation"')));

  assert.match(summary, /material-symbols-outlined[^>]*>screen_rotation_alt<\/span>/);
  assert.ok(orientationTrigger.includes('name="orientation"'));
});

test('the file-type badge reports how many file types are selected', () => {
  const gallery = read('views/gallery.html');
  assert.match(gallery, /{% if page\.filter_state\.fileTypes\.length %}<span class="gallery-filter-count">{{ page\.filter_state\.fileTypes\.length }}<\/span>/);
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
  assert.match(css, /\.gallery-filter-trigger:focus-visible/);
  assert.match(css, /\.gallery-filter-check:has\(input:checked\)/);
  assert.match(css, /\.gallery-filter-check:focus-within/);
  assert.match(css, /\.density-button\[aria-pressed="true"\]/);
  assert.match(css, /\.gallery-sort-form select:hover/);
});
