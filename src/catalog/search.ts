import type { ImageSearchResult } from '../../types/domain.ts';
const NORMALIZED_FILE_NAME = "REPLACE(REPLACE(REPLACE(REPLACE(i.file_name, '-', ''), '*', ''), '_', ''), ' ', '')";
const NORMALIZED_RELATIVE_PATH = "REPLACE(REPLACE(REPLACE(REPLACE(i.relative_path, '-', ''), '*', ''), '_', ''), ' ', '')";

function normalizeSearchText(value: unknown): string {
  return String(value ?? '').replace(/[\s*_-]+/g, '');
}

function escapeLike(value: unknown): string {
  return String(value).replaceAll('!', '!!').replaceAll('%', '!%').replaceAll('_', '!_');
}

function buildImageSearch(query: unknown): ImageSearchResult | null {
  const original = String(query ?? '').trim();
  if (!original) return null;

  const normalized = normalizeSearchText(original);
  const literalPattern = `%${escapeLike(original)}%`;
  const literalPrefix = `${escapeLike(original)}%`;
  const whereParts = [
    "i.file_name LIKE ? ESCAPE '!'",
    "i.relative_path LIKE ? ESCAPE '!'",
  ];
  const whereValues = [literalPattern, literalPattern];
  if (normalized) {
    const normalizedPattern = `%${escapeLike(normalized)}%`;
    whereParts.push(
      `${NORMALIZED_FILE_NAME} LIKE ? ESCAPE '!'`,
      `${NORMALIZED_RELATIVE_PATH} LIKE ? ESCAPE '!'`,
    );
    whereValues.push(normalizedPattern, normalizedPattern);
  }

  const rankCases = [
    'WHEN BINARY i.file_name = BINARY ? THEN 0',
    'WHEN i.file_name = ? THEN 1',
    'WHEN BINARY i.relative_path = BINARY ? THEN 2',
    'WHEN i.relative_path = ? THEN 3',
    "WHEN i.file_name LIKE ? ESCAPE '!' THEN 4",
    "WHEN i.relative_path LIKE ? ESCAPE '!' THEN 5",
  ];
  const orderValues = [
    original,
    original,
    original,
    original,
    literalPrefix,
    literalPrefix,
  ];

  if (normalized) {
    const normalizedPattern = `%${escapeLike(normalized)}%`;
    rankCases.push(
      `WHEN ${NORMALIZED_FILE_NAME} = ? THEN 6`,
      `WHEN ${NORMALIZED_RELATIVE_PATH} = ? THEN 7`,
      "WHEN i.file_name LIKE ? ESCAPE '!' THEN 8",
      "WHEN i.relative_path LIKE ? ESCAPE '!' THEN 9",
      `WHEN ${NORMALIZED_FILE_NAME} LIKE ? ESCAPE '!' THEN 10`,
      `WHEN ${NORMALIZED_RELATIVE_PATH} LIKE ? ESCAPE '!' THEN 11`,
    );
    orderValues.push(
      normalized,
      normalized,
      literalPattern,
      literalPattern,
      normalizedPattern,
      normalizedPattern,
    );
  } else {
    rankCases.push(
      "WHEN i.file_name LIKE ? ESCAPE '!' THEN 6",
      "WHEN i.relative_path LIKE ? ESCAPE '!' THEN 7",
    );
    orderValues.push(literalPattern, literalPattern);
  }

  return {
    condition: `(${whereParts.join('\n    OR ')})`,
    whereValues,
    orderBy: `CASE ${rankCases.join(' ')} ELSE ${rankCases.length} END`,
    orderValues,
  };
}

export { buildImageSearch, escapeLike, normalizeSearchText };
