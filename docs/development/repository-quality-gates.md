# Repository error prevention and GitHub Actions reliability

**Status (reconciled 2026-12-02):** Phases 1 and 2 are implemented on `main`; Phase 4 (ChatGPT development protocol) is implemented. Phase 3 (testing quality) remains an incremental workstream: the Chromium browser matrix and interaction coverage were substantially extended through PRs #158 and #160–#171, while source-test cleanup continues only where meaningful executable seams exist. The native Windows Folio Manager build/runtime workflow was retired in PR #177 with the Windows manager and host runtime. GitHub Actions is authoritative for shared CI and runtime verification; local hooks remain clone-local contributor checks. See the [master roadmap](../roadmap/MASTER-ROADMAP.md).
**Scope:** Improve the engineering workflow without changing Folio product behavior, weakening TypeScript, deleting useful tests, or relaxing required PR checks.

## Goals

1. Catch deterministic mistakes before a local commit or push.
2. Make local failures explain what failed and how to recover.
3. Keep editor formatting and Git line endings consistent.
4. Keep GitHub Actions focused on distinct responsibilities.
5. Preserve independent PR verification and platform-specific coverage.
6. Measure the next two development PRs against a clearly described historical sample rather than claiming the entire Actions history has been classified.

## Phase 1 — Error prevention

### Local hooks

