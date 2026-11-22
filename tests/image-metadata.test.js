'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_BULK_IMAGES,
  applyBulkMetadata,
  attachImageMetadata,
  normalizeTag,
  parseImageIds,
  validateBulkMetadata,
  tagCatalogue,
} = require('../image-metadata');

test('normalizes tag whitespace and rejects ambiguous or oversized tags', () => {
  assert.equal(normalizeTag('  Brand   reference  '), 'Brand reference');
  assert.equal(normalizeTag(''), null);
  assert.equal(normalizeTag('tag,another'), null);
  assert.equal(normalizeTag('tag;another'), null);
  assert.equal(normalizeTag('x'.repeat(41)), null);
});

test('parses unique positive image IDs and enforces the batch limit', () => {
  assert.deepEqual(parseImageIds('[1,2,3]'), { value: [1, 2, 3] });
  assert.match(parseImageIds('[1,1]').error, /valid images/i);
  assert.match(parseImageIds('[1,0]').error, /valid images/i);
  assert.match(parseImageIds('not-json').error, /valid images/i);
  assert.match(parseImageIds(Array.from({ length: MAX_BULK_IMAGES + 1 }, (_, index) => index + 1)).error, /between 1 and/i);
});

test('validates combined rating, colour label and tag changes', () => {
  const result = validateBulkMetadata({
    image_ids: '[12,13]',
    rating: '4',
    color_label: 'purple',
    favorite: '1',
    tag_action: 'add',
    tag: '  Layout   idea ',
  });

  assert.equal(result.error, undefined);
  assert.deepEqual(result.value, {
    imageIds: [12, 13],
    rating: 4,
    colorLabel: 'purple',
    favorite: true,
    tagAction: 'add',
    tag: 'Layout idea',
  });
});

test('allows clearing ratings and labels, changing favorite status, and removing tags', () => {
  const rating = validateBulkMetadata({ image_ids: '[8]', rating: '0' });
  const label = validateBulkMetadata({ image_ids: '[8]', color_label: 'none' });
  const favorite = validateBulkMetadata({ image_ids: '[8]', favorite: '0' });
  const tag = validateBulkMetadata({ image_ids: '[8]', tag_action: 'remove', tag: 'Old tag' });

  assert.equal(rating.value.rating, 0);
  assert.equal(label.value.colorLabel, 'none');
  assert.equal(favorite.value.favorite, false);
  assert.equal(tag.value.tagAction, 'remove');
});

test('rejects invalid ratings, labels, tag actions and empty changes', () => {
  assert.match(validateBulkMetadata({ image_ids: '[1]', rating: '6' }).error, /0 to 5 stars/i);
  assert.match(validateBulkMetadata({ image_ids: '[1]', color_label: 'pink' }).error, /colour label/i);
  assert.match(validateBulkMetadata({ image_ids: '[1]', tag_action: 'replace', tag: 'x' }).error, /add or remove/i);
  assert.match(validateBulkMetadata({ image_ids: '[1]', tag_action: 'add', tag: '' }).error, /enter a tag/i);
  assert.match(validateBulkMetadata({ image_ids: '[1]', favorite: 'yes' }).error, /favorite/i);
  assert.match(validateBulkMetadata({ image_ids: '[1]' }).error, /favorite action/i);
});

test('attaches a rating, label and tag list to each gallery image', async () => {
  let capturedSql = '';
  let capturedValues = null;
  const pool = {
    execute: async (sql, values) => {
      capturedSql = sql;
      capturedValues = values;
      return [[
        { image_id: 1, rating: 5, color_label: 'green', is_favorite: 1, tag_id: 6, tag_name: 'Approved' },
        { image_id: 1, rating: 5, color_label: 'green', is_favorite: 1, tag_id: 7, tag_name: 'Homepage' },
      ]];
    },
  };
  const images = [{ id: 1 }, { id: 2 }];

  const result = await attachImageMetadata(pool, images);

  assert.match(capturedSql, /LEFT JOIN image_metadata/);
  assert.match(capturedSql, /LEFT JOIN image_tags/);
  assert.deepEqual(capturedValues, [1, 2]);
  assert.deepEqual(result[0], {
    id: 1,
    rating: 5,
    color_label: 'green',
    is_favorite: true,
    tags: [{ id: 6, name: 'Approved' }, { id: 7, name: 'Homepage' }],
  });
  assert.deepEqual(result[1], { id: 2, rating: 0, color_label: 'none', is_favorite: false, tags: [] });
});


