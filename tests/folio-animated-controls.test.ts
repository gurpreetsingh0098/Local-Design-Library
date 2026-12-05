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

test("Projects uses one native filter dropdown for the continuous active list", () => {
  const shell = read("views/index.html");
  const projectList = read("views/project-sidebar-list.html");
  const projectRow = read("views/project-sidebar-row.html");
  const client = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.match(shell, /<select[^>]*data-project-filter[^>]*aria-label="Filter projects"/);
  assert.ok(shell.includes('<option value="all" selected>All</option>'));
  assert.ok(shell.includes('<option value="pinned">Pinned</option>'));
  assert.ok(shell.includes('<option value="unpinned">Unpinned</option>'));
  assert.doesNotMatch(projectList, /Pinned|All projects|data-project-list-heading/);
  assert.ok(projectRow.includes('data-project-pinned="{% if project.is_pinned == 1 %}true'));
  assert.match(projectList, /data-project-filter-empty/);
  assert.match(client, /function syncProjectSidebarFilter/);
  assert.match(client, /document\.addEventListener\("change"/);
  assert.match(css, /data-project-filter="pinned"/);
  assert.match(css, /data-project-filter="unpinned"/);
  assert.match(projectList, /sidebar-archived-projects/);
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
