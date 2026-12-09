import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildImageSuggestionQuery,
  MAX_SEARCH_SUGGESTION_LENGTH,
  MAX_SEARCH_SUGGESTION_RESULTS,
  normalizeSearchSuggestionQuery,
} from '../src/catalog/search-suggestions.ts';

test('requires at least two meaningful characters after the existing separator normalization', () => {
  assert.deepEqual(normalizeSearchSuggestionQuery('  Brand marks  '), {
    query: 'Brand marks',
    normalizedQuery: 'Brandmarks',
  });
  assert.equal(normalizeSearchSuggestionQuery('a'), null);
  assert.equal(normalizeSearchSuggestionQuery('---___***'), null);
  assert.equal(normalizeSearchSuggestionQuery('  .-a_  '), null);
  assert.deepEqual(normalizeSearchSuggestionQuery('Logo'), { query: 'Logo', normalizedQuery: 'Logo' });
});

test('rejects non-string, control-character and oversized query values without coercion', () => {
  assert.equal(normalizeSearchSuggestionQuery(null), null);
  assert.equal(normalizeSearchSuggestionQuery(['logo', 'mark']), null);
  assert.equal(normalizeSearchSuggestionQuery({ query: 'logo' }), null);
  assert.equal(normalizeSearchSuggestionQuery('lo\ngo'), null);
  assert.equal(normalizeSearchSuggestionQuery('x'.repeat(MAX_SEARCH_SUGGESTION_LENGTH + 1)), null);
});

test('builds a bounded visible-source-only exact, prefix and normalized-prefix query', () => {
  const built = buildImageSuggestionQuery('logo mark');
  assert.ok(built);
  assert.match(built.sql, /JOIN sources s ON s\.id = i\.source_id/);
  assert.match(built.sql, /s\.visible = 1/);
  assert.match(built.sql, /ORDER BY CASE/);
  assert.match(built.sql, /BINARY i\.file_name = BINARY \?/);
  assert.match(built.sql, /i\.file_name LIKE \? ESCAPE '!'/);
  assert.match(built.sql, /REPLACE\(REPLACE\(REPLACE\(REPLACE\(i\.file_name/);
  assert.match(built.sql, /LIMIT 6\s*$/);
  assert.equal(built.limit, MAX_SEARCH_SUGGESTION_RESULTS);
  assert.deepEqual(built.values.slice(0, 4), ['logo mark%', 'logo mark%', 'logomark%', 'logomark%']);
});

test('escapes SQL wildcard and escape characters while keeping every pattern prefix-bounded', () => {
  const built = buildImageSuggestionQuery('  100%!_ marks  ');
  assert.ok(built);
  assert.ok(built.values.includes('100!!%!_ marks%'));
  assert.ok(built.values.includes('100!!%!_marks%'));
  const patterns = built.values;
  assert.ok(patterns.every((value) => !value.startsWith('%')));
  assert.equal(built.sql.includes('LIKE CONCAT'), false);
  assert.equal(built.sql.includes('LIKE ?'), true);
});

test('returns no query for an invalid or too-short meaningful input', () => {
  assert.equal(buildImageSuggestionQuery(' '), null);
  assert.equal(buildImageSuggestionQuery('a'), null);
  assert.equal(buildImageSuggestionQuery('___'), null);
});
