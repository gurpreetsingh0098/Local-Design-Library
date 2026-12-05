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

test("pinning reuses server order and animates the sidebar and shared Add picker", () => {
  const projectList = read("views/project-sidebar-list.html");
  const projectRow = read("views/project-sidebar-row.html");
  const picker = read("views/inspector-project-picker-results.html");
  const projects = read("src/projects/projects.ts");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.match(projectList, /data-project-list-heading="pinned">Pinned/);
  assert.match(projectList, /data-project-list-heading="all">All projects/);
  assert.match(projectList, /for project in projects_sidebar\.pinned/);
  assert.match(projectList, /for project in projects_sidebar\.unpinned/);
  assert.match(projectRow, /data-project-sidebar-action="pin"/);

  assert.match(picker, /data-project-list-heading="pinned">Pinned/);
  assert.match(picker, /data-project-list-heading="all">All projects/);
  assert.match(picker, /data-project-picker-pin-toggle/);
  assert.match(picker, /data-inspector-project-picker-action/);
  assert.match(projects, /p\.is_pinned DESC, CASE WHEN p\.is_pinned = 1 THEN p\.sort_order END/);
  assert.match(projects, /project_choices_pinned: projectChoices\.filter/);
  assert.match(projects, /project_choices_unpinned: projectChoices\.filter/);

  assert.match(client, /function captureProjectListPositions/);
  assert.match(client, /function animateProjectListPositions/);
  assert.match(client, /function finishProjectPinMutation/);
  assert.match(client, /window\.htmx\?\.process\(incomingResults\)/);
  assert.match(client, /focusProjectId/);
  assert.match(css, /\.inspector-project-picker-pin/);
  assert.match(css, /\.sidebar-project-pin\.is-toggling/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});
