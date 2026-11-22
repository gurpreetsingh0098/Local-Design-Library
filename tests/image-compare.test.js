'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  INVALID_COMPARE_SELECTION,
  MAX_COMPARE_IMAGES,
  MIN_COMPARE_IMAGES,
  loadComparisonRows,
  parseComparisonImageIds,
} = require('../image-compare');

test('accepts between two and four distinct positive image IDs in selection order', () => {
  assert.deepEqual(parseComparisonImageIds('8,3'), { value: [8, 3] });
  assert.deepEqual(parseComparisonImageIds('8,3,12'), { value: [8, 3, 12] });
  assert.deepEqual(parseComparisonImageIds('8,3,12,4'), { value: [8, 3, 12, 4] });
  assert.equal(MIN_COMPARE_IMAGES, 2);
  assert.equal(MAX_COMPARE_IMAGES, 4);
});

test('rejects malformed, duplicate, unsafe, or out-of-range comparison selections', () => {
  for (const input of [undefined, null, '', '1', '1,2,3,4,5', '1,1', '0,2', '-1,2', '1.5,2', 'x,2', '9007199254740992,2', '1,,2']) {
    assert.deepEqual(parseComparisonImageIds(input), { error: INVALID_COMPARE_SELECTION }, String(input));
  }
});

test('loads only visible source images and restores the requested comparison order', async () => {
  let capturedSql = '';
  let capturedValues = null;
  const pool = {
    execute: async (sql, values) => {
      capturedSql = sql;
      capturedValues = values;
      return [[
        { id: 12, file_name: 'third.png' },
        { id: 8, file_name: 'first.png' },
        { id: 3, file_name: 'second.png' },
      ]];
    },
  };

  const result = await loadComparisonRows(pool, [8, 3, 12]);

  assert.match(capturedSql, /JOIN sources s ON s\.id = i\.source_id/);
  assert.match(capturedSql, /s\.visible = 1/);
  assert.match(capturedSql, /WHERE i\.id IN \(\?,\?,\?\)/);
  assert.deepEqual(capturedValues, [8, 3, 12]);
  assert.deepEqual(result.value.map((row) => row.id), [8, 3, 12]);
});

test('returns a not-found result when any selected image has become unavailable', async () => {
  const pool = {
    execute: async () => [[{ id: 8 }, { id: 12 }]],
  };

  assert.deepEqual(await loadComparisonRows(pool, [8, 3, 12]), {
    error: 'One or more selected images are no longer available. Refresh the gallery and try again.',
    status: 404,
  });
});

test('does not query for duplicate or invalid image IDs supplied to the loader', async () => {
  let queried = false;
  const pool = { execute: async () => { queried = true; return [[]]; } };

  for (const ids of [[1, 1], [0, 2], [1, Number.MAX_SAFE_INTEGER + 1]]) {
    assert.deepEqual(await loadComparisonRows(pool, ids), { error: INVALID_COMPARE_SELECTION });
  }
  assert.equal(queried, false);
});

test('does not query for selections outside the comparison limit', async () => {
  let queried = false;
  const pool = { execute: async () => { queried = true; return [[]]; } };

  const result = await loadComparisonRows(pool, [1, 2, 3, 4, 5]);

  assert.deepEqual(result, { error: INVALID_COMPARE_SELECTION });
  assert.equal(queried, false);
});

const fs = require('node:fs');
const path = require('node:path');

test('gallery bulk toolbar enables comparison only through an explicit action', () => {
  const toolbar = fs.readFileSync(path.join(__dirname, '..', 'views', 'image-bulk-toolbar.html'), 'utf8');
  const client = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'app.js'), 'utf8');
  const template = fs.readFileSync(path.join(__dirname, '..', 'views', 'image-compare.html'), 'utf8');

  assert.match(toolbar, /data-open-image-compare disabled/);
  assert.match(client, /selectedImageIds\.size >= 2 && selectedImageIds\.size <= MAX_COMPARISON_IMAGES/);
  assert.match(client, /fetch\("\/images\/compare\?/);
  assert.match(client, /imageCompareDialog\.close\(\)/);
  assert.match(template, /image-compare-grid--\{\{ images\.length \}\}/);
  assert.match(template, /Resolution/);
  assert.match(template, /File size/);
  assert.match(template, /Open original/);
});

test('comparison endpoint is ordered before the dynamic inspector route and is non-cacheable', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routeStart = server.indexOf("app.get('/images/compare'");
  const routeEnd = server.indexOf("app.get('/images/:imageId'", routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'Specific comparison route should precede the image ID route');
  const route = server.slice(routeStart, routeEnd);
  assert.match(route, /parseComparisonImageIds/);
  assert.match(route, /loadComparisonRows/);
  assert.match(route, /attachImageMetadata/);
  assert.match(route, /Cache-Control', 'private, no-store/);
});
