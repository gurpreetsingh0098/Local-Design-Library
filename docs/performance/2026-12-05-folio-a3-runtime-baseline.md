# Folio A3 — Asset and runtime benchmark baseline
**Status:** HARNESS IMPLEMENTED — FIRST BASELINE RUN PENDING (loopback cookie-policy correction committed; fresh run pending)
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
**Pending.** Runs `47488471835` and `47489745548` on earlier revisions each inserted the 10,000-row synthetic catalogue and completed all 13 MariaDB query-plan/latency cases, then failed at Chromium login with HTTP 400 (`The page expired`). The first correction moved login to same-origin page `fetch`, but the failure repeated, disproving the initial cookie-jar-only hypothesis. Source inspection then identified the actual mismatch: the benchmark starts the app with `NODE_ENV=production` but serves it over plain HTTP on loopback; `sessionCookieSecure()` therefore sets a Secure cookie by default. The browser did not return the session cookie, so the CSRF token read from the login page could not validate on POST. The benchmark-only `SESSION_COOKIE_SECURE=false` setting (commit `92719f836c38007357774102d260727c70a59d05`) did not resolve the issue: run #47489950364 again returned HTTP 400 after all 13 SQL cases. The prior APIRequestContext and same-origin `fetch` login attempts also failed. The native form flow also failed in run #47490059508 with HTTP 400 after the 13 SQL cases; artifact `15919883458` is only 160 bytes. Diagnostic run #47490185956 emitted safe details: `csrfLength=64`, `cookiesAfterGet=[]`, `cookiesAfterPost=[]`. The root mistake was in the harness patch location: `SESSION_COOKIE_SECURE=false` was added to the indexing worker's environment, while the browser-facing server (which actually owns the session cookie) remained `NODE_ENV=production` over HTTP. The correct server-child override is in commit `afbf9e3da03e9353b2f5dbf1c821b9c3f9ec0625`, but the corresponding run #47490337421 still failed immediately after starting the Chromium matrix and emitted no cookie snapshot in the log. Artifact `15919633701` is 160 bytes and is not a baseline. The exact failure point remains unresolved; do not conclude the override worked. Next isolate a minimal production-mode loopback authentication fixture, record only `Set-Cookie` presence/name/attributes and cookie-jar presence, then return to the full benchmark after the native form test passes.
