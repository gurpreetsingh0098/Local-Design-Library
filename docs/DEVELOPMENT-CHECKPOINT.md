# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Bootstrap and repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Current main baseline:** `dd68bfa33db2baf007fc29a9484c5fb0c711249c`
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. All four required checks passed on exact head `910ca02575b00693ebd9406c5a2260e9edba1874`: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Current work branch:** `docs/stage2-youtube-policy-gate-20261203`. The branch had advanced to `51f1497c4e8bd835faf7b0ec868549e132c8c449` before this final checkpoint reconciliation; re-fetch the branch ref for the actual latest tip.
- **Pull request reconciliation:** match the open PR's `head.ref` and `head.sha` to the live branch ref. A PR snapshot for this branch was observed pinned to an earlier SHA after a later commit moved the branch. Do not use checks for that earlier PR head to verify the newer branch tip; create a fresh PR from the exact latest branch ref if the existing PR does not track it.
- Re-query open PRs, issues, branches and Actions on every resume.

## Current task

**Task:** Reconcile External Media Stage 2 provider-policy and restricted-egress proposals against current official documentation.

**Status:** IMPLEMENTED — UNVERIFIED. This is a documentation-only work unit. The current branch contains the ADR, plan, specification and roadmap updates plus this checkpoint; GitHub Actions must be checked on the exact latest commit before the PR can become ready or merge.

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
- Current Stage 2 documentation branch: no latest-head checks are recorded yet for the tip produced by this checkpoint update. Check all four on the exact live branch/PR head; do not carry forward results from earlier SHAs.
- Local commands, clone-local Git hooks, local browser/device checks, live Meta/YouTube provider calls and supported-host egress tests have not been run from this connected GitHub environment.
- CI for the current app stack does not validate the proposed future provider network topology.

## Blockers and next action

1. Re-fetch the branch ref and any PR head for `docs/stage2-youtube-policy-gate-20261203`; ensure the PR head exactly matches the live branch tip.
2. If no PR tracks the exact tip, create a fresh draft PR from that branch and inspect its latest-head CI, MariaDB/Chromium, Docker Compose and full-history secret-scan results.
3. If all four gates pass and the final diff remains scoped, mark the current PR ready and merge via the normal squash workflow.
4. Keep Stage 2 implementation blocked until the repository owner explicitly accepts ADR-002, applicable ADR-001 decisions are accepted, provider contracts are verified, and the supported Docker hosts pass the host-level egress checks.
5. The exact Threads endpoint remains unresolved; do not guess or implement it.
6. YouTube remains link-only unless the optional Data API key, `www.googleapis.com:443` egress, MFK lookup, data retention and terms/privacy requirements are approved and implemented.
7. The Docker-host restore drill, legacy user-catalog cutover, shell/sidebar/gallery screenshot review and master redesign Phase 5 manual acceptance remain owner/local-environment work. Do not close those gates using source review or CI alone.

## Resume checklist

- [x] Reconcile live main and verify PR #218 merged.
- [x] Read the current master roadmap and Stage 2 ADR/plan.
- [x] Review official provider-policy sources and update the proposal without enabling any provider call.
- [ ] Match the current PR head to the live branch tip.
- [ ] Verify the Stage 2 documentation PR on its exact latest head.
- [ ] Update the checkpoint after the next coherent verified work unit.
