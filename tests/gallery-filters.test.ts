import { buildGalleryFilterWhere, countActiveGalleryFilters, normalizeGalleryFilters, serializeGalleryFilters, serializeQuickGalleryFilters } from '../src/catalog/gallery-filters.ts';
import { DEFAULT_GALLERY_COLOR_PALETTE } from '../src/catalog/gallery-filters.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
test('normalizes repeated values and removes duplicates', () => {
  const f = normalizeGalleryFilters({ orientation:'landscape', ratio_preset:'16:9', file_type:['raster','vector','raster'], format:['png','webp','exe'], source_id:['2','1','2'] }, [1,2,3]);
  assert.equal(f.orientation,'landscape'); assert.equal(f.ratioPreset,'16:9');
  assert.deepEqual(f.fileTypes,['raster','vector']); assert.deepEqual(f.formats,['PNG','WEBP']);
  assert.deepEqual(f.sourceIds,[2,1]); assert.equal(f.sourceFilterActive,true);
});
test('source IDs are limited to the visible and available-source allow-list', () => {
  const f=normalizeGalleryFilters({source_id:['999','0','abc']},[1,2]);
  assert.deepEqual(f.sourceIds,[]); assert.equal(f.sourceFilterActive,false);
  assert.match(f.errors.join(' '),/no longer available/i);
});
test('builds parameterized orientation, ratio and dimension predicates', () => {
  const f=normalizeGalleryFilters({orientation:'panorama',ratio_preset:'16:9',min_width:'1920',max_height:'1200'});
  const w=buildGalleryFilterWhere(f);
  assert.ok(w.conditions.some(x=>x.includes('i.width / i.height >= 2')));
  assert.ok(w.conditions.some(x=>x.includes('(i.width / i.height) >= ?')));
  assert.ok(w.conditions.some(x=>x.includes('i.width >= ?')));
  assert.ok(w.values.includes(1920)&&w.values.includes(1200));
});
test('formats within a group use OR while file type and format groups use AND', () => {
  const w=buildGalleryFilterWhere(normalizeGalleryFilters({file_type:['raster'],format:['png','webp']}));
  assert.equal(w.conditions.length,2); assert.ok(w.conditions.every(x=>x.includes('i.extension IN')));
  assert.ok(w.values.includes('PNG')&&w.values.includes('WEBP'));
});
test('uses exact byte bounds and an inclusive calendar-date range', () => {
  const w=buildGalleryFilterWhere(normalizeGalleryFilters({min_size_mb:'1.5',max_size_mb:'8',modified_from:'2026-01-10',modified_to:'2026-01-12'}));
  assert.deepEqual(w.values,['1572864','8388608',String(BigInt(Date.parse('2026-01-10T00:00:00.000Z'))*1000000n),String(BigInt(Date.parse('2026-01-13T00:00:00.000Z'))*1000000n)]);
  assert.ok(w.conditions.includes('i.modified_ns < ?'));
});
test('clears reversed ranges and reports validation errors', () => {
  const f=normalizeGalleryFilters({min_width:'3000',max_width:'1000',min_size_mb:'12',max_size_mb:'2',modified_from:'2026-02-01',modified_to:'2026-01-01'});
  const w=buildGalleryFilterWhere(f); assert.ok(f.errors.length>=3);
  assert.ok(!w.conditions.some(x=>x.includes('i.width'))); assert.ok(!w.conditions.some(x=>x.includes('i.size_bytes'))); assert.ok(!w.conditions.some(x=>x.includes('i.modified_ns')));
});
test('serializes repeated query values and counts active filter groups', () => {
  const f=normalizeGalleryFilters({format:['png','webp'],source_id:['1','2']},[1,2]);
  const state=serializeGalleryFilters(f); assert.deepEqual(state.format,['PNG','WEBP']); assert.deepEqual(state.source_id,[1,2]);
  assert.equal(countActiveGalleryFilters(f),2);
});
test('rejects unknown orientation, ratio and unsupported extension values', () => {
  const f=normalizeGalleryFilters({orientation:'diagonal',ratio_preset:'21:9',format:['EXE','PNG']});
  assert.equal(f.orientation,''); assert.equal(f.ratioPreset,''); assert.deepEqual(f.formats,['PNG']); assert.equal(f.errors.length,2);
});


