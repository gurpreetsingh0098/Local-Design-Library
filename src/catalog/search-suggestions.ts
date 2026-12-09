import { escapeLike, normalizeSearchText } from './search.ts';
import type { RowDataPacket } from 'mysql2/promise';

export const MAX_SEARCH_SUGGESTION_LENGTH = 160;
export const MAX_SEARCH_SUGGESTION_RESULTS = 6;

const NORMALIZED_FILE_NAME =
  "REPLACE(REPLACE(REPLACE(REPLACE(i.file_name, '-', ''), '*', ''), '_', ''), ' ', '')";
const NORMALIZED_RELATIVE_PATH =
  "REPLACE(REPLACE(REPLACE(REPLACE(i.relative_path, '-', ''), '*', ''), '_', ''), ' ', '')";

export interface NormalizedSearchSuggestionQuery {
  query: string;
  normalizedQuery: string;
}

export interface SearchSuggestionQuery {
  sql: string;
  values: string[];
  limit: typeof MAX_SEARCH_SUGGESTION_RESULTS;
}

export interface SearchSuggestionDbRow extends RowDataPacket {
  file_name: string;
  relative_path: string;
}

export function normalizeSearchSuggestionQuery(value: unknown): NormalizedSearchSuggestionQuery | null {
  if (typeof value !== 'string') return null;

  const query = value.trim();
  if (
    !query ||
    query.length > MAX_SEARCH_SUGGESTION_LENGTH ||
    /[\u0000-\u001f\u007f-\u009f]/.test(query)
  ) {
    return null;
  }

  const normalizedQuery = normalizeSearchText(query);
  const meaningfulCharacters = normalizedQuery.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (meaningfulCharacters < 2) return null;

  return { query, normalizedQuery };
}

export function buildImageSuggestionQuery(value: unknown): SearchSuggestionQuery | null {
  const normalized = normalizeSearchSuggestionQuery(value);
  if (!normalized) return null;

  const query = normalized.query;
  const normalizedQuery = normalized.normalizedQuery;
  const literalPrefix = escapeLike(query) + '%';
  const normalizedPrefix = escapeLike(normalizedQuery) + '%';

  const rankCases = [
    'WHEN BINARY i.file_name = BINARY ? THEN 0',
    'WHEN i.file_name = ? THEN 1',
    'WHEN BINARY i.relative_path = BINARY ? THEN 2',
    'WHEN i.relative_path = ? THEN 3',
    "WHEN i.file_name LIKE ? ESCAPE '!' THEN 4",
    "WHEN i.relative_path LIKE ? ESCAPE '!' THEN 5",
    'WHEN ' + NORMALIZED_FILE_NAME + ' = ? THEN 6',
    'WHEN ' + NORMALIZED_RELATIVE_PATH + ' = ? THEN 7',
    "WHEN " + NORMALIZED_FILE_NAME + " LIKE ? ESCAPE '!' THEN 8",
    "WHEN " + NORMALIZED_RELATIVE_PATH + " LIKE ? ESCAPE '!' THEN 9",
  ];

  const sql = [
    'SELECT i.file_name, i.relative_path',
    'FROM images i',
    'JOIN sources s ON s.id = i.source_id',
    "WHERE s.visible = 1",
    '  AND (',
    "    i.file_name LIKE ? ESCAPE '!'",
    "    OR i.relative_path LIKE ? ESCAPE '!'",
    "    OR " + NORMALIZED_FILE_NAME + " LIKE ? ESCAPE '!'",
    "    OR " + NORMALIZED_RELATIVE_PATH + " LIKE ? ESCAPE '!'",
    '  )',
    'ORDER BY CASE ' + rankCases.join(' ') + ' ELSE 10 END,',
    '  i.file_name COLLATE utf8mb4_unicode_ci ASC,',
    '  i.relative_path COLLATE utf8mb4_unicode_ci ASC,',
    '  i.id ASC',
    'LIMIT ' + MAX_SEARCH_SUGGESTION_RESULTS,
  ].join('\n');

  return {
    sql,
    values: [
      literalPrefix,
      literalPrefix,
      normalizedPrefix,
      normalizedPrefix,
      query,
      query,
      query,
      query,
      literalPrefix,
      literalPrefix,
      normalizedQuery,
      normalizedQuery,
      normalizedPrefix,
      normalizedPrefix,
    ],
    limit: MAX_SEARCH_SUGGESTION_RESULTS,
  };
}
