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

  assert.equal(projectList.includes("Pinned"), false);
  assert.equal(projectList.includes("All projects"), false);
  assert.equal(projectList.includes("data-project-list-heading"), false);
  assert.ok(projectList.includes("for project in projects_sidebar.pinned"));
  assert.ok(projectList.includes("for project in projects_sidebar.unpinned"));
  assert.ok(projectRow.includes('data-project-sidebar-action="pin"'));

  assert.equal(picker.includes("Pinned"), false);
  assert.equal(picker.includes("All projects"), false);
  assert.equal(picker.includes("data-project-list-heading"), false);
  assert.equal(picker.includes("data-project-group"), false);
  assert.ok(picker.includes("for project in project_choices_pinned"));
  assert.ok(picker.includes("for project in project_choices_unpinned"));
  assert.ok(picker.includes("data-project-picker-pin-toggle"));
  assert.ok(picker.includes("data-inspector-project-picker-action"));
  assert.ok(projects.includes("p.is_pinned DESC, CASE WHEN p.is_pinned = 1 THEN p.sort_order END"));
  assert.ok(projects.includes("project_choices_pinned: projectChoices.filter"));
  assert.ok(projects.includes("project_choices_unpinned: projectChoices.filter"));

  assert.ok(client.includes("function captureProjectListPositions"));
  assert.ok(client.includes("function animateProjectListPositions"));
  assert.ok(client.includes("function finishProjectPinMutation"));
  assert.ok(client.includes('const projectSidebar = document.getElementById("project-sidebar-list");'));
  assert.ok(client.includes("finishProjectPinMutation(projectSidebar)"));
  assert.ok(client.includes("animateProjectListPositions(incomingResults, options.beforePositions || null)"));
  assert.ok(client.includes("window.htmx?.process(incomingResults)"));
  assert.ok(client.includes("focusProjectId"));
  assert.equal(css.includes(".sidebar-project-list-heading"), false);
  assert.equal(css.includes(".inspector-project-list-heading"), false);
  assert.ok(css.includes(".inspector-project-picker-pin"));
  assert.ok(css.includes(".sidebar-project-pin.is-toggling"));
  assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));
});
