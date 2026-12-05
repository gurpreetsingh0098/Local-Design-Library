import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("Folio uses one shared anchored tooltip with a native title fallback", () => {
  const shell = read("views/index.html");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.match(shell, /id="folio-shared-tooltip"[^>]*popover="manual" role="tooltip"/);
  assert.match(shell, /data-folio-tooltip-content/);
  assert.match(client, /function showFolioTooltip\(trigger: HTMLElement\)/);
  assert.match(client, /function hideFolioTooltip\(\)/);
  assert.match(client, /document\.addEventListener\("pointerover"/);
  assert.match(client, /document\.addEventListener\("focusin"/);
  assert.match(client, /event\.key === "Escape" && activeFolioTooltipTrigger/);
  assert.match(client, /CSS\.supports\("position-area: block-start"\)/);
  assert.match(client, /trigger\.dataset\.folioTooltip = message;[\s\S]*?trigger\.removeAttribute\("title"\)/);
  assert.match(css, /#folio-shared-tooltip:popover-open/);
  assert.match(css, /position-try-fallbacks: flip-block, flip-inline/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?#folio-shared-tooltip/);
});

test("pinning keeps one continuous unlabeled list and animates the live rows", () => {
  const projectList = read("views/project-sidebar-list.html");
  const projectRow = read("views/project-sidebar-row.html");
  const picker = read("views/inspector-project-picker-results.html");
  const projects = read("src/projects/projects.ts");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.doesNotMatch(projectList, /data-project-list-heading|sidebar-project-list-heading|Pinned|All projects/);
  assert.match(projectList, /for project in projects_sidebar\\.pinned[\\s\\S]*for project in projects_sidebar\\.unpinned/);
  assert.match(projectRow, /data-project-sidebar-action="pin"/);

  assert.doesNotMatch(picker, /data-project-list-heading|inspector-project-list-heading|data-project-group|Pinned|All projects/);
  assert.match(picker, /for project in project_choices_pinned[\\s\\S]*for project in project_choices_unpinned/);
  assert.match(picker, /data-project-picker-pin-toggle/);
  assert.match(picker, /data-inspector-project-picker-action/);
  assert.match(projects, /p\\.is_pinned DESC, CASE WHEN p\\.is_pinned = 1 THEN p\\.sort_order END/);
  assert.match(projects, /project_choices_pinned: projectChoices\\.filter/);
  assert.match(projects, /project_choices_unpinned: projectChoices\\.filter/);

  assert.match(client, /function captureProjectListPositions/);
  assert.match(client, /function animateProjectListPositions/);
  assert.match(client, /function finishProjectPinMutation/);
  assert.match(client, /const projectSidebar = document\\.getElementById\\("project-sidebar-list"\\);[\\s\\S]*finishProjectPinMutation\\(projectSidebar\\)/);
  assert.match(client, /animateProjectListPositions\\(incomingResults, options\\.beforePositions/);
  assert.match(client, /window\\.htmx\\?\\.process\\(incomingResults\\)/);
  assert.match(client, /focusProjectId/);
  assert.doesNotMatch(css, /\\.sidebar-project-list-heading|\\.inspector-project-list-heading/);
  assert.match(css, /\\.inspector-project-picker-pin/);
  assert.match(css, /\\.sidebar-project-pin\\.is-toggling/);
  assert.match(css, /@media \\(prefers-reduced-motion: reduce\\)/);
});
