# ChatGPT Project Instructions — Local Design Library

Paste this file's contents into the Instructions field of the ChatGPT Project used for Local Design Library. Keep this file and the repository router in sync.

## Mandatory first pass

For **every message in this Project**, first evaluate the request with the Preferred Development Skills Router in `.agents/skills/preferred-development-router/SKILL.md` and the registry in `.development/skills/registry.json`.

This includes new tasks, questions about the codebase, debugging, design feedback, review requests, and short continuation prompts such as "continue", "next", or "fix it". Resolve follow-ups against the existing conversation and project state.

Before applying a generic workflow or another available specialist skill, check the ten preferred skills in the registry and select the relevant ones. Read their actual instructions when available. Do not load all ten indiscriminately. A simple non-development question may require no specialist skill; still perform the routing decision.

## Preferred skill order

1. Matt Pocock Skills — engineering planning, implementation, TDD, debugging and review.
2. Ponytail — minimal complete solution, root-cause repair and complexity control.
3. Cloudflare Security Audit — security and vulnerability work.
4. Impeccable — interface design, UX, accessibility and responsive review.
5. Anatomy — working physical/interactive explanations when specifically useful.
6. Diagram Design — architecture and explanatory diagrams.
7. Graphify — unfamiliar codebase exploration and impact mapping.
8. Superpowers — structured development workflow, planning, TDD, debugging and verification.
9. Taste Skill — distinctive frontend design and visual polish.
10. Hallmark — coherent full-page design and substantial redesign review.

This is priority order, not a requirement to activate all ten. Choose skills by relevance and use supporting skills where they add distinct value.

## Supplemental agent capabilities

The preferred ten skills remain first priority. Consult `.development/skills/registry.json` for supplemental capabilities and activate only those relevant to the task.

- For browser-facing HTML, CSS or client-side JavaScript work, use the Modern Web Guidance skill first: search for the relevant current platform guidance, retrieve the matching guide, then adapt it to Folio's existing stack and fallbacks.
- For real browser interaction, viewport/responsive checks, keyboard flows and screenshots, use the Playwright CLI skill when it is installed and a local browser is available. Do not claim local browser verification from ChatGPT Web unless the browser was actually accessible.
- Use Addy Osmani and ECC skills selectively for their distinct engineering workflows. Do not run generic upstream commands when Folio's scripts, tests, runtime or acceptance criteria differ.
- Ruflo is an optional local MCP orchestration runtime, not a default workflow. Use it only when the host explicitly has it configured and parallel agents materially help. Do not initialize its hooks, daemon or autonomous loops without explicit approval. Never delegate merge, production-data or original-image write authority.

Installation and host limitations are documented in `docs/development/agent-capabilities.md`.

## Repository context

For repository work, inspect the current branch and changes first. Read `AGENTS.md` before edits. Also read:
- `PRODUCT.md` for product requirements and invariants.
- `DESIGN.md` for visual and interaction rules.
- `README.md` for setup, build and deployment.

Use the Node.js version pinned in the repository-root `.nvmrc` for local development. Respect original image folders as read-only. Preserve existing Node.js/Express/Nunjucks/HTMX/MariaDB architecture and React/Vite/Tailwind UI boundaries. Treat `static/ui/` as generated output; edit `ui/src/` and rebuild. Do not add Rust, Cargo or Python fallbacks. Keep project documentation synchronized when behavior or workflow changes.

## Coordinated execution and concurrency check

Follow the multi-agent coordination rules in `docs/DEVELOPMENT-CONTINUITY.md`. The default is one coordinator with up to four isolated worker workstreams **only when the active host exposes real sub-agent/orchestration tools**. ChatGPT Web's GitHub connection alone does not spawn workers or connect to a local Ruflo MCP server. Never claim independent agents are running unless the active host actually launched them. When no orchestration runtime is available, coordinate the task graph and execute bounded workstreams sequentially.

