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

export function relativeFolderHint(relativePath: unknown, fileName: string): string {
  if (
    typeof relativePath !== 'string' ||
    !relativePath ||
    !fileName ||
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
      const suggestions: SearchSuggestion[] = rows
        .slice(0, MAX_SEARCH_SUGGESTION_RESULTS)
        .flatMap((row) => {
          if (
            typeof row?.file_name !== 'string' ||
            !row.file_name ||
            /[\u0000-\u001f\u007f-\u009f]/.test(row.file_name)
          ) {
            return [];
          }

          return [{
            fileName: row.file_name,
            relativeFolder: relativeFolderHint(row.relative_path, row.file_name),
          }];
        });

      res.json({ suggestions });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
