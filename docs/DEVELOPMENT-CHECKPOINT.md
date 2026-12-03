# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Main baseline used for this checkpoint revision:** `faf8ac8bf87b6b95c654fc6ea053f4fe682118f5`
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. Its exact latest PR head `910ca02575b00693ebd9406c5a2260e9edba1874` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Stage 2 provider-policy review:** merged in [PR #220](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/220) as `faf8ac8`. Exact head `bf853adb0e318a972750cec58fadba86a374c9e9` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47048937820), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47048937704/job/144055628169), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47048937704/job/144055628485), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47048937616).
- **Open PRs/issues:** none returned at the post-merge live query. Re-query on every resume.

## Current workstream state

**External media capture / Timeline**
- **Stage 1 — link-only capture:** MERGED — VERIFIED (PR #212, with accessibility follow-up #216). It supports validated public links, canonical deduplication, Timeline listing, CSRF-protected removal and link-only fallback.
- **Stage 2 policy/architecture review:** MERGED — VERIFIED as documentation (PR #220). Files updated: `docs/decisions/ADR-002-capture-provider-egress.md`, `docs/superpowers/plans/2026-12-03-capture-provider-egress-and-stage2.md`, `docs/superpowers/specs/2026-12-03-external-media-capture-timeline-design.md`, and the master roadmap.
- **Stage 2 implementation:** BLOCKED. ADR-002 remains Proposed and ADR-001 remains Proposed. PR #220 did not accept either ADR or authorize a provider request, worker, gateway, new egress host, API key or Docker network change.

## Reconciled provider-policy decisions

- Meta documents tokenless public oEmbed for Instagram and Threads, with 1,000 requests per endpoint/hour; Instagram's endpoint is documented. The exact Threads endpoint/path and schema remain unresolved. Do not infer it from generic Meta oEmbed or Instagram.
- YouTube policy requires an MFK lookup for every embedded video. Proposed lookup: public Data API v3 `videos.list` using the canonical 11-character video ID and `part=id,status`; require explicit `status.madeForKids === false` before loading a player.
- MFK=true, missing, stale, absent-video, inaccessible, rate-limited, quota-exhausted or failed lookup results must remain link-only.
- The optional YouTube lookup adds exact `www.googleapis.com:443` egress and a server-side `YOUTUBE_DATA_API_KEY`, proposed for the capture worker only. Neither is authorized or enabled.
- Proposed MFK-status freshness is 24 hours; non-authorized YouTube API data must be refreshed or deleted within 30 calendar days. Store only the Boolean and timestamp.
- YouTube API use additionally requires Folio Terms/privacy-policy acceptance and disclosures, YouTube Terms link/agreement, Google Privacy Policy link and data-use disclosure. Without these and the approved secret/egress boundary, YouTube remains link-only.
- Stage 2 must not begin until the owner explicitly accepts ADR-002, applicable ADR-001 decisions are accepted, exact provider contracts are verified, and supported-host egress enforcement is tested separately on Linux Docker Engine and Windows Docker Desktop.

## Other outstanding owner/local-environment gates

- Docker readiness Phase 1 operator acceptance: local Docker-host backup/restore drill with app and worker stopped during restoration.
- One-time legacy catalog cutover verification against the user's actual database and original image folders.
- Cross-phase shell/sidebar/gallery screenshot review in the Docker-hosted app.
- Master redesign Phase 5 manual acceptance (responsive, themes, keyboard/focus, touch, zoom/reduced motion and screen-reader review). Phase 6 remains gated on Phase 5.
- These cannot be completed from GitHub source inspection or CI alone. Do not mark them passed without owner/device/local evidence.

## Next action

1. Obtain explicit owner review/acceptance of ADR-002 and, where applicable, ADR-001 before implementation. This request is a genuine approval dependency; autonomous continuation does not imply approval.
2. Before any Stage 2 work, complete the remaining exact Threads contract research and Linux/Docker Desktop host-specific egress-validation plan. Keep provider calls disabled until verified.
3. Independently complete the local Docker restore and catalog cutover acceptance when the owner-controlled environment is available.
4. Resume the visual QA / master Phase 5 manual run sheet only with actual Docker-host browser/device evidence.

## Resume checklist

- [x] Reconcile live GitHub state, merge PR #218 and verify its exact-head gates.
- [x] Review provider policy requirements and merge the documentation refinement in PR #220 with all four exact-head gates passing.
- [x] Keep ADR-001 and ADR-002 unaccepted and provider requests disabled.
- [ ] Obtain owner ADR decisions and complete host-level egress validation before Stage 2 implementation.
- [ ] Record local restore/catalog and manual UI acceptance when actually performed.