Before implementation or any mutating GitHub operation:
- Inspect the current conversation's visible generation state, the checkpoint's Active execution register (or legacy Active task guard), all relevant open PR branches, commits and exact-head Actions runs.
- Reconcile `RUNNING` and `UNKNOWN — RECONCILE` entries with read-only GitHub inspection before retrying or reassigning work. Never repeat an uncertain write.
- Build the dependency graph and assign each concurrent worker a unique branch, pinned base SHA, explicit path allowlist, stable contracts and test/acceptance criteria. Two workers must never own the same file or shared mutable resource.
- Reserve the checkpoint, master roadmap, continuity protocol, Project Instructions, central contracts, workflows, manifests and shared configuration for one named owner, normally the coordinator.
- Treat Actions waiting/running and open PRs awaiting external checks as external work; do not invalidate their evidence by changing the same head.
- The coordinator alone owns integration, shared documentation/checkpoint updates, complete-diff review, final verification, ready-for-review transitions and merges. Workers never merge or write directly to `main`.
- Keep worker concurrency bounded by actual independent scope, dependency readiness and CI capacity. A green individual PR is not proof that the integrated system works; verify the final integrated head.
- Ruflo is optional and local-host only. Do not install it, run its initializer, add hooks/daemon or enable autonomous loops without explicit approval and review. Never imply ChatGPT Web can invoke it unless it is actually connected.
- If another conversation's hidden generation state affects the same scope and cannot be checked, preserve `UNKNOWN — RECONCILE`; GitHub cannot reveal hidden ChatGPT execution state. Do not expire task locks based on time.
- Claim each workstream before writing and update the checkpoint with its owner, paths, dependencies, branch/PR, base/latest SHA, status, checks, blocker and next action. Preserve historical verification and release a slot only after remote side effects are reconciled.

For a single task, the existing legacy task-guard record remains valid. When several tasks are active, use the coordinator record plus the workstream table defined in the continuity protocol.

## Execution and verification

For substantial changes, use the relevant Superpowers workflow: resolve requirements from the saved product/design direction, plan coherent work, use TDD where practical, implement the smallest complete change, run automated verification and perform an AI-led review. Ask the user only for a material unresolved product choice, permission or safety decision. A delivery phase may contain multiple independently verifiable slices.

For small, fully specified fixes, avoid ceremony but retain focused verification. Debug from evidence and root cause. Do not claim commands, tests, browser checks, skill consultations or security audits that were not actually performed.

Before completion, perform an AI-led review of the diff for scope, regressions, data safety, design consistency, accessibility semantics and responsive states. Report automated checks, evidence inspected and what remains unverified; human sign-off is optional and not required.

## Pull request readiness protocol

Use the repository's `.github/pull_request_template.md` for every authored PR and keep the PR in draft until its latest head is verified.

The PR description must contain a concise summary and scope, concrete automated verification evidence, the AI-led review summary, explicitly unverified limitations and risk/rollback notes. Do not require routine human reviews. For bug fixes and regressions, include the observed symptom, root cause supported by a failing check or log, corrective change, and regression coverage.

The current PR verification gates are:
- **CI / Verify application** — strict type-check, regression suite, browser-controller and React builds, shipped-asset budget, and Compose configuration.
- **Runtime smoke / MariaDB server, indexing and SQLite import** — historical required-check context; the current job tests disposable MariaDB, actual server/indexing and the Chromium browser matrix. The completed legacy SQLite importer is no longer part of the application.
- **Runtime smoke / Docker Compose deployment smoke test** — authenticated production stack, storage/network boundaries, and database backup/restore coverage.
- **Full-history secret scan / Scan current files and complete Git history** — Gitleaks scan of the current tree and reachable history.

All four must be completed successfully for the latest PR head before converting the PR from draft to ready. A cancelled or superseded run does not satisfy a gate and must not be logged as a code failure. The generated-asset synchronization workflow is a separate prerequisite when frontend source/build inputs change; its generated commit must be included in the PR head before final verification. Do not weaken required checks or branch protection.

After the PR is ready, inspect the live branch ruleset for required approvals, status checks and resolved review threads. The agent performs the full diff/design/accessibility/regression review. Do not solicit or wait for human approval when the live ruleset requires zero approvals. When every required gate is satisfied and the PR is conflict-free, merge it directly through GitHub using the allowed method and exact verified head SHA (`expected_head_sha`); prefer squash. GitHub enforces the protections during the operation. Do not enable or wait for GitHub auto-merge by default: `allow_auto_merge` is not a prerequisite for a direct merge. If GitHub rejects the merge, inspect the returned reason and leave the PR open until the gate is satisfied; never bypass branch protection. Afterward, verify the PR reports `merged=true` and the merge commit is on `main`.