Install hooks for a local clone from PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1
```

The installer writes only the clone-local Git setting `core.hooksPath=.githooks`. It refuses to overwrite a different existing hooks path. GitHub Desktop runs configured Git hooks; on Windows, use version 3.6.5 or newer because that release fixed a pre-push stdin issue.

| Hook | Gate | Why it runs here |
|---|---|---|
| `pre-commit` | `git diff --cached --check` | Fast staged whitespace check; no dependency install or full test run on every commit |
| `pre-push` | Exact Node.js version in root `.nvmrc` (26.14.0), installed dependencies, then `npm run check:fast` | Strict type checking and the full Node regression suite before a local push |

The hook runner is implemented in TypeScript and emits explicit failure context. `npm run check:fast` is the strict-typecheck plus full Node-test path used by pre-push; `npm run check:full` adds browser-client and React/Vite builds and is used by PR CI. The legacy names `check:update` and `check` remain aliases. The pre-push hook does not build generated frontend output; the generated-assets workflow owns that task, while PR CI remains responsible for production builds and the performance budget.

To remove the hooks from a clone, run `git config --local --unset core.hooksPath` only if its current value is `.githooks`.

### Important execution boundary

Git hooks are local to a clone. They can run for local Git operations, including GitHub Desktop operations against that clone, once installed. They do **not** run for commits created through GitHub's web UI, the GitHub API, or ChatGPT's GitHub integration.

For ChatGPT Web-created branch commits, use the existing CI and Runtime smoke `workflow_dispatch` triggers on the topic branch before opening a PR when practical. If the available integration cannot dispatch a workflow, use a draft PR as the verification surface and keep it draft until required checks pass. Never report local hooks as executed for web-created commits.

### Formatting and line endings

- `.editorconfig` establishes UTF-8, final newlines, trailing-whitespace trimming, two-space defaults, and language-specific indentation.
- `.gitattributes` already normalizes repository text to LF and keeps `.bat`/`.cmd` files at CRLF.
- Local pre-commit and PR CI both run Git's whitespace check.
- **Biome pilot:** the repository has a pinned Biome 2.6.10 CLI pilot for first-party TypeScript files selected in `biome.json`. The initial pilot enables lint rules but disables formatting and code assists; it does not rewrite the codebase. Nunjucks templates (`views/**/*.html`), CSS, generated `static/**`, dependencies and build output are excluded. The advisory workflow is path-filtered/manual and is not a required PR check. TypeScript's existing strict projects remain the authoritative type gate. No Prettier/ESLint or repo-wide formatting migration is introduced.

## Phase 2 — GitHub Actions audit

The current workflow responsibilities are intentionally separate:

| Workflow | Trigger | Responsibility | Decision |
|---|---|---|---|
| `CI` | PRs to `main`; manual dispatch | Full `npm run check` plus shipped-asset performance comparison on Ubuntu | Preserve as the primary PR verification gate |
| `Runtime smoke tests` | PRs to `main`; manual dispatch | Linux MariaDB-backed server/indexing and Chromium browser smoke, plus a separate Linux Docker Compose deployment smoke | Preserve both isolated runtime surfaces; no Windows launcher/Explorer runtime job is configured |
| `Build and sync generated frontend assets` | Branch pushes matching frontend source/build inputs; manual dispatch | `npm ci`, build browser and React assets, whitespace-check and commit only `static/js/` and `static/ui/` | Keep frontend-only scope and branch concurrency cancellation from PR #114 |
| `Full-history secret scan` | PRs to `main`; workflow-file changes pushed to `main`; weekly schedule; manual dispatch | Pinned Gitleaks scans current files and complete Git history with findings redacted | Preserve as a dedicated security gate |
| `CodeQL` | PRs to `main`; pushes to `main`; weekly schedule; manual dispatch | Static security analysis for first-party JavaScript/TypeScript; generated frontend bundles are excluded and findings are uploaded to GitHub code scanning | Add as a distinct code-analysis gate; do not replace Gitleaks or Dependabot |

### Trigger and duplication findings

- CI and Runtime smoke tests are independent PR gates. Their different responsibilities justify separate workflows.
- The Full-history secret scan is a separate security gate: it scans the current tree and every commit reachable from repository refs on pull requests, with a weekly scheduled scan even when no code changes.
- CodeQL performs static security analysis of the first-party JavaScript/TypeScript sources using the interpreted-language build mode; generated `static/js/` and `static/ui/` bundles are excluded to avoid analyzing duplicate build output. It uploads code-scanning findings with job-scoped `security-events: write` permission. It is separate from Gitleaks secret scanning and Dependabot dependency-update PRs.
- Runtime smoke currently has two Linux jobs: MariaDB-backed application/index/import/Chromium coverage and Docker Compose deployment coverage. The former Windows launcher/Explorer job was removed in PR #150; the native Folio Manager build/runtime workflow and its Windows-specific application surface were retired in PR #177. The SQLite catalog importer and Windows export/path-remap utilities were retired after the owner-confirmed migration in this cleanup.
- The generated-assets workflow is not a second full CI suite: it builds generated outputs only. The full type/test/build gate remains in PR CI.
- The generated-assets workflow uses the default checkout token and pushes only generated asset paths. GitHub documents that events created with `GITHUB_TOKEN` do not start additional workflow runs for ordinary push events; additionally, `static/js/` and `static/ui/` are not in that workflow's source path filter. No speculative actor filter or PAT/App token is needed.
- PR #177 removed the native Folio Manager workflow, its source tree and its private manager-control routes; there is no separate Windows companion build in the active workflow matrix.
- Existing active workflow permissions remain least-privilege in practice: read-only for CI, runtime smoke and secret scanning; write access only for generated-asset synchronization.
- Existing concurrency groups cancel superseded CI/runtime and generated-asset runs. Cancellations are not product defects and should not be counted as failed test runs.

No workflow trigger, required-check, or branch-protection settings are weakened in this maintenance phase. The Biome pilot is additive and advisory; it does not replace or gate the existing required workflows.

### Named fast/full contributor commands

- `npm run check:fast`: strict TypeScript projects plus the full Node regression suite. This is the local pre-push path.
- `npm run check:full`: strict type checking, generated browser-client compilation, Node regression suite and React/Vite UI build. This is the full pull-request CI path.
- `npm run check:update` remains an alias of `check:fast`; `npm run check` remains an alias of `check:full` for existing contributors and automation.
- `npm run lint:pilot`: exact Biome 2.6.10 CLI, TypeScript-only allowlist, lint only. This pilot is advisory until its diagnostics and scope have been reviewed over more than one PR.

The Compose development-overlay design is recorded in [compose-development-overlay-design.md](./compose-development-overlay-design.md). No overlay file is present or enabled; production `compose.yaml` remains the only default stack.

## Historical measurement caveat

The preceding error audit inspected the latest 100 of 1,062 Actions runs and representative failure logs. It identified recurring categories, but it did not classify every historical failure. Do not present the sample as a complete root-cause breakdown.

The first two post-audit development PRs in the observed sample were #157 and #158 (1 December 2026). Counts below are workflow runs per topic branch, with distinct commit heads shown separately. Elapsed time is measured from Actions `created_at` to `updated_at`; it includes queue time and is descriptive, not a pure execution benchmark.

| PR | Distinct heads | CI | Runtime smoke | Full-history secret scan | Median elapsed (CI / runtime / scan) |
|---|---:|---:|---:|---:|---:|
| [#157](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/157) | 4 | 2 success / 2 failure | 4 success | 4 success | 25s / 55s / 47s |
| [#158](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/158) | 29 | 16 success / 8 failure / 5 cancelled | 1 success / 16 failure / 12 cancelled | 21 success / 8 cancelled | 21s / 67s / 44s |

This is a bounded sample, not an exhaustive audit of every failed attempt. The source-linked failures reviewed and their prevention actions are recorded in [recurring-errors.md](./recurring-errors.md). The unclassified failure attempts in PR #158 remain an explicit limitation; do not infer one common cause from the aggregate counts. Cancelled/superseded attempts are not failures and do not satisfy a required check. Compare rates per PR and per distinct head, not just raw totals.

## Phase 3 — Testing quality (in progress)

The first behavior-oriented slice is implemented in PR #116: gallery filter-state handling now has a small pure module and tests for repeated form values, category-navigation context, canonical URL cleanup, and absent form state. Browser coverage has since expanded through PR #158 and PRs #160–#171 (responsive matrix, inspector recovery/picker, scan/notification lifecycle, sidebar/search/toolbar interactions, filter focus restoration and density persistence). The test-quality inventory and remaining incremental work are recorded in [test-quality-audit.md](./test-quality-audit.md).

- Keep pure behavior tests as the preferred seam for deterministic domain and state logic.
- Retain source/template contract tests only where they protect a real cross-file invariant that cannot yet be observed through an executable interface.
- Do not add a browser automation dependency solely to replace source assertions; evaluate the cost and value of a browser harness as a separate decision.
- Preserve Linux/MariaDB and Docker Compose runtime coverage. Windows launcher/Explorer and native Folio Manager build/runtime workflows are retired.
- Do not remove tests or claim flakiness without run-history evidence.

## Phase 4 — ChatGPT development protocol (implemented)

### Shared instructions and PR structure

- `AGENTS.md`, this document, `.development/chatgpt/PROJECT-INSTRUCTIONS.md`, and the README describe the same GitHub-based delivery boundary and current CI/runtime matrix.
- `.github/pull_request_template.md` is the default structure for authored PRs. It requests a scope summary, root cause and regression evidence for fixes, exact automated check links, manual-check status, risk/rollback notes, and a merge-readiness checklist.
- For ChatGPT Web changes, use a draft PR as the verification surface when workflow dispatch is unavailable. Keep it draft until the latest PR head has successful application CI, MariaDB smoke, Docker Compose smoke, and full-history secret scan results.
- Frontend source changes also require the generated-assets workflow to finish and its generated commit to be present in the PR head before final verification.

### Verification and merge readiness

- Verify the exact latest PR head. A green result from an older commit does not verify a newer head.
- The four PR gates are `Verify application`, `MariaDB server and indexing (legacy required-check context)`, `Docker Compose deployment smoke test`, and `Scan current files and complete Git history`.
- A gate is satisfied only by a completed successful run for that head. Pending, skipped, or cancelled results do not count as success. Cancellations and concurrency supersessions are not code failures.
- Record manual visual, physical touch-device, screen-reader, and local Docker acceptance as `Run`, `Not run`, or `Not applicable`. CI does not perform those human-only checks.
- Preserve branch protection, required checks, least-privilege workflow permissions, and the separation between CI, runtime smoke, generated assets and secret scanning. This phase changes contributor protocol and documentation; it does not weaken or reconfigure repository protections.

### Root-cause and recurring-error record

- Bug-fix/regression PRs state the observed symptom, the primary-source evidence, the root cause, the fix, and the regression test.
- [recurring-errors.md](./recurring-errors.md) contains a small evidence-linked sample from PRs #157 and #158. It distinguishes formatting/test failures from cancellation and records preventive actions.
- The sample is intentionally not presented as a complete classification of all failed Actions attempts. Add entries only when logs or a reproducible test establish the first meaningful cause; do not record guesses or cancelled/superseded runs.

## Phase 1–4 status and acceptance

- Phases 1 and 2 remain implemented; the repository's workflows and local hooks retain their separate responsibilities.
- Phase 3 remains an ongoing quality backlog, not a missing product milestone. Real-browser coverage now covers the responsive matrix and the listed interactions; continue targeted source-test replacement and update the audit when a specific gap remains.
- Phase 4 is implemented by this protocol, template, test coverage, and evidence-linked error ledger.
- No required PR check or branch-protection rule has been removed or weakened.
- ChatGPT Web-created commits do not execute clone-local Git hooks. Local hook installation/execution and any human-only acceptance review remain user-side checks and must be reported separately.
