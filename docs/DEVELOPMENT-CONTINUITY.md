# Persistent Development Continuity Protocol

**Status:** Mandatory repository workflow for autonomous and assisted development.
**Purpose:** Make project progress durable across long tasks, context limits, interrupted tool calls and new conversations.

## Invocation and one-line command

When a user says **“use the Persistent Development Continuity Protocol”**, **“continue with the saved continuity protocol”**, or an equivalent short instruction, follow this document without asking the user to repeat the rules.

Reusable command:

> Use the Persistent Development Continuity Protocol: read `docs/DEVELOPMENT-CONTINUITY.md` and `docs/DEVELOPMENT-CHECKPOINT.md`, reconcile them against the live GitHub state and the canonical roadmap, then continue autonomously from the highest-priority incomplete task.

## Core principle

**Conversation history is temporary; repository state is the durable source of truth.** A conversation ending, a context-limit notification, a missing assistant response or a new-chat transition is not evidence that a task completed, failed or was rolled back. Determine status from actual files, commits, branches, pull requests, issue state, workflow runs and verified test results.

## Remote-first execution and optional local synchronization

- When the user directs autonomous continuation, proceed with the highest-priority authorized roadmap task. Do not make routine user replies, local-machine actions or confirmation of local synchronization mandatory prerequisites.
- ChatGPT Web may implement through a fresh topic branch from the verified latest `main`, GitHub commits and pull requests, and GitHub Actions. It must leave the user's local checkout untouched and must never claim local commands or GitHub Desktop operations occurred.
- Synchronizing a local checkout after a merge is a convenience for the next local development session, not a gate for remote GitHub implementation. Remote work may continue from the current verified `main` without waiting for a local sync confirmation.
- Before a user resumes local work, recommend synchronizing their local checkout with the merged remote branch. If a later task specifically requires the local machine, treat that operation as unavailable until an appropriate local tool is connected; continue independent remote work where safe.
- Ask the user only for a genuinely material product decision, an unavailable permission/credential, or a safety-sensitive/irreversible action. Routine implementation choices already determined by the roadmap, approved plan, repository conventions and existing architecture are agent-owned.

## AI-led review and acceptance policy

The default mode is **AI-led implementation, review and automated verification**. Do not add routine owner reviews, manual QA sign-offs, screenshot approval requests or human acceptance gates to otherwise clear work.

- The agent owns the complete-diff review: requirements, design-system consistency, architecture, data safety, accessibility semantics, keyboard/focus states, responsive breakpoints, reduced motion, regression risks and rollback.
- Use automated tests as the acceptance mechanism: strict TypeScript, Node regression tests, Chromium interaction/layout tests, responsive and theme matrices, keyboard/focus and accessibility-DOM assertions, reduced-motion/coarse-pointer emulation, MariaDB/worker integration, Docker Compose smoke and secret scanning as applicable.
- Capture and inspect CI screenshots, traces and artifacts where the workflow produces them and connected tools can retrieve them. Do not claim an artifact was inspected when it was unavailable.
- Physical-device touch testing and a live assistive-technology session cannot be inferred from browser automation. Record these as **not automatically verified / optional owner observation**, never as passed. They do not block a PR, merge or phase transition.
- Ask the user only when a material product choice is genuinely ambiguous, a high-impact trade-off cannot be resolved from approved requirements, a permission/credential is unavailable, or a safety/irreversible action requires authorization. Do not ask for routine design or code review.
- The live GitHub ruleset remains authoritative. Do not bypass branch protection or weaken required checks. When its approval count is zero, do not introduce a human approval step; if a future ruleset explicitly requires approval, comply with that rule rather than bypassing it.
- AI review is not objective evidence: do not claim unrun tests, real-device behavior, screen-reader behavior, performance measurements or security assurance that the available checks do not establish.


## Sources of truth

1. **Repository instructions:** Root and nested `AGENTS.md` files, plus the project-specific constraints they reference.
2. **Current checkpoint:** `docs/DEVELOPMENT-CHECKPOINT.md`. This is the concise recovery pointer for the latest known state, not a replacement for the roadmap or Git history.
3. **Canonical roadmap:** The project-specific roadmap identified below. It owns priorities, phases, dependencies and planned work.
4. **GitHub evidence:** Live branch heads, commits, pull requests, reviews, issues and GitHub Actions runs. These establish what was actually persisted and verified.
5. **Conversation:** Useful context for intent and recent decisions, but never the only record of progress.

