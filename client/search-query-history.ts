export const SEARCH_QUERY_HISTORY_STORAGE_KEY = 'folio.search-query-history.v1';
export const MAX_SAVED_SEARCH_QUERIES = 20;
export const MAX_RECENT_SEARCH_QUERIES = 8;
export const MAX_SEARCH_QUERY_LENGTH = 160;

export interface SearchQueryHistoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SearchQueryHistorySnapshot {
  saved: string[];
  recent: string[];
}

export type SaveSearchQueryResult =
  | { status: 'saved' }
  | { status: 'duplicate' }
  | { status: 'limit' }
  | { status: 'invalid' };

export interface SearchQueryHistoryStore {
  savedQueries(): string[];
  recentQueries(): string[];
  save(query: unknown): SaveSearchQueryResult;
  removeSaved(query: unknown): boolean;
  commitRecent(query: unknown): boolean;
  removeRecent(query: unknown): boolean;
  clearRecent(): void;
}

function normalizeQuery(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const query = value.trim();
  if (!query || query.length > MAX_SEARCH_QUERY_LENGTH || /[\u0000-\u001f\u007f-\u009f]/.test(query)) {
    return null;
  }
  return query;
}

function deduplicate(values: unknown[], limit: number): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    const query = normalizeQuery(value);
    if (!query) continue;

    const key = query.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(query);
    if (result.length === limit) break;
  }

  return result;
}

function loadSnapshot(storage: SearchQueryHistoryStorage | null): SearchQueryHistorySnapshot {
  try {
    const serialized = storage?.getItem(SEARCH_QUERY_HISTORY_STORAGE_KEY);
    if (!serialized) return { saved: [], recent: [] };

    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { saved: [], recent: [] };
    }

    const record = parsed as { version?: unknown; saved?: unknown; recent?: unknown };
    if (record.version !== 1 || !Array.isArray(record.saved) || !Array.isArray(record.recent)) {
      return { saved: [], recent: [] };
    }

    return {
      saved: deduplicate(record.saved, MAX_SAVED_SEARCH_QUERIES),
      recent: deduplicate(record.recent, MAX_RECENT_SEARCH_QUERIES),
    };
  } catch {
    return { saved: [], recent: [] };
  }
}

export function createSearchQueryHistoryStore(
  storage: SearchQueryHistoryStorage | null = null,
): SearchQueryHistoryStore {
  const state = loadSnapshot(storage);

  function persist(): void {
    if (!storage) return;
    try {
      storage.setItem(SEARCH_QUERY_HISTORY_STORAGE_KEY, JSON.stringify({
        version: 1,
        saved: state.saved,
        recent: state.recent,
      }));
    } catch {
      // Keep the in-memory state usable when browser storage is disabled or full.
    }
  }

  function removeFrom(list: string[], query: unknown): boolean {
    const normalized = normalizeQuery(query);
    if (!normalized) return false;

    const key = normalized.toLowerCase();
    const index = list.findIndex((item) => item.toLowerCase() === key);
    if (index < 0) return false;

    list.splice(index, 1);
    persist();
    return true;
  }

  return {
    savedQueries: () => [...state.saved],
    recentQueries: () => [...state.recent],

    save(query: unknown): SaveSearchQueryResult {
      const normalized = normalizeQuery(query);
      if (!normalized) return { status: 'invalid' };

      const key = normalized.toLowerCase();
      if (state.saved.some((item) => item.toLowerCase() === key)) {
        return { status: 'duplicate' };
      }
      if (state.saved.length >= MAX_SAVED_SEARCH_QUERIES) {
        return { status: 'limit' };
      }

      state.saved.push(normalized);
      persist();
      return { status: 'saved' };
    },

    removeSaved: (query: unknown) => removeFrom(state.saved, query),

    commitRecent(query: unknown): boolean {
      const normalized = normalizeQuery(query);
      if (!normalized) return false;

      const key = normalized.toLowerCase();
      const existingIndex = state.recent.findIndex((item) => item.toLowerCase() === key);
      const displayValue = existingIndex >= 0 ? state.recent[existingIndex] : normalized;

      if (existingIndex === 0) return false;
      if (existingIndex >= 0) state.recent.splice(existingIndex, 1);
      state.recent.unshift(displayValue);
      if (state.recent.length > MAX_RECENT_SEARCH_QUERIES) {
        state.recent.length = MAX_RECENT_SEARCH_QUERIES;
      }
      persist();
      return true;
    },

    removeRecent: (query: unknown) => removeFrom(state.recent, query),

    clearRecent(): void {
      if (state.recent.length === 0) return;
      state.recent.length = 0;
      persist();
    },
  };
}