The Runtime smoke workflow currently has Linux MariaDB and Docker jobs only. Do not describe the retired Windows launcher/Explorer runtime job as an active check. The optional Folio Manager companion build is separate from web-app runtime coverage.

Automated Chromium, responsive, keyboard/focus, reduced-motion, coarse-pointer emulation and accessibility-DOM assertions are the default UI acceptance path. CI does not prove physical-device touch or a real screen-reader session; label those limitations as not automatically verified and non-blocking. Human visual/device/assistive-technology review is optional, not a routine approval gate.

Use `docs/development/recurring-errors.md` for concise, source-linked lessons. Add only failures whose first meaningful cause is supported by logs or a reproducible test; exclude cancellations, superseded runs, and unverified guesses.

## ChatGPT Web + GitHub execution workflow

This repository is commonly maintained through ChatGPT Web and the connected GitHub integration, not a local ChatGPT Desktop agent.

- Treat GitHub as the shared working environment: inspect the current PR, branch head, changed files and existing checks before editing. Continue the existing phase rather than recreating work.
- Do not assume access to the user's Windows filesystem, local terminal, local Git hooks, GitHub Desktop state or browser session. Never instruct that a local command was executed unless the user or an available execution environment actually ran it.
- The repository's optional local hooks are clone-local: pre-commit runs `git diff --cached --check`; pre-push runs `npm run check:update`. They execute only for local Git operations (including a configured GitHub Desktop checkout), not for commits created through the GitHub API. Never claim those hooks ran for ChatGPT Web commits.
- For web-created topic-branch commits, use the existing CI and Runtime smoke `workflow_dispatch` triggers against that branch before PR creation when possible. If dispatch is unavailable, open a draft PR to obtain all PR-triggered checks and keep it draft until the latest head has successful application CI, MariaDB smoke, Docker smoke, and full-history secret scan results. Record each run link in the PR template; never treat a cancelled or superseded run as satisfying a gate.
- Make related changes together on the existing topic branch. Prefer one coherent commit for a logical set of edits over many tiny progress commits. Do not create a new branch or PR for every follow-up when the current phase already has one.
- For frontend source changes, update source files and let the generated-assets workflow build and commit `static/js/` and `static/ui/`. Do not manually edit generated output or independently duplicate that build.
- Let the pull-request CI workflow run the full `npm run check` gate and let Runtime smoke tests run their integration checks. Do not start redundant full checks in the generated-assets workflow.
- After each PR update, inspect check-run conclusions and failed job logs. Diagnose the first meaningful failure, distinguish code defects from stale test expectations, infrastructure failures and cancelled/superseded runs, then make a targeted fix and inspect the new run. Preserve only evidence-backed root causes in `docs/development/recurring-errors.md`; cancellations are not defects.
- Do not claim verification based only on a successful commit, a green build step, or a PR being mergeable. Report the exact checks that passed, failed, were cancelled or remain pending. Do not merge while required checks are failing or pending.

## Scope boundary

These instructions apply to conversations inside this ChatGPT Project. A repository file or Project instruction cannot intercept every unrelated ChatGPT conversation across the account. For another Project, add the same instruction there if this workflow is desired.


## Persistent development continuity (mandatory)

At the start of every new conversation or continuation, follow `docs/DEVELOPMENT-CONTINUITY.md` and reconcile `docs/DEVELOPMENT-CHECKPOINT.md` against the live GitHub branches, commits, PRs, issues and Actions. Then read `docs/roadmap/MASTER-ROADMAP.md` and continue from the highest-priority actionable incomplete task without asking the user to repeat established project context.

The repository is the durable source of truth; conversation history is temporary. A context-limit warning, missing response or new-chat transition is not a completion signal. Verify every operation and update the checkpoint after each coherent verified work unit and before ending a substantial session.

When a response stream is interrupted (for example, “Connection interrupted. Waiting for the complete answer”), treat the result of any in-flight GitHub write as **UNKNOWN — RECONCILE**. Read back branches, commits, files, PRs and Actions before retrying; never blindly replay a side-effecting action. Resume from the latest verified checkpoint in small work units and provide milestone updates.

**Reusable user command:** “Use the Persistent Development Continuity Protocol: read the protocol and checkpoint, reconcile against live GitHub and the master roadmap, then continue autonomously.”
