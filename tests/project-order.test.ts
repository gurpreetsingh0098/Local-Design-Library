'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PROJECT_DISPLAY_ORDER } = require('../projects.ts');

test('uses the sidebar order: active before archived, pinned first, then pinned custom order and newest ID', () => {
  assert.equal(
    PROJECT_DISPLAY_ORDER,
    'p.is_archived, p.is_pinned DESC, CASE WHEN p.is_pinned = 1 THEN p.sort_order END, p.id DESC',
  );
});
