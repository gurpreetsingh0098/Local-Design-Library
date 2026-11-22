'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const inspectorTemplate = fs.readFileSync(
  path.join(__dirname, '..', 'views', 'inspector.html'),
  'utf8',
);

test('image inspector exposes accessible single-image review controls', () => {
  assert.match(inspectorTemplate, /data-inspector-review-editor/);
  assert.match(inspectorTemplate, /data-inspector-rating-value="{{ star }}"/);
  assert.match(inspectorTemplate, /aria-label="Set image rating"/);
  assert.match(inspectorTemplate, /data-inspector-color-label/);
  assert.match(inspectorTemplate, /data-inspector-tag-form/);
  assert.match(inspectorTemplate, /data-inspector-remove-tag/);
  assert.match(inspectorTemplate, /data-inspector-review-feedback/);
});

test('inspector review controls include an explicit way to clear rating and colour label', () => {
  assert.match(inspectorTemplate, /data-inspector-rating-value="0"/);
  assert.match(inspectorTemplate, /aria-label="Clear rating"/);
  assert.match(inspectorTemplate, /<option value="none"/);
});