## Repository-specific sources of truth

- `AGENTS.md` and applicable nested `AGENTS.md` files define mandatory repository rules.
- `docs/roadmap/MASTER-ROADMAP.md` is the canonical phase register. Follow the detailed linked plan or issue for task acceptance criteria; do not invent a parallel phase/numbering system.
- `PRODUCT.md`, `DESIGN.md`, `README.md`, `docs/development/recurring-errors.md`, and the existing UI/design indexes remain authoritative for their respective concerns.
- For ChatGPT Projects, also follow `.development/chatgpt/PROJECT-INSTRUCTIONS.md`. The project instructions are a host-level convenience; this file and `AGENTS.md` remain in the repository.

Do not create a second roadmap or a parallel work log when existing commits, PRs, issue history and the checkpoint already provide the required evidence. Add concise lessons to the repository's existing recurring-errors or engineering-notes mechanism when one exists.

## Mandatory start / resume procedure

At the beginning of every new task, continuation prompt or new conversation:

1. Inspect the live repository, default branch, current branch/ref, latest commit(s), relevant changed files and any visible working-tree state. Never assume the working tree is clean when the environment cannot expose it.
2. Read this protocol, the latest checkpoint, root and applicable nested `AGENTS.md` files, and the canonical roadmap. Read the relevant ADRs, product/design docs, skills and test instructions before touching their areas.
3. Query live GitHub state for related open PRs, branches, issues and latest-head checks. Compare PR head SHAs with current branches; do not duplicate work already underway.
4. Reconcile documentation with GitHub. A stale checkpoint is a lead to investigate, not proof. Correct it using evidence before proceeding.
5. Identify the highest-priority actionable incomplete task that is already authorized by the roadmap and user direction. Preserve dependencies and existing user decisions. Do not ask routine questions already answered by repository documentation.
6. Select the relevant project skills/toolkit guidance and use only the specialist skills that materially help. Do not load or execute an entire skill library indiscriminately.

## Execution procedure

- Plan work as small, independently reviewable and verifiable units with explicit acceptance criteria.
- Follow the repository's branch, pull-request, AI-review, direct-merge and branch-protection rules. Routine human review is not required; never bypass a check or approval that the live ruleset actually requires.

## Coordinated multi-agent execution and task guard

The purpose of this guard is to prevent duplicate or overlapping repository work while allowing genuinely independent workstreams to proceed concurrently. It coordinates agents and sessions that follow this repository protocol; it is not a server-enforced mutex and cannot inspect hidden ChatGPT execution state in another conversation.

### Capability-aware orchestration

- Use a coordinating agent (the **coordinator**) plus isolated worker agents only when the active host exposes a real sub-agent or orchestration capability.
- Default to at most **four concurrent worker workstreams plus one coordinator**. Use fewer when dependencies, review load, CI capacity or the amount of independent work warrants it. More workers are not automatically faster.
- ChatGPT Web's connected GitHub tools can inspect and change repository state, but they do not by themselves spawn independent agents or invoke a local Ruflo MCP server. Never describe role-based planning, sequential work, or multiple branches as a running agent swarm.
- Ruflo is an optional local MCP runtime. Use it only when the user's local agent host has explicitly configured it and the active environment exposes it. Do not install it, run its project initializer, add hooks/daemon, enable autonomous loops, or broaden permissions without explicit user approval and review. Follow `docs/development/agent-capabilities.md`.
- When no real orchestration runtime is available, the coordinator may still divide the roadmap into bounded work packets and maintain the workstream register, but must execute them sequentially and report that no independent workers were spawned. Do not block useful work merely because orchestration is unavailable.

### When parallel work is allowed

Parallelize only work that is independently reviewable and has:
1. a distinct deliverable and acceptance criteria;
2. disjoint owned paths (or a pre-agreed interface that avoids concurrent edits);
3. satisfied prerequisites and a stable contract for every dependency;
4. a separate topic branch and pull request; and
5. tests that can be run without changing another worker's branch or shared state.

A task must not start in parallel merely because it appears in a different checklist row. Map the dependency graph first. Keep dependent work queued until its upstream contract or implementation is merged or otherwise pinned to an exact commit. A design/prototype-only slice may proceed early only when it cannot expose or imply unsupported runtime behavior.

### Coordinator responsibilities and authority

