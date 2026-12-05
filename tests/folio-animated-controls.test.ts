import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("Folio uses native browser title hints without a custom tooltip overlay", () => {
  const shell = read("views/index.html");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");
  const density = read("ui/src/components/density-control.tsx");

  assert.doesNotMatch(shell, /folio-shared-tooltip|data-folio-tooltip-content/);
  assert.doesNotMatch(client, /folioTooltip|data-folio-tooltip/);
  assert.doesNotMatch(css, /#folio-shared-tooltip/);
  assert.match(shell, /title="Create project"/);
  assert.match(density, /title=\{/);
});

test("Projects keeps one unlabelled pinned-first list without a filter dropdown", () => {
  const shell = read("views/index.html");
  const projectList = read("views/project-sidebar-list.html");
  const projectRow = read("views/project-sidebar-row.html");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.doesNotMatch(shell, /data-project-filter|sidebar-project-filter|Filter projects/);
  assert.doesNotMatch(projectList, /data-project-list-heading|sidebar-project-list-heading|>Pinned<|>Unpinned</);
  const pinnedLoop = projectList.indexOf("for project in projects_sidebar.pinned");
  const unpinnedLoop = projectList.indexOf("for project in projects_sidebar.unpinned");
  assert.ok(pinnedLoop >= 0 && unpinnedLoop > pinnedLoop,
    "pinned and unpinned rows share one list, with pinned rows first");
  assert.ok(projectRow.includes('data-project-pinned="{% if project.is_pinned == 1 %}true'));
  assert.doesNotMatch(projectList, /data-project-filter-empty/);
  assert.doesNotMatch(client, /syncProjectSidebarFilter|data-project-filter/);
  assert.doesNotMatch(css, /\.sidebar-project-list-heading/);
  assert.match(projectList, /sidebar-archived-projects/);
});

test("pinning animates rows in one continuous list and appends at the end of pinned projects", () => {
  const projectList = read("views/project-sidebar-list.html");
  const projectRow = read("views/project-sidebar-row.html");
  const picker = read("views/inspector-project-picker-results.html");
  const projects = read("src/projects/projects.ts");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.doesNotMatch(projectList, /data-project-list-heading|sidebar-project-list-heading|data-project-filter|sidebar-project-filter/);
  const pinnedLoop = projectList.indexOf("for project in projects_sidebar.pinned");
  const unpinnedLoop = projectList.indexOf("for project in projects_sidebar.unpinned");
  assert.ok(pinnedLoop >= 0 && unpinnedLoop > pinnedLoop,
    "the continuous sidebar list renders pinned projects first");
  assert.ok(projectRow.includes('data-project-sidebar-action="pin"'));
  assert.match(projectRow, /Pin to end of Pinned/);
  assert.match(projectRow, /Pin \{\{ project\.name \}\} to the end of pinned projects/);

  assert.equal(picker.includes("data-project-list-heading"), false);
  assert.equal(picker.includes("data-project-group"), false);
  assert.ok(picker.includes("for project in project_choices_pinned"));
  assert.ok(picker.includes("for project in project_choices_unpinned"));
  assert.ok(picker.includes("data-project-picker-pin-toggle"));
  assert.ok(picker.includes("data-inspector-project-picker-action"));
  assert.ok(projects.includes("p.is_pinned DESC, CASE WHEN p.is_pinned = 1 THEN p.sort_order END"));
  assert.ok(projects.includes("project_choices_pinned: projectChoices.filter"));
  assert.ok(projects.includes("project_choices_unpinned: projectChoices.filter"));
  assert.ok(projects.includes("SELECT id, is_pinned, is_archived, sort_order FROM projects ORDER BY id FOR UPDATE"));
  assert.ok(projects.includes("lastPinnedSortOrder + 1"));
  assert.ok(projects.includes("SET is_pinned = 1, sort_order = ?"));

  assert.ok(client.includes("function captureProjectListPositions"));
  assert.ok(client.includes("function animateProjectListPositions"));
  assert.ok(client.includes("function finishProjectPinMutation"));
  assert.ok(client.includes('const projectSidebar = document.getElementById("project-sidebar-list");'));
  assert.ok(client.includes("finishProjectPinMutation(projectSidebar)"));
  assert.ok(client.includes("animateProjectListPositions(incomingResults, options.beforePositions || null)"));
  assert.ok(client.includes("window.htmx?.process(incomingResults)"));
  assert.ok(client.includes("focusProjectId"));
  assert.doesNotMatch(client, /syncProjectSidebarFilter|data-project-filter/);
  assert.match(client, /duration: 420, easing: "cubic-bezier\(\.16,1,\.3,1\)"/);
  assert.equal(css.includes(".sidebar-project-list-heading"), false);
  assert.equal(css.includes(".inspector-project-list-heading"), false);
  assert.ok(css.includes(".inspector-project-picker-pin"));
  assert.ok(css.includes(".sidebar-project-pin.is-toggling"));
  assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));
});
