# Folio A3 — Asset and runtime benchmark baseline
**Status:** HARNESS IMPLEMENTED — WORKER-QUEUE ISOLATION FIX ADDED — FIRST COMPLETE BASELINE RUN PENDING
**Implementation branch:** `perf/a3-runtime-baseline-2026-12`
**Benchmark workflow:** `.github/workflows/performance-benchmark.yml`
**Owner data:** Not used
## Purpose
Replace the November 24 asset-only snapshot with a reproducible, disposable CI baseline for Folio's current gallery, MariaDB, browser, preview and indexing-worker paths. This is measurement work only. Do not change indexes, pagination, preview concurrency, worker batch sizes, caching, icon assets or React loading from assumptions in this report.
## Safety and execution model
- Every run creates a uniquely named MariaDB schema and a dedicated short-lived application DB user, then drops both in cleanup.
- The app uses a temporary synthetic image root. The benchmark never mounts, traverses, copies, hashes or changes the owner's image library.
- Eight small generated PNGs support preview measurements. A separate 24-PNG fixture exercises the real index worker and visual-analysis path.
- The normal PR check remains unchanged. A dedicated Actions workflow runs the baseline; the 100k and 500k catalogue tiers are explicit manual stress options.
- The 10k baseline is the default run. Larger tiers must be selected intentionally and compared only against like-for-like runner and dependency environments.
## Measurement coverage
| Area | Captured evidence |
|---|---|
| Catalogue | 10k / 100k / 500k synthetic rows |
| MariaDB | Category counts, initial/deep page, exact/prefix/substring/normalized filename search, sort variants, active filters, project page and inspector-neighbor query |
| Query plans | MariaDB `ANALYZE FORMAT=JSON` result for each SQL case |
| Query latency | Two warm-ups and nine samples per case; p50, p95, min and max |
| HTTP / browser | Gallery request p50/p95; first navigation response timing and same-origin Resource Timing transfer sizes |
| Viewports/themes | 1440×900, 768×1024 and 390×844 in both light and dark |
| Web vitals | Lab LCP, CLS and an event-duration INP proxy when Event Timing is supported |
| Preview | Cold generation, 12 warm server reads and six concurrent cold requests |
| Worker | Real 24-file synthetic scan + visual-analysis throughput, elapsed time, queue age and sampled worker RSS where Linux `/proc` is available |
| Asset payload | Existing pinned raw/gzip/Brotli comparison via `npm run perf:assets` |
## Run and artifact
The GitHub Actions workflow runs the 10k tier when the A3 branch receives its benchmark workflow. It also supports manual `workflow_dispatch` selections for 10k, 100k and 500k.
Each successful run uploads:
- `runtime-benchmark.json` — environment, workload, plans and timings.
- `asset-payload.json` — the existing reproducible asset payload comparison.
The actual run URL, artifact ID and observed baseline values will be added below after the exact workflow run succeeds. No timing values are pre-filled or inferred.
## Interpretation limits
- These are CI lab measurements for the recorded runner, MariaDB, Node, Sharp and Chromium versions. They are not the owner's local-machine performance and are not real-user field data.
- Browser Resource Timing `transferSize` is a same-origin browser estimate, not a packet capture or TLS/network proxy measurement.
- The INP value is explicitly labelled an event-duration proxy, not field INP or CrUX.
- The worker RSS sample is best-effort Linux `/proc` data. Missing samples remain null; do not infer zero resource use.
- Establish Folio-specific p50/p95 budgets only after this repeatable baseline has completed. Keep the 100k/500k workload separate from routine PR checks.
## First baseline result
**Pending; no complete baseline artifact exists yet.** Runs `47488471835` and `47489745548` on earlier revisions each inserted the 10,000-row synthetic catalogue and completed all 13 MariaDB query-plan/latency cases, then failed at Chromium login with HTTP 400 (`The page expired`). The same-origin `fetch` retry did not solve it. Source inspection correctly found that the benchmark server uses `NODE_ENV=production` on plain HTTP loopback, while `sessionCookieSecure()` defaults to Secure cookies in production. The benchmark-only `SESSION_COOKIE_SECURE=false` override was first attached to the indexing worker by mistake (`92719f836c38007357774102d260727c70a59d05`), then moved to the actual browser-facing web-server child (`afbf9e3da03e9353b2f5dbf1c821b9c3f9ec0625`). Earlier diagnostic run #47490185956 showed an empty cookie jar before that correct server-child override; it is not evidence about the later revision. The latest run #47490337421 again completed all 13 SQL cases and reached the native Chromium login form. Its job log pinpoints the immediate harness exception: `login()` treated a redirect response as a failed `!response.ok()` result and called `response.text()`, which Playwright rejects with `Response body is unavailable for redirect responses`. The login handler in `server.ts` intentionally returns `res.redirect('/')` after successful password validation and session rotation. The exception therefore masked the redirect target and post-login cookie snapshot; it did not prove that the corrected cookie override still failed. The harness now accepts only a 302/303 same-origin redirect to `/` plus a stored `ldl_session` cookie, reports only redacted cookie metadata, and runs a focused auth-only Chromium preflight before the full 10k benchmark. The complete A3 result remains pending until a successful artifact records all query, browser, preview and worker metrics.

