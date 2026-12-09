# Folio smart global-search combobox

**Status:** IN PROGRESS — FOUNDATION PACKETS (UI NOT INTEGRATED)
**Planned:** 2026-12-07
**Surface:** Global search in the Folio top bar
**Scope:** Search interaction, saved/recent query suggestions, indexed filename/path autocomplete and accessibility
**Scheduling:** A standalone product enhancement, separate from redesign Phase 6 and its five approved visual refinements. This plan does not complete, replace or bypass the Phase 5 manual-acceptance gate.

## Current implementation status — 2026-12-10

The first two delivery steps are being implemented as independent, reviewable foundation packets from the verified main baseline `ba88324cebf181fa02ddb62fcfa65ba4dd3baaab`. They remain draft PRs and must not be merged independently before coordinator review.

- **Step 1 — saved/recent history helper:** issue #393, [PR #402](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/402), branch `feat/search-query-history-20261210`, exact head `ef1ece6864b7d6680e1cc304f9a3d2804014a91a`. The typed browser-storage helper and unit contracts are implemented; generated `static/js/search-query-history.js` is synchronized. Application CI, MariaDB/Chromium + Docker runtime, migration recovery, CodeQL, full-history secret scan and Biome all passed on this exact head. It intentionally has no UI wiring.
- **Step 2 — indexed suggestions endpoint:** issue #392, [PR #403](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/403), branch `feat/search-suggestions-20261210`, exact head `fa7f03695daa81ec05a74047c0f2c6b1030df416`. The bounded, authenticated, read-only endpoint and disposable 10k-image MariaDB benchmark are implemented. Application CI, CodeQL, full-history secret scan, Biome, Docker Compose, migration recovery and the same-head MariaDB/Chromium runtime all passed (runtime workflow rerun attempt 2 after a first-attempt inspector route teardown error). The successful run measured p50 31.99ms, p95 32.98ms and maximum 33.16ms across 25 warmed HTTP samples (target <=150ms); ANALYZE FORMAT=JSON reported actual query-block time about 33.72ms. The plan examined all 10,001 image rows belonging to the visible source and used a bounded top-six filesort. This proves only the representative 10k fixture, not 100k/500k; no new index/schema migration is justified by this measurement alone. Keep UI integration blocked until coordinator review and the next combobox slice.
- **Steps 3–5 — NOT STARTED:** combobox behavior, removal of the Search-submit React island and end-to-end regression/polish remain separate follow-on work. They are not represented as completed by the foundation PRs.

The host has no independent Ruflo/sub-agent runner or Copilot agent assignment. These packets are coordinated sequentially by the session, with separate branches and disjoint ownership; no independent agent execution is claimed.

## Goal

Replace the trailing **Search** submit pill with a clean, intelligent search field that helps the owner rediscover previous queries and discover matching names in the local image archive. The search field itself becomes the complete interaction: it runs searches as the user types, suggests useful next actions, and lets the owner save frequently reused queries.

The result should feel like a carefully built command/search combobox, not a large search form with a second button. Preserve Folio's restrained visual language and make the suggestions feel like a natural extension of the top-bar field.

## Source audit

The current implementation on main at 00040771532960fbd64686565a323a161616683d establishes these facts:

- views/index.html renders the global .search-form in the top bar. It has a native type=search input named q, a leading search icon, a / shortcut hint, hidden category/sort/filter inputs, and a data-shadcn-widget="search-submit" mount.
- ui/src/components/search-submit.tsx supplies the trailing arrow + Search submit pill. ui/src/main.tsx mounts it as a React feature island. The field and its form state are still owned by Nunjucks/HTML; the React island only renders the submit control.
- The form already submits automatically through HTMX after input changed delay:220ms, and also listens for native search and submit. Removing the visible submit button therefore must not remove live search or Enter-to-submit behavior.
- client/app.ts owns the global-search shortcut (/, Ctrl+K, Cmd+K), synchronizes the input with gallery navigation, and copies the current request-only filter values into hidden form inputs. Category navigation depends on the live input value.
- server.ts routes / and /gallery into pageData; src/catalog/search.ts builds the existing filename/relative-path matching and ranking SQL. It matches indexed filenames and relative paths, including separator-normalized variants. It does not search image pixels, OCR text, category labels, project names or natural-language visual meaning.
- The current global field is 44px high, fully rounded and capped at 520px on desktop. The existing keyboard hint, theme tokens, top-bar layout and responsive constraints are part of the incumbent design.
- Folio explicitly does not persist active Gallery filter groups in browser storage or expose them in the URL; a full reload starts with those filters cleared. Saved searches must not quietly change this contract.
- The app has a single authenticated-owner session rather than user-account profiles. Existing browser-only preferences such as density and grayscale use localStorage.

