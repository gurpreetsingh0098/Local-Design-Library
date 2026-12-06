'use strict';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildImageSearch, escapeLike, normalizeSearchText } from '../src/catalog/search.ts';

test('normalizes separators and whitespace while preserving other punctuation', () => {
  assert.equal(normalizeSearchText('My-Design_*_V2.png'), 'MyDesignV2.png');
  assert.equal(normalizeSearchText('logo-final.svg'), 'logofinal.svg');
  assert.equal(normalizeSearchText('logo*final.svg'), 'logofinal.svg');
  assert.equal(normalizeSearchText('logo_final.svg'), 'logofinal.svg');
  assert.equal(normalizeSearchText('a.b (final).svg'), 'a.b(final).svg');
  assert.equal(normalizeSearchText('pi h'), 'pih');
  assert.equal(normalizeSearchText('pi  h'), 'pih');
  assert.equal(normalizeSearchText('pi- h'), 'pih');
  assert.equal(normalizeSearchText('PI_HARNESS'), 'PIHARNESS');
});

test('escapes SQL LIKE operators so special filename characters remain literal', () => {
  assert.equal(escapeLike('100%_done!'), '100!%!_done!!');
});

test('searches both literal and punctuation-normalized filenames and paths', () => {
  const search = buildImageSearch('logo-final.svg');
  assert.ok(search.condition.includes("i.file_name LIKE ? ESCAPE '!'"));
  assert.ok(search.condition.includes("REPLACE(REPLACE(REPLACE(REPLACE(i.file_name, '-', ''), '*', ''), '_', ''), ' ', '') LIKE ?"));
  assert.deepEqual(search.whereValues, ['%logo-final.svg%', '%logo-final.svg%', '%logofinal.svg%', '%logofinal.svg%']);
});

test('prioritizes a byte-exact filename before case-insensitive and normalized matches', () => {
  const search = buildImageSearch('logo*_final.svg');
  assert.ok(search.orderBy.indexOf('BINARY i.file_name = BINARY ? THEN 0') < search.orderBy.indexOf('i.file_name = ? THEN 1'));
  assert.ok(search.orderBy.indexOf('i.file_name = ? THEN 1') < search.orderBy.indexOf('REPLACE(REPLACE(REPLACE(REPLACE(i.file_name'));
  assert.equal(search.orderValues[0], 'logo*_final.svg');
  assert.equal(search.orderValues[6], 'logofinal.svg');
});

test('supports separator-free queries against filenames containing separators', () => {
  const search = buildImageSearch('logofinal.svg');
  assert.deepEqual(search.whereValues, ['%logofinal.svg%', '%logofinal.svg%', '%logofinal.svg%', '%logofinal.svg%']);
  assert.ok(search.orderBy.includes("REPLACE(REPLACE(REPLACE(REPLACE(i.file_name, '-', ''), '*', ''), '_', ''), ' ', '') = ?"));
});


test('matches a filename when a typed space replaces a filename separator', () => {
  const search = buildImageSearch('pi h');
  assert.deepEqual(search.whereValues, ['%pi h%', '%pi h%', '%pih%', '%pih%']);
  assert.ok(search.condition.includes("REPLACE(REPLACE(REPLACE(REPLACE(i.file_name, '-', ''), '*', ''), '_', ''), ' ', '') LIKE ?"));
  assert.equal(normalizeSearchText('pi-harness.png').startsWith(normalizeSearchText('pi h')), true);
});

test('does not turn a query made only of ignored separators into a match-all search', () => {
  const search = buildImageSearch('-_*');
  assert.deepEqual(search.whereValues, ['%-!_*%', '%-!_*%']);
  assert.ok(!search.condition.includes('REPLACE('));
  assert.equal(search.orderValues.length, 8);
});

test('returns no search clause for an empty query', () => {
  assert.equal(buildImageSearch('   '), null);
});