test('tag catalogue is limited to tags used by visible active source folders', async () => {
  let capturedSql = '';
  let capturedValues = null;
  const pool = {
    execute: async (sql, values) => {
      capturedSql = sql;
      capturedValues = values;
      return [[
        { id: 2, name: 'Hero', image_count: 4 },
        { id: 5, name: 'Wireframe', image_count: 1 },
      ]];
    },
  };

  const tags = await tagCatalogue(pool, [3, 7, 3]);

  assert.match(capturedSql, /JOIN images i ON i.id = it.image_id/);
  assert.match(capturedSql, /JOIN sources s ON s.id = i.source_id/);
  assert.match(capturedSql, /s.visible = 1 AND i.source_id IN \(\?,\?\)/);
  assert.deepEqual(capturedValues, [3, 7]);
  assert.deepEqual(tags, [
    { id: 2, name: 'Hero', image_count: 4 },
    { id: 5, name: 'Wireframe', image_count: 1 },
  ]);
});

test('tag catalogue avoids a database query when no active source folders exist', async () => {
  let queried = false;
  const pool = { execute: async () => { queried = true; return [[]]; } };

  assert.deepEqual(await tagCatalogue(pool, []), []);
  assert.equal(queried, false);
});

test('applies bulk changes in a transaction and returns refreshed metadata', async () => {
  const events = [];
  const connection = {
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    release: () => events.push('release'),
    execute: async (sql, values) => {
      events.push({ sql, values });
      if (sql.startsWith('SELECT i.id')) return [[{ id: 1 }, { id: 2 }]];
      if (sql.startsWith('SELECT id FROM tags')) return [[{ id: 9 }]];
      return [{}];
    },
    query: async (sql, values) => events.push({ sql, values }),
  };
  const pool = {
    getConnection: async () => connection,
    execute: async () => [[
      { image_id: 1, rating: 3, color_label: 'blue', is_favorite: 1, tag_id: 9, tag_name: 'Moodboard' },
      { image_id: 2, rating: 3, color_label: 'blue', is_favorite: 1, tag_id: 9, tag_name: 'Moodboard' },
    ]],
  };

  const result = await applyBulkMetadata(pool, {
    imageIds: [1, 2],
    rating: 3,
    colorLabel: 'blue',
    favorite: true,
    tagAction: 'add',
    tag: 'Moodboard',
  });

  assert.deepEqual(events.filter((event) => typeof event === 'string'), ['begin', 'commit', 'release']);
  assert.equal(events.filter((event) => typeof event === 'object' && event.sql.startsWith('INSERT INTO image_metadata')).length, 1);
  assert.ok(events.some((event) => typeof event === 'object' && event.sql.startsWith('INSERT IGNORE INTO image_tags')));
  assert.equal(result.images[0].rating, 3);
  assert.equal(result.images[0].is_favorite, true);
  assert.ok(events.some((event) => typeof event === 'object' && event.sql.includes('is_favorite = VALUES(is_favorite)')));
  assert.equal(result.images[0].tags[0].name, 'Moodboard');
});

test('rolls back when a selected image is no longer available', async () => {
  const events = [];
  const connection = {
    beginTransaction: async () => events.push('begin'),
    execute: async () => [[{ id: 1 }]],
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    release: () => events.push('release'),
  };
  const pool = { getConnection: async () => connection };
  const result = await applyBulkMetadata(pool, {
    imageIds: [1, 2],
    rating: 5,
    colorLabel: null,
    tagAction: '',
    tag: null,
  });

  assert.equal(result.status, 409);
  assert.match(result.error, /no longer available/i);
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
});