This is a focused enhancement to the existing search composition, not a new search engine or a replacement of the gallery/filter architecture.

## Proposed product direction

### 1. Remove the trailing Search action

- Remove the Search submit pill from the top-bar field completely, including its React mount, SearchSubmit component registration and submit-specific CSS.
- Keep the leading magnifying-glass icon. Keep the same long, fully rounded 44px field and 520px desktop maximum.
- Retain the /, Ctrl+K and Cmd+K shortcuts and the idle shortcut hint. While the field has a query, show a compact clear action at the trailing edge; when the field is focused, the shortcut hint yields to the active interaction.
- Typing continues to update the gallery through the existing debounced HTMX form. Enter submits immediately. Selecting a suggestion fills the same native input and submits through the same form; there must not be a second query state or an alternative search route.
- Clearing the field returns to the unfiltered query state while retaining the existing category, sort and current in-session filter semantics.

### 2. One anchored suggestions surface

Open a compact, theme-aware suggestions panel directly below the search field when it receives focus. Use the existing anchored-popover motion and positioning utilities rather than a new dropdown framework or manually calculated coordinates.

**When the field is focused and empty:**

1. Show **Saved searches** first, when any exist.
2. Show **Recent searches** below saved items.
3. With neither available, show a quiet empty hint describing how to search and the existing keyboard shortcut.

**When the owner types:**

1. Locally filter the saved and recent entries against the current query.
2. Show a **Matches in your library** group with a small, bounded set of matching indexed filenames and relative-folder context.
3. Always offer a clear **Search for “{query}”** action so the owner can submit any valid text even when there are no autocomplete matches.
4. Show a concise no-match state when no indexed names match; do not leave an empty or blank popover.

Keep the menu scannable: one-line primary filename/query, optional muted relative-path detail, and a small leading semantic icon. Do not add thumbnail cards, a separate search-results mini-gallery, category/project search or an AI chat surface in this iteration.

Selecting a saved/recent/library suggestion applies that query through the existing global search. A filename suggestion is a query completion, not an instruction to open an inspector or bypass gallery results.

### 3. Saving and recalling searches

- Add a small **Save this search** action in the suggestions panel when the input contains a non-empty query. It must sit outside the listbox options so interactive buttons are not nested inside role=option elements.
- Saving stores the query text itself and uses that text as its display label. Avoid a second naming dialog for this first version.
- If the current query is already saved, change the action to **Remove saved search**. This provides a clear way to remove a saved item after selecting it, without placing nested remove buttons inside listbox rows.
- Deduplicate saved entries case-insensitively while preserving the original displayed query. Keep a bounded list of up to 20 saved searches. When full, provide a visible, non-destructive limit message rather than silently replacing another saved item.
- Track up to 8 recent queries. Add a recent entry only when the owner commits/leaves a changed query, presses Enter, or chooses a suggestion—not for every intermediate keystroke during the live 220ms search updates. Move duplicates to the top.
- Provide a **Clear recent searches** action. Removing a recent entry or clearing history must never remove saved entries.
- Store these small query-only preferences in versioned localStorage keys, with runtime validation, safe handling of malformed/old values and a graceful in-memory fallback when browser storage is unavailable. Do not store image IDs, file paths, active filter values or whole gallery URLs.
- Saved/recent suggestions are local to that browser profile. They are not synchronized between browsers or devices in this first version; account-level/cloud synchronization is not part of the current single-owner product model.