test('normalizes custom HEX values, removes duplicates, and enforces five colours', () => {
  const f = normalizeGalleryFilters({
    color: ['#ff8800', '336699', '#FF8800', '#AABBCC', '#112233', '#445566', '#778899'],
    color_match: 'all',
    color_tolerance: '12.5',
  });
  assert.deepEqual(f.colors, ['#FF8800', '#336699', '#AABBCC', '#112233', '#445566']);
  assert.equal(f.colorMatch, 'all');
  assert.equal(f.colorTolerance, '12.5');
  assert.match(f.errors.join(' '), /no more than five/i);
});

test('rejects malformed HEX colours and resets invalid colour mode or tolerance', () => {
  const f = normalizeGalleryFilters({
    color: ['#12AB', 'javascript:alert(1)'],
    color_match: 'nearest',
    color_tolerance: '80',
  });
  assert.deepEqual(f.colors, []);
  assert.match(f.errors.join(' '), /six-digit HEX/i);

  const withValidColor = normalizeGalleryFilters({
    color: ['#123456'],
    color_match: 'nearest',
    color_tolerance: '80',
  });
  assert.equal(withValidColor.colorMatch, 'any');
  assert.equal(withValidColor.colorTolerance, '8');
  assert.match(withValidColor.errors.join(' '), /matching mode/i);
  assert.match(withValidColor.errors.join(' '), /tolerance/i);
});

test('uses OR semantics for Any and independent palette matches for All', () => {
  const any = buildGalleryFilterWhere(normalizeGalleryFilters({
    color: ['#FF0000', '#00FF00'],
    color_match: 'any',
    color_tolerance: '8',
  }));
  assert.equal(any.conditions.length, 1);
  assert.match(any.conditions[0], /EXISTS[\s\S]* OR /);
  assert.equal(any.values.length, 8);

  const all = buildGalleryFilterWhere(normalizeGalleryFilters({
    color: ['#FF0000', '#00FF00'],
    color_match: 'all',
    color_tolerance: '8',
  }));
  assert.equal(all.conditions.length, 2);
  assert.ok(all.conditions.every((condition) => condition.startsWith('EXISTS')));
  assert.equal(all.values.length, 8);
  assert.ok(Math.abs(Number(all.values[3]) - 0.0064) < 1e-10);
});

test('serializes repeated colour values and counts one active group', () => {
  const f = normalizeGalleryFilters({
    color: ['#123456', '#ABCDEF'],
    color_match: 'all',
    color_tolerance: '10',
  });
  const state = serializeGalleryFilters(f);
  assert.deepEqual(state.color, ['#123456', '#ABCDEF']);
  assert.equal(state.color_match, 'all');
  assert.equal(state.color_tolerance, '10');
  assert.equal(countActiveGalleryFilters(f), 1);
});


test('quick-filter serialization preserves only controls outside the advanced filter panel', () => {
  const filters = normalizeGalleryFilters({
    orientation: 'portrait',
    ratio_preset: '16:9',
    min_width: '1200',
    file_type: ['raster'],
    format: ['PNG'],
    min_size_mb: '2',
    modified_from: '2026-01-01',
    source_id: ['7'],
    color: ['#123456', '#ABCDEF'],
    color_match: 'all',
    color_tolerance: '12',
  }, [7]);
  assert.deepEqual(serializeQuickGalleryFilters(filters), {
    orientation: 'portrait',
    file_type: ['raster'],
    color: ['#123456', '#ABCDEF'],
    color_match: 'all',
    color_tolerance: '12',
  });
});


