# Repository error prevention and GitHub Actions reliability

**Status:** Phases 1 and 2 are implemented on `main`. GitHub Actions runs the repository's CI and runtime gates on pull requests; local hook installation and execution remain clone-local contributor checks. Phase 3 (testing quality) is in progress; Phase 4 (ChatGPT development protocol) is planned.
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
| `pre-push` | Node.js 24.15+, installed dependencies, then `npm run check:update` | Strict type checking and the full Node regression suite before a local push |

The hook runner is implemented in TypeScript and emits explicit failure context. The pre-push hook does not build generated frontend output; the generated-assets workflow owns that task, while PR CI remains responsible for production builds and the performance budget.

To remove the hooks from a clone, run `git config --local --unset core.hooksPath` only if its current value is `.githooks`.

### Important execution boundary

Git hooks are local to a clone. They can run for local Git operations, including GitHub Desktop operations against that clone, once installed. They do **not** run for commits created through GitHub's web UI, the GitHub API, or ChatGPT's GitHub integration.

For ChatGPT Web-created branch commits, use the existing CI and Runtime smoke `workflow_dispatch` triggers on the topic branch before opening a PR when practical. If the available integration cannot dispatch a workflow, use a draft PR as the verification surface and keep it draft until required checks pass. Never report local hooks as executed for web-created commits.

### Formatting and line endings

- `.editorconfig` establishes UTF-8, final newlines, trailing-whitespace trimming, two-space defaults, and language-specific indentation.
- `.gitattributes` already normalizes repository text to LF and keeps `.bat`/`.cmd` files at CRLF.
- Local pre-commit and PR CI both run Git's whitespace check.
- No formatter dependency is introduced in this phase. The repository does not currently define a single formatter or formatting command; adding one would require a separate scope decision and a controlled baseline cleanup.

## Phase 2 — GitHub Actions audit

The current workflow responsibilities are intentionally separate:

| Workflow | Trigger | Responsibility | Decision |
|---|---|---|---|
| `CI` | PRs to `main`; manual dispatch | Full `npm run check` plus shipped-asset performance comparison on Ubuntu | Preserve as the primary PR verification gate |
| `Runtime smoke tests` | PRs to `main`; manual dispatch | MariaDB-backed runtime/index/import smoke tests on Ubuntu and Windows launcher/Explorer validation | Preserve both platforms; defer any reduction of Windows test overlap to Phase 3 |
| `Build and sync generated frontend assets` | Branch pushes matching frontend source/build inputs; manual dispatch | `npm ci`, build browser and React assets, whitespace-check and commit only `static/js/` and `static/ui/` | Keep frontend-only scope and branch concurrency cancellation from PR #114 |
| `Folio Manager Build` | PRs and pushes to `main` changing `tools/FolioManager/**`, `Start.bat`, `Start-MariaDB.ps1`, `server.ts`, or the workflow; manual dispatch | Compile and publish the native Windows tray-manager artifact | PR build validates changes; main-branch build publishes the post-merge artifact |
| `Full-history secret scan` | PRs to `main`; workflow-file changes pushed to `main`; weekly schedule; manual dispatch | Pinned Gitleaks scans current files and complete Git history with findings redacted | Preserve as a dedicated security gate |

### Trigger and duplication findings

- CI and Runtime smoke tests are independent PR gates. Their different responsibilities justify separate workflows.
- The Full-history secret scan is a separate security gate: it scans the current tree and every commit reachable from repository refs on pull requests, with a weekly scheduled scan even when no code changes.
- The Windows runtime job repeats the broader `check:update` suite as well as Windows-specific tests. This is potential test overlap, but also verifies behavior on Windows. Do not remove it until Phase 3 identifies which tests are genuinely platform-neutral, portable, or redundant.
- The generated-assets workflow is not a second full CI suite: it builds generated outputs only. The full type/test/build gate remains in PR CI.
- The generated-assets workflow uses the default checkout token and pushes only generated asset paths. GitHub documents that events created with `GITHUB_TOKEN` do not start additional workflow runs for ordinary push events; additionally, `static/js/` and `static/ui/` are not in that workflow's source path filter. No speculative actor filter or PAT/App token is needed.
- The Folio Manager workflow runs for both PR validation and a relevant push to `main`; those runs serve different purposes (validate the proposed change, then publish the merged artifact).
- Its path filter includes `server.ts` because the tray manager depends on the private `/_folio-manager/status` and `/_folio-manager/stop` routes; the former `server.js` path no longer exists.
- Existing workflow permissions remain least-privilege in practice: read-only for CI, runtime smoke, secret scanning and Folio Manager build; write access only for generated-asset synchronization.
- Existing concurrency groups cancel superseded CI/runtime and generated-asset runs. Cancellations are not product defects and should not be counted as failed test runs.

No workflow trigger, required-check, or branch-protection settings are weakened in this maintenance phase. No additional workflow was added because the existing `workflow_dispatch` triggers already provide a pre-PR branch verification path.

## Historical measurement caveat

The preceding error audit inspected the latest 100 of 1,062 Actions runs and representative failure logs. It identified recurring categories, but it did not classify every historical failure. Do not present the sample as a complete root-cause breakdown.

Use the next two development PRs as a measurement period. For each PR, record:
- number of runs per workflow and distinct head commits;
- success, failure, cancelled, skipped and pending outcomes separately;
- failed job names and the first meaningful failure in each failed run;
- duration and whether a run was superseded by a newer head;
- whether the failure was a code defect, test expectation mismatch, formatting issue, environment/platform issue, or infrastructure failure.

Compare rates per PR and per distinct head commit, not just raw totals. Do not count cancellations or superseded attempts as test failures.

## Phase 3 — Testing quality (in progress)

The first behavior-oriented slice is implemented in PR #116: gallery filter-state handling now has a small pure module and tests for repeated form values, category-navigation context, canonical URL cleanup, and absent form state. The test-quality inventory and deferred browser-interaction coverage are recorded in [test-quality-audit.md](./test-quality-audit.md).

- Keep pure behavior tests as the preferred seam for deterministic domain and state logic.
- Retain source/template contract tests only where they protect a real cross-file invariant that cannot yet be observed through an executable interface.
- Do not add a browser automation dependency solely to replace source assertions; evaluate the cost and value of a browser harness as a separate decision.
- Preserve the Linux/MariaDB and Windows runtime checks while checking for genuine overlap and platform-specific value.
- Do not remove tests or claim flakiness without run-history evidence.

## Phase 4 — ChatGPT development protocol (planned)

- Standardize the repository and Project instructions around a single implementation protocol.
- Require a recorded verification path before a PR is marked ready.
- Standardize PR descriptions, root-cause summaries, test evidence, and unverified items.
- Add an explicit merge-readiness checklist while preserving repository branch protection and required checks.
- Maintain a small recurring-error ledger with evidence, root cause, and prevention action; do not turn transient cancellations into error records.

## Phase 1–2 exit criteria

- Local hooks are installable, clone-local, actionable, and covered by regression tests.
- Editor and Git line-ending defaults agree with repository attributes.
- The four existing workflows and their triggers have a documented responsibility and rationale.
- No required PR check or branch-protection rule has been removed or weakened.
- GitHub Actions on the maintenance PR pass; local Windows hook installation remains a user-side verification item because ChatGPT Web cannot execute commands in the user's checkout.
