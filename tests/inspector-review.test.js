'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const inspectorTemplate = fs.readFileSync(
  path.join(__dirname, '..', 'views', 'inspector.html'),
  'utf8',
);
const appClient = fs.readFileSync(
  path.join(__dirname, '..', 'static', 'js', 'app.js'),
  'utf8',
);

test('image inspector exposes accessible single-image review controls', () => {
  assert.match(inspectorTemplate, /data-inspector-review-editor/);
  assert.ok(inspectorTemplate.includes('data-inspector-rating-value="{{ star }}"'));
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

test('inspector context refresh handles Smart Collections and Favorites without changing viewer history', () => {
  const start = appClient.indexOf('async function refreshInspectorContextGallery()');
  const end = appClient.indexOf('async function saveInspectorMetadata', start);
  assert.ok(start >= 0 && end > start, 'Inspector context refresh helper should exist');
  const helper = appClient.slice(start, end);

  assert.match(helper, /searchParams\.get\("smart_collection_id"\)/);
  assert.match(helper, /searchParams\.get\("favorites_only"\)/);
  assert.match(helper, /fetch\(galleryUrl/);
  assert.match(helper, /currentContent\.replaceWith\(incomingContent\)/);
  assert.match(helper, /htmx:afterSwap/);
  assert.doesNotMatch(helper, /htmx\.ajax/);
});

test('favorite changes refresh previous and next image links in the inspector', () => {
  const start = appClient.indexOf('async function refreshInspectorNavigation()');
  const end = appClient.indexOf('async function refreshInspectorContextGallery', start);
  assert.ok(start >= 0 && end > start, 'Inspector navigation refresh helper should exist');
  const helper = appClient.slice(start, end);
  assert.match(helper, /data-inspector-nav/);
  assert.match(helper, /cloneNode\(true\)/);
  assert.match(helper, /viewerUrl\.pathname \+ viewerUrl\.search/);
});


test('image inspector exposes the single-image favorite control', () => {
  assert.match(inspectorTemplate, /data-inspector-favorite/);
  assert.match(inspectorTemplate, /Saved to favorites/);
  assert.match(inspectorTemplate, /Add to favorites/);
});
