# Development Checkpoint — Folio

> This is the current recovery pointer. Reconcile it with live GitHub state before resuming; it is not a substitute for the master roadmap.

## Bootstrap snapshot

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Protocol rollout:** in progress on `chore/persistent-development-continuity`; see the live PR for the exact head SHA and current checks.
- **Baseline note:** the current master roadmap records its audited baseline and detailed outstanding work. Read `docs/roadmap/MASTER-ROADMAP.md` directly rather than copying roadmap status into this file.
- **Open PRs at initial inspection:** none were returned by the repository's open-PR search. Re-query live GitHub state on every resume.

## Current task

**Task:** Install the persistent development continuity protocol and make it discoverable to repository-aware agents and the Folio ChatGPT Project.

**Status:** IMPLEMENTED — UNVERIFIED until the documentation PR's exact head and required checks are inspected. This is a documentation/instructions change; no application behavior was intentionally changed.

**Files in scope:** `AGENTS.md`, `README.md`, `.development/chatgpt/PROJECT-INSTRUCTIONS.md`, `docs/DEVELOPMENT-CONTINUITY.md`, and this checkpoint.

## Verification

- **Application tests:** not run for this documentation-only bootstrap.
- **GitHub Actions:** inspect the live PR's checks; do not infer a pass from PR creation or a successful commit.
- **Local checkout/hooks/browser:** not available through the repository integration; not run.

## Next action

1. Inspect the continuity PR and confirm every changed file is present on its latest head.
2. Inspect the exact-head CI/required checks and comply with the repository's draft/ready/merge policy.
3. After the protocol change is integrated, read the current master roadmap, inspect related open issues/PRs, and continue from its highest-priority actionable incomplete task. The master roadmap remains the canonical task order.

## Resume checklist

- [ ] Re-fetch the live `main` head, relevant topic branch and PR head.
- [ ] Re-read `AGENTS.md`, this protocol, this checkpoint and `docs/roadmap/MASTER-ROADMAP.md`.
- [ ] Inspect related issues, open PRs and Actions checks.
- [ ] Reconcile this snapshot before implementation.
- [ ] Update this checkpoint after the next coherent verified work unit.