The coordinator is the sole integration owner and remains accountable for the complete result. It:
- reads and reconciles the checkpoint, roadmap, open PRs, branches and exact-head workflows before assigning work;
- defines bounded task packets, dependency edges, contracts and path ownership;
- reserves shared files (including the checkpoint, master roadmap, continuity protocol, project instructions, shared contracts, central workflow configuration and repository-wide manifests) for one named owner, normally the coordinator;
- assigns unique worker branches from a verified base and records the base SHA;
- reviews every worker's diff, test evidence, security/data boundaries and unresolved issues;
- integrates changes in dependency order, resolves cross-branch conflicts and performs final system-level verification;
- alone updates the canonical checkpoint/roadmap workstream register, marks PRs ready, merges them and releases workstream slots.

Workers must not write directly to `main`, merge PRs, rewrite another worker's branch, change reserved shared files, claim unrun tests, or access production data, credentials, original image folders or live host volumes unless an explicitly approved task requires a narrowly scoped safe operation. A worker may update its own PR description and task-specific files.

### Mandatory preflight before any mutating task

Before starting a new implementation or repository write:

1. Inspect the current conversation's visible generation state. Do not duplicate an active task in the same scope. A disconnected stream alone does not prove execution stopped.
2. Read the **Active execution register** in `docs/DEVELOPMENT-CHECKPOINT.md`. Also inspect all relevant open PRs, branch heads, recent commits, issues, and exact-head Actions runs. A worker PR may contain newer status than the default-branch checkpoint.
3. Reconcile every workstream marked `RUNNING` or `UNKNOWN — RECONCILE` using read-only GitHub evidence before retrying or reassigning it. Never repeat a write whose outcome is unknown.
4. Treat a queued/running GitHub Actions job, an open PR awaiting checks, or a PR awaiting a merge-queue dependency as external work, not as proof that an agent is still implementing. Do not mutate a branch whose checks are being used as evidence.
5. Check path ownership and dependency edges. Two workers must never own the same file concurrently. When a genuine shared-file change is unavoidable, serialize that change under the coordinator and rebase dependent workers afterward.
6. Confirm that the assigned scope is not already being handled in another visible conversation or active worker. GitHub cannot reveal hidden generation state; if that status materially affects the same scope and cannot be checked, keep it `UNKNOWN — RECONCILE` rather than guessing.

### Branch, contract and integration rules

- Give every worker one task packet containing: task ID, goal, required outcomes, dependencies and pinned commits, explicit allowed/forbidden paths, API/data contracts, test commands or CI gates, branch name, and reporting format.
- Give each worker a separate topic branch. Start from verified `main` unless the task intentionally depends on another unmerged PR; in that case, document the exact base branch/SHA and the integration order. Do not silently stack unrelated features.
- Define shared interfaces before parallel implementation. Prefer a small stable contract and adapters over multiple workers editing the same central module.
- Keep migrations, shared schemas, package manifests, global CSS/tokens, Compose files, workflows, lockfiles and shared docs single-owner unless a deliberate ordered handoff is recorded.
- Limit active PRs to the concurrency budget. Avoid wasting CI capacity on redundant full-suite runs; use focused checks during development and the repository's complete exact-head gates for merge.
- Integrate and merge in dependency order. After each merge, re-read `main`, rebase or recreate dependent work from the verified new head, and rerun required checks on the final PR head. Never treat individual green PRs as proof that the combined system works.
- A worker's report is evidence to review, not authority to merge. The coordinator performs a complete integrated diff review and final verification before any phase or checklist item is declared complete.

### Active execution register and task states

The checkpoint must contain one **coordinator record** and a **workstream table** whenever multiple workstreams are active. Each row records the task ID, owner/agent, goal, path allowlist, dependencies, branch, PR, base SHA, latest verified SHA, status, last confirmed activity, in-flight operation, latest checks, blocker and next action.

For compatibility, a single active task may continue to use the legacy `Active task guard` heading and its existing record shape. When concurrency is introduced, migrate that record into the coordinator/workstream format in the same checkpoint update; do not erase historical evidence.

