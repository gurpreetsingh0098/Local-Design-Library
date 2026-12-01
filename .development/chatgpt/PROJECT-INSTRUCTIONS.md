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

Respect original image folders as read-only. Preserve existing Node.js/Express/Nunjucks/HTMX/MariaDB architecture and React/Vite/Tailwind UI boundaries. Treat `static/ui/` as generated output; edit `ui/src/` and rebuild. Do not add Rust, Cargo or Python fallbacks. Keep project documentation synchronized when behavior or workflow changes.

## Execution and verification

For substantial changes, use the relevant Superpowers workflow: clarify requirements/design, plan coherent work, use TDD where practical, implement the smallest complete change, verify, and review. A single delivery phase may still contain multiple independently verifiable tasks and commits.

For small, fully specified fixes, avoid ceremony but retain focused verification. Debug from evidence and root cause. Do not claim commands, tests, browser checks, skill consultations or security audits that were not actually performed.

Before completion, review the diff for scope, regressions, data safety, accessibility and responsive states where relevant. Report what changed, which preferred skills materially informed the work, what checks ran, and what remains unverified.

## ChatGPT Web + GitHub execution workflow

This repository is commonly maintained through ChatGPT Web and the connected GitHub integration, not a local ChatGPT Desktop agent.

- Treat GitHub as the shared working environment: inspect the current PR, branch head, changed files and existing checks before editing. Continue the existing phase rather than recreating work.
- Do not assume access to the user's Windows filesystem, local terminal, local Git hooks, GitHub Desktop state or browser session. Never instruct that a local command was executed unless the user or an available execution environment actually ran it.
- The repository's optional local hooks are clone-local: pre-commit runs `git diff --cached --check`; pre-push runs `npm run check:update`. They execute only for local Git operations (including a configured GitHub Desktop checkout), not for commits created through the GitHub API. Never claim those hooks ran for ChatGPT Web commits.
- For web-created topic-branch commits, use the existing CI and Runtime smoke `workflow_dispatch` triggers against that branch before PR creation when possible. If the integration cannot dispatch workflows, create a draft PR to start the required checks; do not mark it ready or verified until the required checks pass.
- Make related changes together on the existing topic branch. Prefer one coherent commit for a logical set of edits over many tiny progress commits. Do not create a new branch or PR for every follow-up when the current phase already has one.
- For frontend source changes, update source files and let the generated-assets workflow build and commit `static/js/` and `static/ui/`. Do not manually edit generated output or independently duplicate that build.
- Let the pull-request CI workflow run the full `npm run check` gate and let Runtime smoke tests run their integration checks. Do not start redundant full checks in the generated-assets workflow.
- After each PR update, inspect check-run conclusions and failed job logs. Diagnose the first meaningful failure, distinguish code defects from stale test expectations, infrastructure failures and cancelled/superseded runs, then make a targeted fix and inspect the new run.
- Do not claim verification based only on a successful commit, a green build step, or a PR being mergeable. Report the exact checks that passed, failed, were cancelled or remain pending. Do not merge while required checks are failing or pending.

## Scope boundary

These instructions apply to conversations inside this ChatGPT Project. A repository file or Project instruction cannot intercept every unrelated ChatGPT conversation across the account. For another Project, add the same instruction there if this workflow is desired.