The auth-preflight-enabled run #47496966233 on commit `045c09654354cf7df0486e6c57be3a4b06313914` passed the isolated production-mode login check and completed all 13 SQL measurements. It then failed in the related-route browser evaluation with `ReferenceError: percentile is not defined`: Playwright serializes the callback into Chromium, so the callback cannot capture the Node module's `percentile()` helper. The 571-byte artifact `15922029161` is partial and is not a baseline. The fix returns raw per-route duration samples from Chromium and computes p50/p95 in Node; the redundant `SESSION_COOKIE_SECURE=false` override has also been removed from the indexing-worker child, leaving it only on the HTTP loopback web-server child. The full 10k run must pass again before A3 is complete.


The auth-preflight-enabled run #47497220797 on commit `8ca5b32dd315fe441983e325f97929edf80a7ee9` passed the focused login smoke, inserted all 10,000 synthetic catalogue rows and completed the 13 SQL query-plan/latency cases. The fixed Chromium percentile aggregation proceeded, but the browser matrix then timed out trying to fill `#global-search`: the element existed in the DOM but Playwright reported that it had no visible layout box. The 571-byte artifact `15922448622` is partial and is not a baseline. The matrix now records the search input/form/topbar geometry and computed display/visibility/opacity for every viewport/theme, and exercises the search only when the input has a visible box. Filter-trigger geometry is recorded similarly, with interaction only when visible. This preserves the responsive layout finding while allowing independent gallery/inspector route, preview and worker measurements to continue. The next successful artifact must be inspected before A3/PP1 can be marked complete.


The run on head `030498f08d13a898aeade19b24e9ebb340f89dea` passed the production-mode auth preflight, loaded the 10,000-row synthetic fixture and completed all 13 SQL cases. It reached the first browser profile (`1440x900`, light) but timed out waiting for `details.gallery-filter-disclosure--panel[open]` after clicking the filter summary. The 571-byte artifact `15922214929` is partial. The benchmark had performed the search input interaction immediately before the filter interaction; the search form updates `#content-region` asynchronously through HTMX. The revised sequence exercises and records the native filter disclosure first, then performs the search interaction and waits for `htmx:afterSettle` (bounded to five seconds). Each interaction result is recorded rather than silently assumed; a failed open/close or an unsettled search remains visible in the profile data while independent route/preview/worker measurements continue.


Run #47497980212 on head `6623e21eb40949b4cc96f1e060fb8a62778c11fb` passed auth, the 10,000-row fixture and all 13 SQL cases. The filter disclosure opened, but the benchmark then tried to close it by clicking the summary again. At the mobile profile (`390x844`, dark), the expanded panel overlays the summary and its contents intercepted the pointer; Playwright timed out. The 571-byte artifact `15922689256` is partial. Folio provides a real `.gallery-filter-panel-close` button (`data-gallery-filter-close`) in the expanded panel, and the client controller handles that control by closing the owning details element and restoring focus to its summary. The benchmark now uses this actual close affordance and continues to verify the closed state. This corrects the test interaction to match the live UI rather than changing product behavior.


Run [#47498261007](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47498261007) on head `d7833a8815ef248a18dfca4d3487ad54634859bc` passed the production-mode authentication preflight, inserted the 10,000-row synthetic catalogue, completed all 13 SQL query-plan/latency cases and ran all six Chromium viewport/theme profiles. It then timed out in the dedicated worker phase: the scan reached `complete`, but visual analysis did not reach 24/24 completed files within 150 seconds. The 571-byte artifact [#15923392928](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47498261007/artifacts/15923392928) is partial and is not a baseline.

The failure is in benchmark fixture isolation. Folio's real visual-analysis batch selects candidates globally across every visible source and orders unanalysed rows by image ID. The 10,000 metadata-only rows in the already-measured catalogue source therefore preceded the 24 physical PNGs in the worker source; the worker spent its bounded window attempting synthetic paths that intentionally do not exist. The scanner itself completed and no production worker defect was established. The harness now hides the disposable catalogue source after gallery/preview measurements and before starting the worker fixture, so only the 24-file source remains visible to the global visual-analysis queue. The worker completion assertion is unchanged. The next push-triggered 10k run must succeed and its complete artifact must be inspected before PP1 is complete.