Use these states consistently:
- **QUEUED** — assigned but prerequisites or a worker slot are not yet available.
- **RUNNING** — a worker/coordinator is actively implementing or performing a mutating operation in the recorded scope.
- **WAITING — EXTERNAL** — implementation is finished; the workstream awaits GitHub Actions, a required ruleset approval, merge-queue dependency or another external gate.
- **BLOCKED — DEPENDENCY** — an identified upstream task or contract is incomplete.
- **UNKNOWN — RECONCILE** — a response/tool result was lost or a side effect may still be in flight. Do not repeat writes until read-only reconciliation resolves it.
- **COMPLETED** — the task's acceptance criteria are satisfied and its PR/merge/evidence state is recorded.
- **STOPPED** — execution was explicitly stopped and every potentially in-flight side effect was reconciled.

A coordinator may run several disjoint workstreams at once, but never more than one worker may own a given path or shared mutable resource. A worker slot is released only when its state and remote side effects are reconciled. Do not expire a `RUNNING` or `UNKNOWN` state based on elapsed time.

### Claim, update and release

- Claim the coordinator/workstream record in the checkpoint before implementation writes. Record assignments and exact path ownership before starting workers.
- Update the register after coherent milestones and whenever branch, PR, commit, dependency, in-flight operation, verification or blocker changes.
- Mark a workstream `WAITING — EXTERNAL` when no agent implementation/write is still running but external gates remain; mark it `COMPLETED` or `STOPPED` only with evidence.
- If GitHub rejects a checkpoint update because another session changed it, re-read and reconcile the competing register. Never overwrite another coordinator or worker's active record blindly.
- Do not wait for optional human feedback when the live ruleset requires zero approvals. Do not merge with pending or failed required checks.

### Limits of visibility

GitHub can establish whether commits, files, branches, PRs and Actions jobs exist and what state they are in. It cannot prove that ChatGPT is no longer generating in a different browser tab or conversation. Never claim to have checked another conversation's hidden runtime state. When that distinction matters, use the original tab's visible generation/Stop state together with GitHub read-back. If unavailable, preserve an `UNKNOWN — RECONCILE` status for the affected scope.

### Direct merge is the default

- Keep every PR in draft until all required checks have completed successfully for its exact latest head, the complete diff has received AI-led review, any approvals explicitly required by the live repository ruleset are present, all required review threads are resolved, generated assets are synchronized when applicable, and the PR is conflict-free.
- Before merging, inspect the live PR, exact head SHA, check runs, reviews, unresolved review threads, active branch rulesets, allowed merge methods and current default-branch head. Do not assume approval counts or required checks from an earlier PR.
- Once eligible, mark the PR ready and use GitHub's **direct merge operation**. Supply the exact verified PR head SHA as the expected head so GitHub rejects the merge if the branch moved after verification.
- Use a merge method allowed by the repository and its active ruleset. Prefer **squash** for Folio topic branches, consistent with repository convention.
- Direct merging is subject to GitHub's required checks, approvals, review-thread resolution and branch protection. It is not an administrator bypass and does not weaken protections. Do not merge while any required check is failing, pending, cancelled or attached to a different head.
- Prefer GitHub auto-merge only when the repository has `allow_auto_merge=true`, the PR is ready, the merge method is allowed, and permissions permit it. Auto-merge is not required; use the documented direct merge operation once all exact-head gates pass.
- If GitHub rejects the direct merge, inspect the returned reason and live ruleset/check state. Leave the PR open, fix the unmet gate or report the permission blocker; never bypass branch protection or use an administrator merge.
- After a successful merge response, re-read the PR and default branch. Verify `merged=true`, capture the merge commit SHA, confirm that commit is on the default branch, and update the checkpoint with exact-head evidence.
- Continue an existing issue/PR/branch when it is the correct home for the task. Use a new branch/PR only for a genuinely separate unit.
- Test the narrowest relevant behavior first, then required broader checks. Inspect actual CI logs and fix root causes. A successful build alone is not proof of runtime, accessibility or visual acceptance.
- For every command or remote operation, distinguish requested, started, completed, failed and unknown. A timeout or missing response is **unknown**, not success.
- Never claim local commands, browser sessions, local Git hooks, tests or artifact inspection ran unless the environment actually executed them. Record physical-device and live screen-reader limitations as not automatically verified; these are optional observations, not acceptance gates.
- Protect user data, credentials, production systems, original files and irreversible operations according to repository policy. Pause for material destructive/data-loss risks, missing permissions or a genuine product decision; do not pause for routine implementation choices already covered by the plan.

## Checkpoint requirements

Update `docs/DEVELOPMENT-CHECKPOINT.md`:

