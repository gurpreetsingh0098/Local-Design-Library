import express from 'express';
import {
  MAX_SEARCH_SUGGESTION_RESULTS,
  normalizeSearchSuggestionQuery,
  type SearchSuggestionDbRow,
} from '../../catalog/search-suggestions.ts';

export interface SearchSuggestion {
  fileName: string;
  relativeFolder: string;
}

export type SearchSuggestionLookup = (query: string) => Promise<SearchSuggestionDbRow[]>;

function isSafeFileName(value: unknown): value is string {
  return typeof value === 'string' &&
    Boolean(value) &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\\') &&
    !/[\u0000-\u001f\u007f-\u009f]/.test(value);
}

export function relativeFolderHint(relativePath: unknown, fileName: string): string {
  if (
    typeof relativePath !== 'string' ||
    !relativePath ||
    !isSafeFileName(fileName) ||
    /[\u0000-\u001f\u007f-\u009f]/.test(relativePath) ||
    relativePath.startsWith('/') ||
    relativePath.startsWith('\\') ||
    /^[a-zA-Z]:/.test(relativePath)
  ) {
    return '';
  }

  const segments = relativePath.replaceAll('\\', '/').split('/');
  if (
    segments.some((segment) => segment === '..') ||
    segments.at(-1)?.toLowerCase() !== fileName.toLowerCase()
  ) {
    return '';
  }

  return segments.slice(0, -1).filter((segment) => segment && segment !== '.').join('/');
}

export function createSearchSuggestionsRouter(lookup: SearchSuggestionLookup): express.Router {
  const router = express.Router();

  router.get('/search/suggestions', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');

    const normalized = normalizeSearchSuggestionQuery(req.query.q);
    if (!normalized) {
      res.status(400).json({
        error: 'Enter at least two letters or numbers (maximum 160 characters).',
      });
      return;
    }

    try {
      const rows = await lookup(normalized.query);
      const suggestions: SearchSuggestion[] = [];
      for (const row of rows) {
        const fileName = row?.file_name;
        if (!isSafeFileName(fileName)) continue;

        suggestions.push({
          fileName,
          relativeFolder: relativeFolderHint(row.relative_path, fileName),
        });
        if (suggestions.length === MAX_SEARCH_SUGGESTION_RESULTS) break;
      }

      res.json({ suggestions });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
