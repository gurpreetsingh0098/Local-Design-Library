# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Bootstrap and repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Current main baseline:** `dd68bfa33db2baf007fc29a9484c5fb0c711249c`
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. All four required checks passed on exact head `910ca02575b00693ebd9406c5a2260e9edba1874`: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Current work:** [PR #219](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/219), branch `docs/stage2-youtube-policy-gate-20261203`, draft. Its implementation head before this checkpoint update was `fa64864f02c59cd659e28b0f8527cf2ddcf0db89`; the branch was 4 commits ahead and 0 behind main.
- **Open PRs / issues at snapshot:** PR #219 is the only open PR; no open issues were returned. Re-query on every resume.

## Current task

**Task:** Reconcile External Media Stage 2 provider-policy and restricted-egress proposals against current official documentation.

**Status:** IMPLEMENTED — UNVERIFIED on the documentation implementation head `fa64864`. This checkpoint update itself advances the PR branch; re-fetch the live head and require all four latest-head checks before marking ready or merging.

**Files in scope:**
- `docs/decisions/ADR-002-capture-provider-egress.md`
- `docs/superpowers/plans/2026-12-03-capture-provider-egress-and-stage2.md`
- `docs/superpowers/specs/2026-12-03-external-media-capture-timeline-design.md`
- `docs/roadmap/MASTER-ROADMAP.md`
- `docs/DEVELOPMENT-CHECKPOINT.md`

## Reconciled Stage 2 policy findings

- Meta's current general oEmbed reference confirms tokenless public access for Threads and Instagram and the 1,000 requests per endpoint/hour limit; Instagram's endpoint is documented. The exact Threads path and response contract remain unconfirmed. Do not infer the Threads route from generic oEmbed or Instagram.
- YouTube's current policy requires looking up the Made For Kids status of every embedded video. The proposed lookup is public Data API v3 `videos.list`, with the canonical video ID and `part=id,status`, reading `status.madeForKids`.
- Proposed fail-closed behavior: only an explicit MFK=false permits a player; MFK=true, missing, stale, inaccessible, rate-limited, quota-exhausted or failed lookups remain link-only.
- This optional YouTube path adds exact destination `www.googleapis.com:443` and a server-side API key. The key is proposed as a capture-worker-only runtime secret; it is not approved or enabled.
- Proposed MFK-status freshness is 24 hours; non-authorized YouTube API Data must be refreshed or deleted within 30 calendar days. Store only the Boolean and check timestamp.
- YouTube API use also requires a Folio privacy policy/acceptance and YouTube Terms disclosures. If these product and legal notices are not implemented, YouTube remains link-only.
- **ADR-002 remains Proposed. ADR-001 remains Proposed.** This documentation review does not accept either ADR, authorize provider requests, add an egress host, or implement the worker/gateway. Host-level egress enforcement must be validated separately on Linux Docker Engine and Windows Docker Desktop.

## Verification boundaries

- PR #218 continuity rollout: all four required checks passed on exact head `910ca02575b00693ebd9406c5a2260e9edba1874`; merged as `dd68bfa`.
- PR #219 current implementation head `fa64864`: checks must be inspected on the newer head created by this checkpoint update; no passing results are carried forward from earlier heads.
- Local commands, clone-local Git hooks, local browser/device checks, live Meta/YouTube provider calls and supported-host egress tests have not been run from this connected GitHub environment.
- CI for the current app stack does not validate the proposed future provider network topology.

## Blockers and next action

1. Re-fetch PR #219's live head and inspect CI, MariaDB/Chromium, Docker Compose and full-history secret-scan outcomes for that exact SHA.
2. If all four gates pass and the final diff remains scoped, mark PR #219 ready and merge via the normal squash workflow.
3. Keep Stage 2 implementation blocked until the repository owner explicitly accepts ADR-002, applicable ADR-001 decisions are accepted, provider contracts are verified, and the supported Docker hosts pass the host-level egress checks.
4. The exact Threads endpoint remains unresolved; do not guess or implement it.
5. YouTube remains link-only unless the optional Data API key, `www.googleapis.com:443` egress, MFK lookup, data retention and terms/privacy requirements are approved and implemented.
6. The Docker-host restore drill, legacy user-catalog cutover, shell/sidebar/gallery screenshot review and master redesign Phase 5 manual acceptance remain owner/local-environment work. Do not close those gates using source review or CI alone.

## Resume checklist

- [x] Reconcile live main and merge PR #218.
- [x] Read the current master roadmap and Stage 2 ADR/plan.
- [x] Review official provider-policy sources and update the proposal without enabling any provider call.
- [ ] Verify PR #219 on its exact latest head.
- [ ] Update the checkpoint after the next coherent verified work unit.
