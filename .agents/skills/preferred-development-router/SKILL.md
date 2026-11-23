---
name: preferred-development-router
description: Mandatory first-pass router for every prompt concerning this repository or its development. Selects the user's ten preferred skills before generic workflows.
---

# Preferred Development Skills Router

## Purpose

Route every user prompt about Local Design Library before answering, planning, editing, reviewing, debugging, or continuing work. This includes short follow-ups such as "continue", "fix it", "make it cleaner", and prompts that refer to earlier work.

This router is an entry point, not a replacement for the ten underlying skills. It selects only the skills relevant to the current task and tells the agent where their instructions live.

## Mandatory routing protocol

1. **Resolve the request and context.** Interpret the latest message together with the active task, prior decisions, open issues, and current branch. Do not treat a continuation as a new project.
2. **Classify the prompt.** Choose one or more: product/requirements, frontend/UI/UX, engineering/implementation, debugging, architecture, codebase exploration, security/privacy, diagrams/visual explanation, review/verification, documentation, or non-development question.
3. **Consult the registry.** Read `.development/skills/registry.json`. The ten preferred skills have priority over generic workflows and other optional skills.
4. **Select minimally.** Activate only relevant primary skills and supporting skills. Do not load all ten for every task. For a non-development question, explicitly route to no specialist skill rather than forcing a coding workflow.
5. **Read actual instructions.** Use the registered ChatGPT skill URI when available in ChatGPT, or the local path/source reference when available to the current agent. A registry entry is not a substitute for the skill's full instructions. Never claim a skill was consulted if its instructions were unavailable.
6. **Apply project constraints.** Read `AGENTS.md` always before repository edits; read `PRODUCT.md` for product behavior, `DESIGN.md` for interface work, and `README.md` for setup/deployment. Preserve the existing architecture and user-approved decisions.
7. **Execute with evidence.** Use the selected skills' methods. Prefer minimal changes, tests before implementation where practical, systematic root-cause debugging, security-conscious defaults, and actual verification.
8. **Review.** Check the diff for scope, regressions, accessibility/responsive states when UI changes, security issues when relevant, and consistency with project docs.
9. **Report accurately.** Summarize the selected skill names when useful, files changed, checks actually run, and anything not verified. Never claim a skill, test, browser check, or security audit ran when it did not.

## Priority rules

- The preferred ten-skill library is the first-choice specialist source for relevant work.
- Project instructions and explicit user requirements remain binding. Correctness, security, and data safety override stylistic preferences.
- If a preferred skill conflicts with another preferred skill, use the skill most directly related to the task and reconcile the conflict using the smallest safe solution.
- Other installed skills may supplement the preferred library only when they fill a genuine gap; they must not silently displace a relevant preferred skill.
- Existing project-specific Impeccable resources at `.agents/skills/impeccable/` are canonical for this repository. Do not create a duplicate copy.
- Do not fabricate missing upstream sources or skill content. Mark unavailable instructions as unavailable and continue only with grounded guidance.

## ChatGPT Web boundary

This repository file governs compatible agents that load repository instructions. It cannot intercept arbitrary ChatGPT conversations by itself. To apply this router in ChatGPT Web, add the text in `.development/chatgpt/PROJECT-INSTRUCTIONS.md` to the relevant ChatGPT Project instructions and attach or otherwise provide the registry as a project reference. This is a project-scoped setup, not a global account-wide prompt hook.