### 4. Smart suggestions from the local index

- Provide suggestions from the existing MariaDB image index only. Search visible library sources and return filename plus a relative-path hint; never crawl the mounted filesystem from the autocomplete request.
- Reuse the existing search normalization and escaping rules so punctuation/separator behavior does not disagree with the actual Gallery search.
- Start suggestions only after at least two meaningful characters; cap query length consistently with the existing 160-character search limit and return at most six indexed matches.
- Use a short suggestion debounce separate from the Gallery's existing 220ms search debounce. Cancel or ignore stale in-flight requests so an older response cannot replace suggestions for the newer query.
- A dedicated read-only endpoint such as GET /search/suggestions?q=... is the proposed boundary. It must run behind the existing authentication middleware, return a small JSON payload, set an appropriate no-store cache policy, and expose only visible-source filename/relative-path values.
- Keep the suggestion request separate from gallery search requests. It must not swap the Gallery, push browser history, change pagination, clear active filters or trigger notifications.
- **Performance gate:** inspect the query plan and latency before shipping live index suggestions. The existing search uses substring/normalization expressions; do not blindly run an unbounded full substring scan on every keypress. Reuse a bounded, measured query path, rank exact/prefix/normalized candidates deterministically, and cap results. Add an index or schema migration only if measured query plans justify it; do not create an unverified index or add a database table for saved searches.
- Set an explicit target of p95 at or below 150ms for the server-side suggestion response on the representative 10k-image fixture, excluding the input debounce and browser rendering. If the measured query cannot meet this target without an unbounded scan, keep the local saved/recent suggestions and Search for action usable while the indexed suggestion path is improved.
- If the existing catalog query cannot meet the interactive latency budget on the representative 10k fixture, keep the saved/recent/local-query suggestions and the explicit Search for action usable while adjusting the indexed suggestion query. Do not sacrifice normal search correctness or block typing on autocomplete.

## Interaction and accessibility contract

Treat the field and its popup as one keyboard-operable combobox:

- Keep the native input and form as the source of truth. Expose role=combobox, aria-autocomplete=list, aria-expanded, aria-controls and aria-activedescendant consistently while the popup is open.
- Expose suggestion entries as listbox options with stable IDs, correct selected/active state and readable accessible names. Keep save/remove/clear-history actions as separate native buttons outside the listbox.
- Arrow Down/Up moves the active option; Enter chooses the active option or submits the current query when none is active; Escape closes the popup without clearing or submitting the query. Tab follows normal document focus order and does not trap focus in the popup.
- Pointer/touch selection and keyboard selection must produce the same result. Keep focus in the search field when a suggestion is chosen so continued editing is natural.
- Announce loading, result count, no matches, storage errors and save/remove feedback through a restrained status region. Avoid announcing every keypress or the full result list repeatedly.
- Preserve the existing global shortcuts and their protections against repeated, composing, Alt-modified and editable-target events. Do not let combobox key handling steal the /, Ctrl+K or Cmd+K behavior.
- Keep a visible focus ring distinct from the selected option. Check contrast in both themes and at high zoom; do not use colour alone to indicate the active option.
- Use at least 44px touch targets for actionable rows/buttons on coarse pointers. The panel must fit narrow mobile viewports without horizontal overflow and remain scrollable when the result groups exceed the available height.
- Respect prefers-reduced-motion: use the existing popover's reduced-motion behavior and remove non-essential movement. No suggestion or saved state may rely on animation to communicate selection.

## Architecture and data boundaries