test('provides a fixed set of valid predefined gallery colour swatches', () => {

  assert.equal(DEFAULT_GALLERY_COLOR_PALETTE.length, 12);
  assert.ok(DEFAULT_GALLERY_COLOR_PALETTE.every((value) => /^#[0-9A-F]{6}$/.test(value)));
  assert.equal(new Set(DEFAULT_GALLERY_COLOR_PALETTE).size, DEFAULT_GALLERY_COLOR_PALETTE.length);
});


test('renders gallery colour swatches with CSP-safe SVG fill attributes', () => {


  const galleryTemplate = readFileSync(join(__dirname, '../views/gallery.html'), 'utf8');
  const controlsScript = readFileSync(join(__dirname, '../static/js/gallery-controls.js'), 'utf8');

  assert.match(galleryTemplate, /<circle[^>]+fill="{{ swatch }}"/);
  assert.match(galleryTemplate, /<circle[^>]+fill="#808080"/);
  assert.match(galleryTemplate, /data-gallery-color-count>{{ page\.filter_state\.colors\.length }}<\/strong> of 5 selected/);
  assert.match(galleryTemplate, /aria-pressed="{% if swatch in page\.filter_state\.colors %}true/);
  assert.match(galleryTemplate, /gallery-color-swatch-check/);
  assert.doesNotMatch(galleryTemplate, /data-gallery-selected-swatches|data-gallery-remove-selected-color|Selected colours/);
  assert.doesNotMatch(galleryTemplate, /style=["']background-color/);
  assert.ok(controlsScript.includes('const SVG_NS = "http://www.w3.org/2000/svg"'));
  assert.doesNotMatch(controlsScript, /readStoredGalleryState|writeStoredGalleryState|restoreGalleryLocation|rememberGalleryLocation|applyStoredFiltersToOtherPageNavigation/);
  assert.match(controlsScript, /removeItem\("folio\.gallery\.last-gallery-state\.v1"\)/);
  assert.ok(controlsScript.includes("initColorPickers(document)"));
  assert.ok(controlsScript.includes("htmx:afterSwap"));
});

test('gallery select controls define consistent chevron spacing', () => {


  const css = readFileSync(join(__dirname, '../static/css/app.css'), 'utf8');
  assert.match(css, /\.gallery-filter-section select,[\s\S]*?padding-right:\s*36px/);
  assert.match(css, /background-position:\s*right 12px center/);
});


test('reinitializes colour picker controls from the live document after HTMX outerHTML swaps', () => {


  const controlsScript = readFileSync(join(__dirname, '../static/js/gallery-controls.js'), 'utf8');

  assert.match(controlsScript, /document\.addEventListener\(["']htmx:afterSwap["'],\s*\(\)\s*=>/);
  assert.match(controlsScript, /document\.addEventListener\(["']htmx:afterSwap["'][\s\S]*?initColorPickers\(document\)/);
  assert.doesNotMatch(
    controlsScript,
    /htmx:afterSwap[\s\S]{0,180}initColorPickers\(event\.detail\?\.target/,
  );
  assert.match(controlsScript, /const renderCustomSwatches = \(\) =>/);
  assert.match(controlsScript, /customGroup\.hidden = colors\.length === 0/);
});


test('mobile gallery Filters sheet disables desktop anchor positioning', () => {
  const css = readFileSync(join(__dirname, '../static/css/app.css'), 'utf8');
  const panelStart = css.lastIndexOf('.gallery-filter-disclosure--panel[open] .gallery-filter-form--panel {');
  assert.notEqual(panelStart, -1, 'mobile Filters panel override must exist');
  const mobileStart = css.lastIndexOf('@media (max-width: 760px)', panelStart);
  assert.notEqual(mobileStart, -1, 'mobile Filters panel override must be inside the mobile media query');
  const panelEnd = css.indexOf('}', panelStart);
  assert.notEqual(panelEnd, -1, 'mobile Filters panel rule must be closed');
  const panelRule = css.slice(panelStart, panelEnd + 1);
  assert.match(panelRule, /position-anchor:\s*none/);
  assert.match(panelRule, /position-area:\s*none/);
  assert.match(panelRule, /position-try-fallbacks:\s*none/);
  assert.match(panelRule, /margin:\s*0/);
});
