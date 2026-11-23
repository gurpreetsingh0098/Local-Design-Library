# Preferred Development Skills Router Implementation Plan

> **For agentic workers:** Use the applicable Superpowers workflow and verify each task. This plan is tracked as one cohesive delivery on a feature branch.

**Goal:** Establish one reusable, auditable routing entry point that prioritizes the user's ten preferred development skills for every Local Design Library prompt in compatible agents and provides a ChatGPT Project instruction adapter.

**Architecture:** Keep skill metadata in one JSON registry. Add one repository skill as the mandatory router, one ChatGPT Project instruction adapter, and concise links from existing project guidance. Preserve the existing Impeccable skill rather than copying it. The repository documents the boundary that ChatGPT Project instructions are required for ChatGPT Web and cannot globally intercept unrelated chats.

**Tech Stack:** Markdown, JSON, Node.js built-in test runner, existing GitHub Actions CI.

**Spec:** `.agents/skills/preferred-development-router/SKILL.md` and `.development/chatgpt/PROJECT-INSTRUCTIONS.md`.

## Global Constraints

- Node.js runtime remains >=24.15.
- Original image folders remain read-only.
- Preserve existing Node.js, Express, Nunjucks, HTMX, MariaDB and React/Vite/Tailwind architecture.
- Do not add runtime dependencies or a new application subsystem.
- Do not duplicate `.agents/skills/impeccable/`.
- Do not claim full skill sources are vendored when only ChatGPT skill references are registered.
- ChatGPT Web routing is project-scoped through Project instructions, not a global account hook.

## Files

- Create `.agents/skills/preferred-development-router/SKILL.md`: mandatory routing behavior and ChatGPT boundary.
- Create `.development/skills/registry.json`: ten skill IDs, activation hints and available skill references.
- Create `.development/chatgpt/PROJECT-INSTRUCTIONS.md`: copy-ready ChatGPT Project adapter.
- Create `tests/preferred-skills-router.test.js`: registry and adapter contract tests.
- Modify `AGENTS.md` and `README.md`: make the router discoverable and mandatory for repository work.
- Keep existing application runtime and UI files untouched.

## Tasks

### Task 1 — Registry and router
- [x] Add the ten-entry registry.
- [x] Add the mandatory routing protocol.
- [x] Confirm the existing Impeccable path is referenced, not duplicated.

### Task 2 — ChatGPT Web adapter
- [x] Add the copy-ready Project instruction file.
- [x] State its scope and the limitation on global interception.

### Task 3 — Repository integration and tests
- [x] Link the router from `AGENTS.md` and `README.md`.
- [x] Add tests for ten unique preferred skill IDs, all references, and the ChatGPT scope disclaimer.
- [x] Run the focused test and `npm run check`.

### Task 4 — Review
- [x] Inspect the complete diff.
- [x] Confirm no application runtime files or dependencies changed.
- [x] Open a pull request against `main`; do not merge without the user's approval.

## Review Focus

- Registry IDs are unique and exactly ten entries are present.
- Every registry entry has a grounded ChatGPT skill URI and activation hints.
- Impeccable local path exists and is not duplicated.
- The ChatGPT adapter does not overpromise global prompt interception.
- No unrelated app behavior or generated UI output changes.


## Execution result

- [x] Implementation completed in one cohesive feature branch and pull request.
- [x] GitHub Actions CI completed successfully: `npm ci` and `npm run check` (including the new Node test file and Vite UI build).
- [x] Pull request opened for review; intentionally not merged.
