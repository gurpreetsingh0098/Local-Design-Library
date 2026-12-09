import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('the pull request template asks for evidence, root cause, AI-led review, limitations, and merge readiness', () => {
  const template = read('.github/pull_request_template.md');
  for (const heading of ['## Summary','## Scope and preserved behavior','## Evidence and verification','## Root cause and prevention (bug fixes and regressions)','## AI-led review and limitations','## Risk and rollback','## Merge readiness']) {
    assert.ok(template.includes(heading), 'PR template is missing: ' + heading);
  }
  assert.ok(template.includes('AI-led complete-diff, design-system and regression review'));
  assert.ok(template.includes('Physical touch / live screen-reader observations'));
  assert.ok(template.includes('Not automatically verified; optional and non-blocking'));
  assert.ok(!template.includes('## Manual checks and limitations'));
  for (const gate of ['Verify application','MariaDB server, indexing and SQLite import','Docker Compose deployment smoke test','Scan current files and complete Git history']) {
    assert.ok(template.includes(gate), 'PR template is missing verification gate: ' + gate);
  }
});

test('repository and ChatGPT Project guidance point to the same PR and error-ledger protocol', () => {
  const agents = read('AGENTS.md');
  const project = read('.development/chatgpt/PROJECT-INSTRUCTIONS.md');
  const readme = read('README.md');
  const quality = read('docs/development/repository-quality-gates.md');
  for (const [name, content] of [['AGENTS.md',agents],['ChatGPT Project instructions',project],['README.md',readme],['repository quality gates',quality]]) {
    assert.ok(content.includes('.github/pull_request_template.md'), name + ' must reference the PR template');
    assert.ok(content.includes('recurring-errors.md'), name + ' must reference the error ledger');
  }
  assert.match(project, /keep the PR in draft until/i);
  assert.match(agents, /latest head/i);
});

test('runtime-smoke documentation matches the Linux MariaDB and Docker workflow', () => {
  const workflow = read('.github/workflows/runtime-smoke.yml');
  const agents = read('AGENTS.md');
  const readme = read('README.md');
  const audit = read('docs/development/test-quality-audit.md');
  assert.match(workflow, /^  mariadb:/m);
  assert.match(workflow, /^  docker:/m);
  assert.doesNotMatch(workflow, /windows-latest|windows-runtime|Explorer integration/i);
  assert.ok(agents.includes('Linux MariaDB/indexing/Chromium coverage plus the Linux Docker Compose deployment smoke test'));
  assert.match(readme, /Linux MariaDB job[\s\S]*Linux Docker job/);
  assert.match(audit, /two Linux jobs[\s\S]*Docker Compose deployment smoke/);
  assert.doesNotMatch(readme, /Windows job checks the Start\.bat Node-version guard/i);
});

test('the quality roadmap and error ledger require evidence and exclude cancelled runs', () => {
  const quality = read('docs/development/repository-quality-gates.md');
  const ledger = read('docs/development/recurring-errors.md');
  assert.match(quality, /Phase 4 — ChatGPT development protocol \(implemented\)/);
  assert.match(quality, /cancelled\/superseded attempts are not failures/i);
  assert.match(ledger, /Failed evidence/);
  assert.match(ledger, /Root cause/);
  assert.match(ledger, /Prevention/);
  assert.match(ledger, /Do not count `cancelled`/);
});

test('CodeQL scans first-party JavaScript and TypeScript with least-privilege permissions', () => {
  const workflow = read('.github/workflows/codeql.yml');
  const config = read('.github/codeql/codeql-config.yml');
  const quality = read('docs/development/repository-quality-gates.md');

  assert.match(workflow, /^  pull_request:/m);
  assert.match(workflow, /^  push:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /^  schedule:/m);
  assert.ok(workflow.includes('languages: javascript-typescript'));
  assert.ok(workflow.includes('build-mode: none'));
  assert.ok(workflow.includes('contents: read'));
  assert.ok(workflow.includes('security-events: write'));
  assert.ok(workflow.includes('actions: read'));
  assert.ok(workflow.includes('pull-requests: read'));
  assert.ok(!workflow.includes('pull_request_target:'));
  assert.ok(!workflow.includes('write-all'));

  const actionLines = workflow.split(String.fromCharCode(10)).filter((line) => line.includes('uses: github/codeql-action/'));
  assert.equal(actionLines.length, 2, 'init and analyze must both use the pinned CodeQL Action');
  const actionPins = actionLines.map((line) => line.match(/@([a-f0-9]{40})/)?.[1]);
  assert.ok(actionPins.every((pin) => typeof pin === 'string'));
  assert.equal(new Set(actionPins).size, 1, 'init and analyze must use the same immutable CodeQL Action revision');
  assert.ok(workflow.includes('# v4.39.5'));

  assert.ok(config.includes('paths-ignore:'));
  assert.ok(config.includes('static/js/**'));
  assert.ok(config.includes('static/ui/**'));
  assert.ok(quality.includes('CodeQL'));
});
