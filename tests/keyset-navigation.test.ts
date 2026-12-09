import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildKeysetOrderBy,
  buildKeysetPredicate,
  type KeysetColumn,
} from '../src/catalog/keyset-navigation.ts';

test('builds a next-row predicate across mixed ascending and descending keys', () => {
  const columns: KeysetColumn[] = [
    { expression: 'i.modified_ns', order: 'desc', value: '1700000000000000000' },
    { expression: 'i.file_name COLLATE utf8mb4_unicode_ci', order: 'asc', value: 'alpha.png' },
    { expression: 'i.id', order: 'asc', value: '81' },
  ];

  const result = buildKeysetPredicate(columns, 'next');

  assert.equal(
    result.sql,
    '((i.modified_ns < ?)) OR ((i.modified_ns = ?) AND (i.file_name COLLATE utf8mb4_unicode_ci > ?)) OR ((i.modified_ns = ?) AND (i.file_name COLLATE utf8mb4_unicode_ci = ?) AND (i.id > ?))',
  );
  assert.deepEqual(result.values, [
    '1700000000000000000',
    '1700000000000000000', 'alpha.png',
    '1700000000000000000', 'alpha.png', '81',
  ]);
});

test('builds the inverse predicate and reverses order for the nearest previous row', () => {
  const columns: KeysetColumn[] = [
    { expression: 'pi.sort_order', order: 'asc', value: 4 },
    { expression: 'pi.added_at', order: 'desc', value: new Date('2026-12-09T10:15:00Z') },
    { expression: 'pi.image_id', order: 'desc', value: '82' },
  ];

  const result = buildKeysetPredicate(columns, 'previous');

  assert.equal(
    result.sql,
    '((pi.sort_order < ?)) OR ((pi.sort_order = ?) AND (pi.added_at < ?)) OR ((pi.sort_order = ?) AND (pi.added_at = ?) AND (pi.image_id > ?))',
  );
  assert.equal(result.values.length, 6);
  assert.match(buildKeysetOrderBy(columns, 'previous'), /pi\.sort_order DESC, pi\.added_at ASC, pi\.image_id ASC/);
  assert.match(buildKeysetOrderBy(columns, 'next'), /pi\.sort_order ASC, pi\.added_at DESC, pi\.image_id DESC/);
});

test('repeats parameterized expressions in SQL order for every lexicographic branch', () => {
  const rankExpression = 'CASE WHEN i.file_name = ? THEN 0 WHEN i.file_name LIKE ? THEN 1 ELSE 2 END';
  const columns: KeysetColumn[] = [
    {
      expression: rankExpression,
      order: 'asc',
      value: 1,
      expressionValues: ['needle.png', 'needle%'],
    },
    { expression: 'i.file_name', order: 'asc', value: 'needle-logo.png' },
    { expression: 'i.id', order: 'asc', value: '99' },
  ];

  const result = buildKeysetPredicate(columns, 'next');
  assert.equal(result.sql.split(rankExpression).length - 1, 3);
  assert.deepEqual(result.values, [
    'needle.png', 'needle%', 1,
    'needle.png', 'needle%', 1, 'needle-logo.png',
    'needle.png', 'needle%', 1, 'needle-logo.png', '99',
  ]);
  assert.equal(
    buildKeysetOrderBy(columns, 'next'),
    `${rankExpression} ASC, i.file_name ASC, i.id ASC`,
  );
});

test('rejects an empty cursor to avoid generating an unbounded query', () => {
  assert.throws(() => buildKeysetPredicate([], 'next'), /requires at least one/);
  assert.throws(() => buildKeysetOrderBy([], 'previous'), /requires at least one/);
});
