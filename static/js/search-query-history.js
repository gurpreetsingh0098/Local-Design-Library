export const SEARCH_QUERY_HISTORY_STORAGE_KEY = 'folio.search-query-history.v1';
export const MAX_SAVED_SEARCH_QUERIES = 20;
export const MAX_RECENT_SEARCH_QUERIES = 8;
export const MAX_SEARCH_QUERY_LENGTH = 160;
function normalizeQuery(value) {
    if (typeof value !== 'string')
        return null;
    const query = value.trim();
    if (!query || query.length > MAX_SEARCH_QUERY_LENGTH || /[\u0000-\u001f\u007f-\u009f]/.test(query)) {
        return null;
    }
    return query;
}
function deduplicate(values, limit) {
    const result = [];
    const seen = new Set();
    for (const value of values) {
        const query = normalizeQuery(value);
        if (!query)
            continue;
        const key = query.toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        result.push(query);
        if (result.length === limit)
            break;
    }
    return result;
}
function loadSnapshot(storage) {
    try {
        const serialized = storage?.getItem(SEARCH_QUERY_HISTORY_STORAGE_KEY);
        if (!serialized)
            return { saved: [], recent: [] };
        const parsed = JSON.parse(serialized);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { saved: [], recent: [] };
        }
        const record = parsed;
        if (record.version !== 1 || !Array.isArray(record.saved) || !Array.isArray(record.recent)) {
            return { saved: [], recent: [] };
        }
        return {
            saved: deduplicate(record.saved, MAX_SAVED_SEARCH_QUERIES),
            recent: deduplicate(record.recent, MAX_RECENT_SEARCH_QUERIES),
        };
    }
    catch {
        return { saved: [], recent: [] };
    }
}
export function createSearchQueryHistoryStore(storage = null) {
    const state = loadSnapshot(storage);
    function persist() {
        if (!storage)
            return;
        try {
            storage.setItem(SEARCH_QUERY_HISTORY_STORAGE_KEY, JSON.stringify({
                version: 1,
                saved: state.saved,
                recent: state.recent,
            }));
        }
        catch {
            // Keep the in-memory state usable when browser storage is disabled or full.
        }
    }
    function removeFrom(list, query) {
        const normalized = normalizeQuery(query);
        if (!normalized)
            return false;
        const key = normalized.toLowerCase();
        const index = list.findIndex((item) => item.toLowerCase() === key);
        if (index < 0)
            return false;
        list.splice(index, 1);
        persist();
        return true;
    }
    return {
        savedQueries: () => [...state.saved],
        recentQueries: () => [...state.recent],
        save(query) {
            const normalized = normalizeQuery(query);
            if (!normalized)
                return { status: 'invalid' };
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
        removeSaved: (query) => removeFrom(state.saved, query),
        commitRecent(query) {
            const normalized = normalizeQuery(query);
            if (!normalized)
                return false;
            const key = normalized.toLowerCase();
            const existingIndex = state.recent.findIndex((item) => item.toLowerCase() === key);
            const displayValue = existingIndex >= 0 ? state.recent[existingIndex] : normalized;
            if (existingIndex === 0)
                return false;
            if (existingIndex >= 0)
                state.recent.splice(existingIndex, 1);
            state.recent.unshift(displayValue);
            if (state.recent.length > MAX_RECENT_SEARCH_QUERIES) {
                state.recent.length = MAX_RECENT_SEARCH_QUERIES;
            }
            persist();
            return true;
        },
        removeRecent: (query) => removeFrom(state.recent, query),
        clearRecent() {
            if (state.recent.length === 0)
                return;
            state.recent.length = 0;
            persist();
        },
    };
}
