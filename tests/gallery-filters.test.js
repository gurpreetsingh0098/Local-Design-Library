'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildGalleryFilterWhere, countActiveGalleryFilters, normalizeGalleryFilters, serializeGalleryFilters } = require('../gallery-filters');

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
