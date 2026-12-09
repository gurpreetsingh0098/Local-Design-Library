import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createSearchQueryHistoryStore,
  MAX_RECENT_SEARCH_QUERIES,
  MAX_SAVED_SEARCH_QUERIES,
  MAX_SEARCH_QUERY_LENGTH,
  SEARCH_QUERY_HISTORY_STORAGE_KEY,
  type SearchQueryHistoryStorage,
} from '../client/search-query-history.ts';

class MemoryStorage implements SearchQueryHistoryStorage {
  value: string | null;

  constructor(value: string | null = null) {
    this.value = value;
  }

  getItem(key: string): string | null {
    assert.equal(key, SEARCH_QUERY_HISTORY_STORAGE_KEY);
    return this.value;
  }

  setItem(key: string, value: string): void {
    assert.equal(key, SEARCH_QUERY_HISTORY_STORAGE_KEY);
    this.value = value;
  }
}

test('hydrates valid versioned query history and writes the same versioned shape', () => {
  const storage = new MemoryStorage(JSON.stringify({
    version: 1,
    saved: [' Brand marks '],
    recent: ['Editorial layout'],
  }));
  const history = createSearchQueryHistoryStore(storage);

  assert.deepEqual(history.savedQueries(), ['Brand marks']);
  assert.deepEqual(history.recentQueries(), ['Editorial layout']);
  assert.equal(history.commitRecent('Product mockups'), true);
  assert.deepEqual(JSON.parse(storage.value ?? 'null'), {
    version: 1,
    saved: ['Brand marks'],
    recent: ['Product mockups', 'Editorial layout'],
  });
});

test('ignores malformed JSON and unsupported or incorrectly shaped persisted values', () => {
  for (const value of [
    '{not-json',
    JSON.stringify({ version: 2, saved: ['old'], recent: ['old'] }),
    JSON.stringify({ version: 1, saved: 'not-an-array', recent: null }),
  ]) {
    const history = createSearchQueryHistoryStore(new MemoryStorage(value));
    assert.deepEqual(history.savedQueries(), []);
    assert.deepEqual(history.recentQueries(), []);
  }

  const mixed = createSearchQueryHistoryStore(new MemoryStorage(JSON.stringify({
    version: 1,
    saved: [' valid ', 42, 'bad\nquery', '   ', 'x'.repeat(MAX_SEARCH_QUERY_LENGTH + 1)],
    recent: ['good', 'bad\u0000query'],
  })));
  assert.deepEqual(mixed.savedQueries(), ['valid']);
  assert.deepEqual(mixed.recentQueries(), ['good']);
});

test('trims valid input and rejects empty, control-only and overlong query text', () => {
  const history = createSearchQueryHistoryStore(new MemoryStorage());

  assert.deepEqual(history.save('   '), { status: 'invalid' });
  assert.deepEqual(history.save('\n\t'), { status: 'invalid' });
  assert.deepEqual(history.save('x'.repeat(MAX_SEARCH_QUERY_LENGTH + 1)), { status: 'invalid' });
  assert.deepEqual(history.save('  ' + 'x'.repeat(MAX_SEARCH_QUERY_LENGTH) + '  '), { status: 'saved' });
  assert.equal(history.savedQueries()[0], 'x'.repeat(MAX_SEARCH_QUERY_LENGTH));
});

test('deduplicates saved queries case-insensitively without changing the original display text', () => {
  const history = createSearchQueryHistoryStore(new MemoryStorage());

  assert.deepEqual(history.save('Brand Identity'), { status: 'saved' });
  assert.deepEqual(history.save('  brand identity  '), { status: 'duplicate' });
  assert.deepEqual(history.savedQueries(), ['Brand Identity']);
});

test('does not evict a saved query when the 20-item limit is reached', () => {
  const history = createSearchQueryHistoryStore(new MemoryStorage());

  for (let index = 0; index < MAX_SAVED_SEARCH_QUERIES; index += 1) {
    assert.deepEqual(history.save('Query ' + index), { status: 'saved' });
  }

  assert.deepEqual(history.save('One more query'), { status: 'limit' });
  assert.equal(history.savedQueries().length, MAX_SAVED_SEARCH_QUERIES);
  assert.equal(history.savedQueries()[0], 'Query 0');
  assert.equal(history.savedQueries().at(-1), 'Query ' + (MAX_SAVED_SEARCH_QUERIES - 1));
});

test('keeps the eight most recent committed queries and moves duplicates to the top', () => {
  const history = createSearchQueryHistoryStore(new MemoryStorage());

  for (let index = 0; index < MAX_RECENT_SEARCH_QUERIES + 2; index += 1) {
    assert.equal(history.commitRecent('Query ' + index), true);
  }

  assert.equal(history.recentQueries().length, MAX_RECENT_SEARCH_QUERIES);
  assert.deepEqual(history.recentQueries(), [
    'Query 9', 'Query 8', 'Query 7', 'Query 6',
    'Query 5', 'Query 4', 'Query 3', 'Query 2',
  ]);
  assert.equal(history.commitRecent(' query 5 '), true);
  assert.equal(history.recentQueries()[0], 'Query 5');
  assert.equal(history.recentQueries().length, MAX_RECENT_SEARCH_QUERIES);
});

test('removes individual entries and clears recents independently of saved queries', () => {
  const history = createSearchQueryHistoryStore(new MemoryStorage());
  history.save('Brand marks');
  history.save('Editorial');
  history.commitRecent('Brand marks');
  history.commitRecent('Editorial');

  assert.equal(history.removeSaved('brand marks'), true);
  assert.equal(history.removeRecent('EDITORIAL'), true);
  history.clearRecent();

  assert.deepEqual(history.savedQueries(), ['Editorial']);
  assert.deepEqual(history.recentQueries(), []);
  assert.equal(history.removeSaved('missing'), false);
  assert.equal(history.removeRecent('missing'), false);
});

test('uses a usable in-memory fallback when storage is absent or throws', () => {
  const unavailable = createSearchQueryHistoryStore(null);
  assert.deepEqual(unavailable.save('Offline search'), { status: 'saved' });
  assert.equal(unavailable.commitRecent('Offline search'), true);
  assert.deepEqual(unavailable.savedQueries(), ['Offline search']);
  assert.deepEqual(unavailable.recentQueries(), ['Offline search']);

  const throwingStorage: SearchQueryHistoryStorage = {
    getItem() {
      throw new Error('storage disabled');
    },
    setItem() {
      throw new Error('quota exceeded');
    },
  };
  const fallback = createSearchQueryHistoryStore(throwingStorage);
  assert.deepEqual(fallback.save('Still usable'), { status: 'saved' });
  assert.equal(fallback.commitRecent('Still usable'), true);
  assert.deepEqual(fallback.savedQueries(), ['Still usable']);
  assert.deepEqual(fallback.recentQueries(), ['Still usable']);
});

test('returns isolated snapshots so callers cannot mutate persisted history', () => {
  const history = createSearchQueryHistoryStore(new MemoryStorage());
  history.save('Original saved query');
  history.commitRecent('Original recent query');

  const saved = history.savedQueries();
  const recent = history.recentQueries();
  saved.push('Injected saved query');
  recent.splice(0, 1);

  assert.deepEqual(history.savedQueries(), ['Original saved query']);
  assert.deepEqual(history.recentQueries(), ['Original recent query']);
});
