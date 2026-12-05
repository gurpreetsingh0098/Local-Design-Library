# Folio A3 — Asset and runtime benchmark baseline

**Status:** 10K BASELINE CAPTURED — VERIFIED (2026-12-05)  
**Implementation branch:** `perf/a3-runtime-baseline-2026-12`  
**Benchmark workflow:** `.github/workflows/performance-benchmark.yml`  
**Successful run:** [Folio A3 performance benchmark #47498777686](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47498777686)  
**Artifact:** [`folio-a3-performance-10000` — ID `15924051870`](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686/artifacts/15924051870) (retained through 2027-01-04)  
**Measured source head:** `512c5083b2b5489054828941ac42c82f8cbe08f1`  
**Owner data:** Not used

## Purpose and result

Replace the November 24 asset-only snapshot with a reproducible, disposable CI baseline for Folio's MariaDB queries, browser routes, responsive gallery controls, previews, indexing worker and shipped assets.

The default 10,000-row run completed successfully. The production-mode loopback authentication preflight passed; all 13 SQL query-plan/latency cases completed; all six viewport/theme profiles completed; the disposable preview cases completed; and the real worker scanned and analysed all 24 fixture images. The benchmark uploaded both the runtime data and asset-payload comparison. The result satisfies the first-baseline acceptance criteria for PP1.

The 100,000- and 500,000-row tiers remain opt-in stress runs and were **not run** for this baseline. This report does not establish large-catalogue capacity limits or performance budgets.

## Safety and execution model

- The run created a unique MariaDB schema and temporary app database user, both removed during cleanup.
- The app used a disposable synthetic image root. It did not mount, traverse, copy, hash or change the owner's image library.
- The 10,000 catalogue rows were synthetic metadata; eight small fixture files supported catalogue/preview measurements.
- A separate 24-PNG source exercised the real index worker and visual-analysis path. The metadata-only catalogue source was hidden before this phase because Folio's visual-analysis queue selects candidates across visible sources.
- The run used production-mode loopback HTTP solely for the isolated authentication preflight. Its session cookie had `Secure=false` because the test is HTTP loopback; this is not the public/TLS cookie configuration.
- The benchmark changed no production index, pagination, preview concurrency, worker batch size, cache, icon or React-loading behavior.

## Environment and methodology

| Attribute | Recorded value |
|---|---|
| Run / time | `9a2ef7041186`; 2026-12-05 08:24:08–08:24:24 UTC |
| Catalogue | 10,000 synthetic rows; 8 physical catalogue fixture files |
| Worker fixture | Separate 24-PNG source |
| Runtime | Node.js 26.14.0; MariaDB 11.4.14 |
| Image pipeline | Sharp 0.35.6 |
| Browser | Chromium 159.0.8154.6 |
| Runner | Linux x64; four Intel Xeon 6975P-C vCPUs; approximately 16.46 GB host memory |
| Container limits | cgroup CPU/memory limits were not exposed by this runner |
| Browser matrix | 1440×900, 768×1024 and 390×844; light and dark |
| SQL sampling | Two warm-ups plus nine measured samples per query; nearest-rank p50/p95 |
| Query plans | MariaDB `ANALYZE FORMAT=JSON` captured for each SQL case |
| Browser sampling | Fresh Chromium context for each viewport/theme; initial navigation, same-origin Resource Timing, LCP, CLS, INP event-duration proxy and gallery fetch samples |
| Preview sampling | One cold generation, 12 warm reads and six concurrent cold requests |
| Worker sampling | Real 24-file synthetic scan; elapsed time, queue age, throughput and sampled Linux `/proc` RSS/CPU ticks |

## MariaDB query baseline

All times are milliseconds. Each case has nine measured samples after two warm-ups.

| Query case | Rows returned | p50 | p95 |
|---|---:|---:|---:|
| Category counts | 12 | 2.461 | 2.636 |
| Gallery first page, name | 80 | 12.390 | 12.593 |
| Gallery deep page, name | 80 | 21.989 | 23.048 |
| Filename exact | 1 | 6.459 | 7.157 |
| Filename prefix | 80 | 9.741 | 10.258 |
| Filename substring | 80 | 10.490 | 10.782 |
| Filename normalized search | 80 | 1.081 | 1.131 |
| Sort: changed | 80 | 12.809 | 13.025 |
| Sort: size | 80 | 12.434 | 13.042 |
| Sort: name descending | 80 | 14.201 | 14.580 |
| Combined active filters | 80 | 9.970 | 10.010 |
| Project collection page | 80 | 9.848 | 10.057 |
| Inspector neighbour list | 10,000 | 20.428 | 24.623 |

### Query-plan signals to investigate, not automatic optimization instructions

- Category counts used `images_source_category` with a reference access path.
- The first gallery page used `images_source_path` as a range access path, but still read the 10,000-row source before sorting the page.
- The deep gallery page used a full scan (`ALL`) of 10,000 rows and a filesort that considered 8,080 rows, used seven sort passes and did not use the priority queue. Its p95 was 23.048 ms at this fixture scale.
- Exact, prefix and substring filename cases read 10,000 source rows in the captured plans. The normalized-search case examined 773 rows and returned 80.
- The inspector-neighbour case returned all 10,000 matching IDs and used a full scan. This supports the already identified bounded-neighbour-query candidate; it does not by itself prove a user-visible production bottleneck.

Do not change indexes, OFFSET/keyset pagination, normalized search or inspector navigation from this single scale. Repeat at larger opt-in tiers and preserve every filter, sort and relevance contract before proposing an optimization.

## Chromium responsive baseline

Navigation and gallery figures are milliseconds; transfer is same-origin Resource Timing bytes. CLS and the INP proxy are synthetic lab values.

| Viewport | Theme | Response start | DOMContentLoaded | Transfer bytes / resources | LCP | CLS | INP proxy | Gallery fetch p50 / p95 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1440×900 | Light | 69.3 | 117.2 | 19,069 / 89 | 172 | 0.02795 | 24 | 26.4 / 89.0 |
| 1440×900 | Dark | 46.5 | 128.5 | 19,069 / 89 | 128 | 0.19609 | 24 | 25.3 / 63.5 |
| 768×1024 | Light | 46.7 | 106.9 | 22,777 / 101 | 104 | 0.05164 | 24 | 24.9 / 74.8 |
| 768×1024 | Dark | 48.0 | 124.8 | 22,159 / 99 | 176 | 0.02619 | 24 | 24.8 / 66.2 |
| 390×844 | Light | 38.9 | 87.9 | 12,271 / 67 | 84 | 0.09578 | 24 | 25.0 / 29.2 |
| 390×844 | Dark | 38.3 | 75.7 | 11,344 / 64 | 104 | 0.00811 | 24 | 24.6 / 28.4 |

Search and Filters control observations:

- Desktop and tablet search inputs were visible and the exercised search interaction completed. Filters opened and closed in both themes at all three viewport sizes.
- At 390×844, the search input existed but had zero layout width and was not visible; the benchmark deliberately did not attempt to type into it. This is a recorded responsive-state observation, not a claim that the mobile search affordance is broken or tested.
- The dark desktop CLS of 0.19609 is the largest lab result; the light mobile result is 0.09578. Both deserve a repeatable layout-shift investigation, but the lab run observed only two interactions per profile and cannot establish field CLS or a production defect.
- LCP ranged from 84–176 ms in this synthetic fixture. The 24 ms INP figure is only the maximum observed interaction-event-duration proxy, not field INP or CrUX.

### Inspector and picker route latency

| Viewport / theme | `/images/1` p50 / p95 | `/projects/1` p50 / p95 | Project picker p50 / p95 |
|---|---:|---:|---:|
| 1440×900 light | 24.8 / 30.5 | 33.3 / 43.6 | 1.9 / 6.8 |
| 1440×900 dark | 24.2 / 24.7 | 32.5 / 34.6 | 1.8 / 2.0 |
| 768×1024 light | 24.5 / 25.9 | 30.6 / 34.4 | 1.8 / 2.4 |
| 768×1024 dark | 23.7 / 29.3 | 30.2 / 31.0 | 1.7 / 2.0 |
| 390×844 light | 23.6 / 26.6 | 30.0 / 31.3 | 1.7 / 1.8 |
| 390×844 dark | 22.8 / 23.2 | 30.6 / 31.3 | 1.7 / 2.1 |

## Preview and worker baseline

| Measurement | Result |
|---|---:|
| Cold preview generation | 7.7 ms; 96 bytes |
| Warm preview reads | 12 samples; p50 2.0 ms; p95 2.8 ms |
| Concurrent cold preview reads | 6 requests; p50 8.0 ms; p95 9.6 ms |
| Worker scan | Complete; 24 discovered / 24 processed |
| Worker elapsed / throughput | 1,210.769 ms / 19.822 images per second |
| Queue age | 1,210.769 ms |
| Peak sampled worker RSS | 138,158,080 bytes (about 131.8 MiB) |
| Worker CPU clock ticks | 40 user+system ticks; not converted to a percentage |

The worker result is from a disposable 24-file scan and analysis queue. It is not a sustained load, a production queue-age measurement or a resource-limit recommendation.

## Shipped asset comparison

The offline compression comparison uses baseline commit `c7444f01ee695f165e60c87a79f09185ccbc7519`; gzip level 9 and Brotli quality 5. Totals exclude headers, TLS, caches and response negotiation.

| Total | Baseline bytes | Current bytes | Delta |
|---|---:|---:|---:|
| Raw | 4,644,468 | 4,721,711 | +77,243 (+1.663%) |
| gzip | 4,150,539 | 4,163,163 | +12,624 (+0.304%) |
| Brotli | 4,143,452 | 4,155,030 | +11,578 (+0.279%) |

The largest per-file raw changes were `static/css/app.css` (+42,768 bytes; gzip +6,607; Brotli +6,180) and `static/js/app.js` (+38,662; gzip +6,604; Brotli +6,020). The Material Symbols WOFF2 font (4,001,808 raw bytes) and vendored HTMX did not change. These are offline bundle comparisons, not measured network transfer or a decision to split/subset assets.

## Interpretation and next work

1. Treat this as the pinned **10k CI lab baseline**. Preserve the run, source head, environment and methodology when comparing future results.
2. Investigate the deep-page filesort, inspector-neighbour scan, and dark-desktop/mobile layout-shift observations with focused reproductions before changing product code.
3. Keep 100k and 500k catalogue runs opt-in/scheduled; they were not part of this run. Do not set Folio-specific p50/p95 budgets from a single run.
4. Continue with A4: pilot a fast contributor-check command and a full verification command, establish the narrow Biome scope, and test any development Compose overlay before enabling it.
5. Keep the master's Phase 5 manual visual/touch/keyboard/screen-reader acceptance as a separate owner-only gate. This CI artifact is not a substitute.

## Evidence and limitations

- [Successful A3 workflow #47498777686](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47498777686); artifact ID `15924051870`.
- The artifact's authentication preflight passed (HTTP 302 to `/`, same-origin, and authenticated home HTTP 200). The preflight used an isolated loopback deployment and did not use owner data.
- [Application CI #47498781987](https://github.com/gurpreetsing0089/Local-Design-Library/actions/runs/47498781987), [MariaDB/Chromium + Docker Compose runtime #47498781976](https://github.com/gurpreetsing0089/Local-Design-Library/actions/runs/47498781976) and [full-history secret scan #47498781955](https://github.com/gurpreetsing0089/Local-Design-Library/actions/runs/47498781955) all passed on implementation head `512c5083b2b5489054828941ac42c82f8cbe08f1`.
- The artifact records a CI runner with no finite cgroup CPU/memory limits. Do not compare its timings directly with a local machine or a differently provisioned runner.
- Resource Timing transfer sizes are same-origin browser estimates, not packet captures. INP is an event-duration proxy, not field INP. CLS is lab data with two observed interactions per profile. The worker measurement is a single 24-file fixture, not a sustained workload.
- This run used synthetic catalogue and image fixtures only. No owner image library, production database, persistent worker queue or external telemetry was accessed.