- Keep the global search form server-rendered in views/index.html; keep the actual search query in its native named input and the current HTMX form.
- Keep the behavior in a focused TypeScript browser controller (or a small extracted module from client/app.ts) that reads/writes the input and form rather than owning a duplicate query model.
- Use existing popover helpers from client/popover-motion.ts and the existing Folio theme, focus, elevation and spacing tokens. Do not add a combobox/dropdown dependency.
- Keep the server suggestion handler read-only and separate from pageData rendering. A small pure helper under src/catalog/ is appropriate for suggestion normalization/ranking and can be tested without MariaDB.
- Remove the obsolete React SearchSubmit island from ui/src/main.tsx and delete ui/src/components/search-submit.tsx when the replacement is implemented. Rebuild generated static/ui/ and static/js/ outputs only through the existing build scripts; never hand-edit generated assets.
- Do not introduce a saved-search database table, user-profile model or new server-side preference persistence in this single-owner iteration. Browser storage is the saved-search authority.
- Do not add AI/LLM calls, external search providers, remote autocomplete, OCR, image-embedding or semantic visual search. Those would require a separate product and privacy/performance decision.
- Keep original image folders read-only and do not store or expose absolute host/container source paths in suggestion responses.

## Delivery sequence

1. **Baseline and contracts:** capture the current top-bar search in light/dark themes and desktop/mobile widths. Add unit contracts for saved/recent validation, deduplication, limits and suggestion normalization before changing the controller.
2. **Suggestion query:** implement the pure catalog suggestion/ranking helper and authenticated read-only JSON endpoint. Inspect SQL plans and measure query latency against the representative 10k fixture before enabling per-keystroke suggestions. Add no schema objects unless benchmark evidence requires them.
3. **Combobox behavior:** implement the anchored panel, local saved/recent suggestions, active-option keyboard model, clear/save/remove/clear-history actions, request cancellation, status announcements and storage fallback. Preserve one query source: the native input.
4. **Remove the submit island:** delete the trailing Search button and its React island, remove stale styles/registration, and rebuild generated assets using the existing client/UI build commands.
5. **Regression and polish:** extend MariaDB/Chromium runtime coverage for form semantics, search requests, query suggestions, save/recent lifecycle, keyboard/focus, history, light/dark, narrow mobile, coarse-pointer targets, reduced motion, storage-disabled and stale-response cases. Update PRODUCT.md, DESIGN.md, the component contract/inventory, .impeccable/surfaces/views-index-html.md and README search description to match the delivered behavior.

## Acceptance criteria

- No Search submit pill, Search button mount or stale Search-submit styles remain. The field keeps its 44px rounded geometry, leading icon, 520px desktop maximum and keyboard shortcut.
- Typing continues to update the Gallery after the existing debounce; Enter submits immediately; clear works; choosing any suggestion uses the same query form and never unexpectedly opens the inspector.
- Saved and recent entries appear in the correct groups; save/remove/clear-history actions work; duplicate and list limits are enforced; browser reload preserves saved/recent queries; corrupt/unavailable storage does not break search.
- Only query text is saved. Category, sort and applied filter state retain the existing non-persistent behavior.
- Indexed suggestions are limited to visible sources, do not read the filesystem, do not reveal absolute paths, and do not cause Gallery swaps or history changes.
- The suggestions panel is keyboard-complete, screen-reader understandable, focus-safe, responsive, theme-aware and usable at high zoom with at least 44px coarse-pointer targets.
- Slow/stale/error autocomplete responses cannot overwrite newer suggestions or block the normal search path. The suggestion query meets its documented latency budget on the representative fixture; any schema/index change is justified by captured query-plan evidence.
- No new runtime dependency, saved-search database table, external provider or AI behavior is introduced.
- The full application CI, MariaDB/Chromium runtime and Docker Compose smoke, generated-asset synchronization, full-history secret scan and any applicable advisory lint pass on the exact implementation PR head. Owner visual, physical-touch and screen-reader acceptance is recorded separately.

## Explicit non-goals

- Search inside image pixels, OCR text, metadata not already indexed, project names or visual similarity.
- Natural-language/AI search, embedding/vector database, cloud synchronization or multi-user search profiles.
- Persisting Gallery filters, category, sort or full URL as part of a saved search.
- A mini gallery of image thumbnails or direct inspector opening from autocomplete.
- Replacing Nunjucks/HTMX, moving search state into a React island, adding a component library or changing Gallery pagination/history semantics.
