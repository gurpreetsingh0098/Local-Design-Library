'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildSmartCollectionQuery,
  emptyFilters,
  parseStoredFilters,
  validateFilters,
  validateSmartCollection,
} = require('../smart-collections');

test('validates and normalizes a saved collection and its filter set', () => {
  const result = validateSmartCollection({
    name: '  Wide   PNG references ',
    description: ' A useful set ',
    query: 'hero',
    extension: 'png',
    min_width: '1600',
    min_height: '900',
    modified_within_days: '30',
    sort: 'changed',
  });

  assert.equal(result.error, undefined);
  assert.equal(result.value.name, 'Wide PNG references');
  assert.equal(result.value.description, 'A useful set');
  assert.equal(result.value.filters.extension, 'PNG');
  assert.equal(result.value.filters.min_width, 1600);
  assert.equal(result.value.filters.min_height, 900);
  assert.equal(result.value.filters.modified_within_days, 30);
  assert.equal(result.value.filters.sort, 'changed');
});

test('rejects invalid numeric ranges and inverted dimensions or file sizes', () => {
  assert.match(validateFilters({ min_width: '0' }).error, /min width/i);
  assert.match(validateFilters({ min_width: '1800', max_width: '1200' }).error, /minimum width/i);
  assert.match(validateFilters({ min_height: '1200', max_height: '900' }).error, /minimum height/i);
  assert.match(validateFilters({ min_size_mb: '10', max_size_mb: '2' }).error, /minimum file size/i);
  assert.match(validateFilters({ modified_within_days: '4000' }).error, /modified within days/i);
  assert.match(validateFilters({ min_rating: '6' }).error, /min rating/i);
  assert.match(validateFilters({ color_label: 'pink' }).error, /colour label/i);
});

test('allows only supported extensions and predefined sort orders', () => {
  assert.match(validateFilters({ extension: 'SVG' }).error, /supported image format/i);
  assert.match(validateFilters({ sort: 'name; DROP TABLE images' }).error, /sort order/i);
  assert.equal(validateFilters({ extension: 'webp' }).value.extension, 'WEBP');
});

test('rejects invalid collection names and overly long descriptions', () => {
  assert.match(validateSmartCollection({ name: '  ' }).error, /collection name/i);
  assert.match(validateSmartCollection({ name: 'x'.repeat(81) }).error, /80 characters/i);
  assert.match(validateSmartCollection({ name: 'Valid', description: 'x'.repeat(501) }).error, /500 characters/i);
});

test('builds parameterized SQL for all indexed metadata rules', () => {
  const now = 1700000000000;
  const filters = {
    query: 'hero',
    category: "Editorial' OR 1=1",
    extension: 'PNG',
    source_id: 2,
    project_id: 4,
    tag_id: 6,
    min_rating: 4,
    color_label: 'green',
    favorites_only: true,
    min_width: 1200,
    max_width: 2400,
    min_height: 800,
    max_height: 1800,
    modified_within_days: 7,
    min_size_mb: 1.5,
    max_size_mb: 12,
    sort: 'size',
  };
  const query = buildSmartCollectionQuery(filters, [1, 2], now);

  assert.ok(query.whereSql.includes('i.source_id IN (?,?)'));
  assert.ok(query.whereSql.includes('i.category = ?'));
  assert.ok(query.whereSql.includes('i.extension = ?'));
  assert.ok(query.whereSql.includes('EXISTS (SELECT 1 FROM project_images'));
  assert.ok(query.whereSql.includes('EXISTS (SELECT 1 FROM image_tags'));
  assert.ok(query.whereSql.includes('EXISTS (SELECT 1 FROM image_metadata im WHERE im.image_id = i.id AND im.rating >= ?'));
  assert.ok(query.whereSql.includes("COALESCE((SELECT im.color_label FROM image_metadata im WHERE im.image_id = i.id), 'none') = ?"));
  assert.ok(query.whereSql.includes('EXISTS (SELECT 1 FROM image_metadata im WHERE im.image_id = i.id AND im.is_favorite = 1)'));
  assert.ok(query.whereSql.includes('i.width >= ?'));
  assert.ok(query.whereSql.includes('i.width > 0 AND i.width <= ?'));
  assert.ok(query.whereSql.includes('i.height >= ?'));
  assert.ok(query.whereSql.includes('i.height > 0 AND i.height <= ?'));
  assert.ok(query.whereSql.includes('i.modified_ns >= ?'));
  assert.ok(query.whereSql.includes('i.size_bytes >= ?'));
  assert.ok(query.whereSql.includes('i.size_bytes <= ?'));
  assert.ok(!query.whereSql.includes("Editorial' OR 1=1"));
  assert.ok(query.orderBy.endsWith('i.size_bytes DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC'));
  assert.deepEqual(query.whereValues.slice(0, 2), [1, 2]);
  assert.ok(query.whereValues.includes("Editorial' OR 1=1"));
  assert.ok(query.whereValues.includes(6));
  assert.ok(query.whereValues.includes(4));
  assert.ok(query.whereValues.includes('green'));
  assert.ok(query.whereValues.includes('1500000'));
  assert.ok(query.whereValues.includes('12000000'));
  assert.ok(query.whereValues.includes(String(BigInt(now - 7 * 86400000) * 1000000n)));
  assert.ok(query.orderValues.length > 0);
});

test('returns a no-match predicate when no connected source is available', () => {
  const query = buildSmartCollectionQuery(emptyFilters(), []);
  assert.equal(query.whereSql, '1 = 0');
  assert.deepEqual(query.whereValues, []);
});

test('falls back safely when stored filter JSON is malformed or invalid', () => {
  assert.deepEqual(parseStoredFilters('{bad json'), emptyFilters());
  assert.deepEqual(parseStoredFilters({ extension: 'EXE', sort: 'unsafe' }), emptyFilters());
});


test('normalizes favorites-only rule and includes it in collection summaries', () => {
  const result = validateFilters({ favorites_only: '1' });
  assert.equal(result.error, undefined);
  assert.equal(result.value.favorites_only, true);
  assert.equal(validateFilters({ favorites_only: 'invalid' }).error !== undefined, true);
  assert.equal(emptyFilters().favorites_only, false);
});
