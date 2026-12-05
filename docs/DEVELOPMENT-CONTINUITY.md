# Persistent Development Continuity Protocol

**Status:** Mandatory repository workflow for autonomous and assisted development.
**Purpose:** Make project progress durable across long tasks, context limits, interrupted tool calls and new conversations.

## Invocation and one-line command

When a user says **“use the Persistent Development Continuity Protocol”**, **“continue with the saved continuity protocol”**, or an equivalent short instruction, follow this document without asking the user to repeat the rules.

Reusable command:

> Use the Persistent Development Continuity Protocol: read `docs/DEVELOPMENT-CONTINUITY.md` and `docs/DEVELOPMENT-CHECKPOINT.md`, reconcile them against the live GitHub state and the canonical roadmap, then continue autonomously from the highest-priority incomplete task.

## Core principle

**Conversation history is temporary; repository state is the durable source of truth.** A conversation ending, a context-limit notification, a missing assistant response or a new-chat transition is not evidence that a task completed, failed or was rolled back. Determine status from actual files, commits, branches, pull requests, issue state, workflow runs and verified test results.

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
- Follow the repository's branch, pull-request, review, direct-merge and branch-protection rules. Do not bypass required checks or reviews.

### Direct merge is the default

- Keep every PR in draft until all required checks have completed successfully for its exact latest head, the complete diff has been reviewed, approvals required by the live repository ruleset are present, all required review threads are resolved, generated assets are synchronized when applicable, and the PR is conflict-free.
- Before merging, inspect the live PR, exact head SHA, check runs, reviews, unresolved review threads, active branch rulesets, allowed merge methods and current default-branch head. Do not assume approval counts or required checks from an earlier PR.
- Once eligible, mark the PR ready for review and use GitHub's **direct merge operation**. Supply the exact verified PR head SHA as the expected head so GitHub rejects the merge if the branch moved after verification.
- Use a merge method allowed by the repository and its active ruleset. Prefer **squash** for Folio topic branches, consistent with the single-commit squash used for PR #232, unless the repository's configured convention or the specific change requires another allowed method.
- Direct merging is subject to GitHub's required checks, approvals, review-thread resolution and branch protection. It is not an administrator bypass and does not weaken protections. Do not merge while any required check is failing, pending, cancelled or attached to a different head.
- Do not enable or wait for GitHub auto-merge by default. The repository's `allow_auto_merge` setting is not a prerequisite for a direct merge.
- If GitHub rejects the direct merge, inspect the returned reason and live ruleset/check state. Leave the PR open, fix the unmet gate or report the permission blocker; never bypass branch protection or use an administrator merge.
- After a successful merge response, re-read the PR and default branch. Verify `merged=true`, capture the merge commit SHA, confirm that commit is on the default branch, and update the checkpoint with the merge commit and exact-head verification evidence.
- Continue an existing issue/PR/branch when it is the correct home for the task. Use a new branch/PR only for a genuinely separate unit.
- Make changes in coherent batches. Avoid commits that exist only to make activity visible; checkpoint documentation should normally be updated with the same coherent change.
- Test the narrowest relevant behavior first, then required broader checks. Inspect actual CI logs and fix root causes. A successful build alone is not proof of runtime, accessibility or visual acceptance.
- For every command or remote operation, distinguish requested, started, completed, failed and unknown. Verify outcomes using returned tool results or a subsequent read of GitHub state. A timeout or missing response is **unknown**, not success.
- Never claim local commands, browser sessions, local Git hooks, tests or visual review ran unless the environment actually executed them. Clearly mark human-only checks as not run when appropriate.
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
- human-only checks not run;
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
- If a limit is approaching, stop starting new work, finish or safely stop the current operation, write the checkpoint and persist coherent changes. Do not rush an unreviewed change merely to reach a commit.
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
