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

## Scope boundary

These instructions apply to conversations inside this ChatGPT Project. A repository file or Project instruction cannot intercept every unrelated ChatGPT conversation across the account. For another Project, add the same instruction there if this workflow is desired.