- after every coherent implementation or verification unit;
- whenever the active task, branch, PR, commit, blocker or test status materially changes;
- immediately after resolving a failure or deciding that work is blocked;
- before ending a substantial work session or when a context-limit warning appears likely.

A checkpoint must state facts, not optimism. Include:

- snapshot date/time and repository/default branch;
- active task and exact status;
- branch name and latest relevant commit SHA;
- PR/issue links and their live status, when applicable;
- files or modules changed in the current unit;
- tests/checks actually run, with pass/fail/pending and links to CI runs where available;
- AI-led diff/design/accessibility review completed;
- automated exact-head CI, Chromium/runtime and security evidence recorded;
- physical touch/live screen-reader observations not automatically verified (optional, non-blocking);
- blockers, risks, dependencies and user decisions still required;
- the exact next action, including the relevant roadmap/issue.

Keep the checkpoint concise. Replace stale current-state fields instead of accumulating contradictory status. Historical evidence belongs in Git commits, PRs, issue comments or the existing project log.

### Required status vocabulary

Use precise states and do not collapse them into a generic “done”:

- **NOT STARTED** — no implementation has begun.
- **IN PROGRESS** — work is underway; list what is and is not complete.
- **IMPLEMENTED — UNVERIFIED** — changes exist, but required checks have not passed.
- **VERIFIED — NOT MERGED** — relevant checks passed for the exact PR head; integration is still pending.
- **MERGED — VERIFIED** — change is merged and the required latest-head checks were confirmed.
- **BLOCKED** — progress cannot safely continue; explain the evidence and unblock condition.
- **UNKNOWN — RECONCILE** — the last operation or environment state cannot be confirmed; inspect GitHub before acting.

## Conversation limits and interruptions

- A maximum-conversation-length notice means only that the conversation cannot continue. It does **not** mean 100% completion, total loss or a confirmed abort.
- If a limit is approaching, stop starting new work, finish or safely stop the current operation, write the checkpoint and persist coherent changes. Do not rush an AI-unreviewed or unverified change merely to reach a commit; do not wait for routine human sign-off.
- If the conversation ends unexpectedly before a checkpoint is written, the next agent must reconstruct from live GitHub state and the last durable checkpoint. Check commits, PR branches, changed files, issues and Actions. Treat unfinished operations as **UNKNOWN — RECONCILE** until verified.
- Do not promise background work or automatic continuation after a chat ends. A new conversation must actively resume using this protocol.

### Response-stream interruption and recovery

A browser or transport warning such as “Connection interrupted. Waiting for the complete answer” describes delivery of the assistant's response; by itself, it does not establish whether the task finished, whether a tool call ran, or whether a GitHub mutation persisted.

When this happens:

1. **Do not blindly replay the prompt or the last action.** Let the client attempt to reconnect. If the response remains stuck, stop the stalled generation or refresh/reopen the conversation as appropriate.
2. **Reconcile before retrying writes.** Treat every remote operation whose result was not received as **UNKNOWN — RECONCILE**. Read back the relevant branch head, commit history, file contents, PR/issue state, reviews and Actions runs. This includes file/branch creation or updates, comments, PR creation, auto-merge changes and merges.
3. **Classify the outcome from GitHub evidence.** Mark the operation completed only when the expected state is visible; mark it failed only when GitHub confirms failure or the expected state is absent after a reliable read. Retry only after confirming that the intended change did not occur. Never create duplicate commits, branches, PRs or comments because a response was lost.
4. **Resume from durable state.** Read the latest checkpoint and reconcile it against live GitHub before continuing. Use the conversation for intent, not as proof of execution. In a new chat, invoke the reusable continuity command rather than reconstructing a long task from memory.
5. **Keep work interruption-tolerant.** Divide long tasks into small, independently verifiable units. Send concise progress updates at meaningful milestones, persist coherent changes and update the checkpoint before a likely context/session limit. Keep completion reports focused on exact verified outcomes and the next action.

A missing response, timeout or disconnected stream is never equivalent to a failed operation. Verify first; then resume the highest-priority incomplete task.

## Completion report

At the end of each substantial work unit, report:

1. what changed and the relevant paths;
2. exact branch, commit and PR state;
3. tests/checks actually executed and their results;
4. what remains unverified or blocked;
5. the next concrete action.

A task is complete only when its repository-defined acceptance criteria are met and the checkpoint reflects the verified state. Never equate “implemented”, “verified”, “merged” and “fully accepted”.
