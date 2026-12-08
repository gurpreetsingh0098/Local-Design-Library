# Folio sidebar source-summary removal

**Status:** MERGED — VERIFIED  
**Date:** 2026-12-08  
**Pull request:** [#358](https://github.com/gurpreetsing0098/Local-Design-Library/pull/358)  
**Merge commit:** `8cfd2a085ee3be1f8a91c0cfc17a7611f87f799d`

## Goal

Keep Folio's shared sidebar focused on the brand and navigation. Remove the duplicated aggregate source summary that displayed connected, shown and hidden totals.

## Product decision

The sidebar should not repeat operational source status. The Settings Libraries page remains the single place to inspect each source folder's availability and change its visibility. Its per-folder status indicator and Hide/Show action remain.

## Scope

- Removed the aggregate summary markup and footer container from the shared Nunjucks shell.
- Removed only summary-specific CSS and collapsed-footer rules.
- Retained the small success/warning status-dot styling used by Settings.
- Kept source counts, source routes, source-manager data, folder visibility and server logic unchanged.
- Preserved Projects/category navigation, responsive drawer/collapsed sidebar behavior, Account menu, and the category-rail arrow/masked-edge refinement merged in PR #357.

## Acceptance and verification

- Sidebar has no aggregate connected/shown/hidden summary.
- Settings still shows per-folder availability and Hide/Show controls.
- Sidebar navigation and mobile drawer layout remain intact.
- Chromium browser regression checks and all exact-head workflows pass.

Exact tested head: `a693fea44fefef2ffc90400af752a8268157ce11`.

- Application CI: run `48075819320` — passed
- MariaDB/Chromium + Docker Compose runtime: run `48075819442` — passed
- Migration backup/restore recovery: run `48075819559` — passed
- Full-history secret scan: run `48075819381` — passed
- Biome TypeScript lint: run `48075819309` — passed

No generated browser assets were required because no client JS or React sources changed. Physical touch and live screen-reader observations were not performed; they remain optional and non-blocking.

## Rollback

Revert PR #358 if needed. Settings source-manager controls and underlying source data/routes are independent and remain unchanged.
