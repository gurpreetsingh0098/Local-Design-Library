import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(root, "views/projects.html"), "utf8");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");

test("active empty projects offer a direct route back to the library", () => {
  assert.ok(
    template.includes('class="source-button source-button--quiet project-empty-action" href="/" hx-get="/gallery"'),
    "active empty state should link to the gallery",
  );
  assert.ok(template.includes("Browse library"));
});

test("archived empty projects explain that they must be restored before adding images", () => {
  assert.ok(template.includes("This archived project is read-only"));
  assert.ok(template.includes("Restore it from More options to add images"));
});

test("hidden project images link directly to Settings for recovery", () => {
  assert.ok(template.includes('href="/settings" hx-get="/settings" hx-target="#content-region"'));
  assert.ok(template.includes("Show connected libraries in Settings"));
});

test("project image removal and suggestion actions meet touch target sizing", () => {
  const touchStyles = css;
  assert.ok(touchStyles.includes(".project-image-remove { width: var(--control-height-touch); height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".project-suggestion-add { min-height: var(--control-height-touch); }"));
});

const projectActionsTemplate = readFileSync(path.join(root, "views/project-actions-menu.html"), "utf8");
const projectSidebarTemplate = readFileSync(path.join(root, "views/project-sidebar-list.html"), "utf8");
const projectSidebarRowTemplate = readFileSync(path.join(root, "views/project-sidebar-row.html"), "utf8");
const client = readFileSync(path.join(root, "client/app.ts"), "utf8");
const projectNavigation = client.slice(
  client.indexOf("function syncProjectsNavigation()"),
  client.indexOf("function restoreSourceFormFeedback(root"),
);

test("sidebar project mutation controls expose their action and project identity", () => {
  const actionForms = projectActionsTemplate.match(/<form\b[^>]*hx-target="#project-sidebar-list"[^>]*>/g) || [];
  assert.equal(actionForms.length, 5, "color, pin, archive, restore, and remove action branches should target the sidebar");
  actionForms.forEach((form) => {
    assert.match(form, /data-project-sidebar-action="(?:color|pin|archive|restore|remove)"/);
    assert.match(form, /data-project-id="{{ project_action_item\.id }}"/);
  });

  const actionTrigger = projectActionsTemplate.match(/<button class="project-action-trigger"[^>]*>/)?.[0] || "";
  assert.match(actionTrigger, /data-project-action-trigger/);
  assert.match(actionTrigger, /data-project-id="{{ project_action_item\.id }}"/);

  const sidebarPinForm = projectSidebarRowTemplate.match(/<form class="sidebar-project-pin-form"[^>]*>/)?.[0] || "";
  assert.match(sidebarPinForm, /data-project-sidebar-action="pin"/);
  assert.match(sidebarPinForm, /data-project-id="{{ project\.id }}"/);
});

test("sidebar project actions restore focus after the refreshed list is swapped", () => {
  assert.ok(client.includes("function restoreProjectSidebarActionFocus"));
  assert.ok(client.includes("pendingProjectSidebarFocus"));
  assert.ok(client.includes('document.body.addEventListener("htmx:beforeRequest"'));
  assert.ok(client.includes('document.body.addEventListener("htmx:oobAfterSwap"'));
  assert.ok(client.includes("sidebar-project-list--archived"));
  assert.ok(client.includes('[data-open-project-create]'));
});

test("sidebar focus restoration falls back when its refreshed target is detached", () => {
  assert.ok(client.includes("if (focusTarget?.isConnected) focusTarget.focus({ preventScroll: true });"));
  assert.ok(client.includes('document.querySelector<HTMLElement>("[data-open-project-create]")?.focus({ preventScroll: true });'));
});


test("sidebar selection belongs to the full project row and includes decorative color markers", () => {
  const rowIncludes = projectSidebarTemplate.match(/{% include "project-sidebar-row\.html" %}/g) || [];
  const rows = projectSidebarRowTemplate.match(/<li class="sidebar-project-row" data-project-sidebar-row data-project-list-item data-project-id=/g) || [];
  const markers = projectSidebarRowTemplate.match(/class="project-color-marker project-color-marker--sidebar" data-project-color-marker/g) || [];
  assert.equal(rowIncludes.length, 3, "pinned, unpinned and archived rows reuse one row partial");
  assert.equal(rows.length, 1, "one accessible project row partial defines the row contract");
  assert.equal(markers.length, 1, "the shared project row shows its saved color marker");
  assert.doesNotMatch(projectSidebarTemplate, /data-project-list-heading|sidebar-project-list-heading|>Pinned<|>Unpinned</);
  assert.doesNotMatch(projectSidebarTemplate, /data-project-filter|sidebar-project-filter|All projects/);
  assert.doesNotMatch(client, /syncProjectSidebarFilter|data-project-filter/);
  assert.doesNotMatch(css, /\.sidebar-project-list-heading/);
  assert.ok(
    projectSidebarTemplate.indexOf("for project in projects_sidebar.pinned") <
      projectSidebarTemplate.indexOf("for project in projects_sidebar.unpinned"),
    "pinned rows render first in the same continuous sidebar list",
  );
  assert.ok(projectSidebarTemplate.includes("for project in projects_sidebar.pinned"));
  assert.ok(projectSidebarTemplate.includes("for project in projects_sidebar.unpinned"));
  assert.match(projectSidebarTemplate, /for project in projects_sidebar\.pinned/);
  assert.match(projectSidebarTemplate, /for project in projects_sidebar\.unpinned/);
  assert.doesNotMatch(projectSidebarTemplate, /class="sidebar-project-link[^"]*is-active/);
  assert.match(projectNavigation, /const row = link\.closest<HTMLElement>\("\.sidebar-project-row"\);[\s\S]*row\?\.classList\.toggle\("is-active", active\)/);
  assert.match(client, /if \(active\) link\.setAttribute\("aria-current", "page"\)/);
});

test("selected project rows use one full-width surface while child controls stay transparent", () => {
  assert.match(css, /\.sidebar-project-row\.is-active\s*\{[^}]*background:\s*var\(--sidebar-active\)/s);
  assert.match(css, /\.sidebar-project-row\.is-active\s+\.sidebar-project-link\s*\{[^}]*color:\s*var\(--sidebar-active-ink\)/s);
  assert.match(css, /\.sidebar-project-row\.is-active\s+:is\(\.sidebar-project-link,\s*\.sidebar-project-pin,\s*\.project-action-trigger\)\s*\{[^}]*background:\s*transparent/s);
  assert.match(css, /\.sidebar-project-link:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus\)/s);
});

test("project details use a neutral heading with a separate decorative color marker", () => {
  assert.match(template, /class="project-color-marker project-color-marker--detail" data-project-color-marker data-project-id="{{ project\.id }}"/);
  assert.match(css, /\.project-title-name\s*\{[^}]*overflow-wrap:\s*anywhere;/s);
  assert.match(css, /\.project-color-marker\s*\{[^}]*border-radius:\s*50%/s);
});


test("sidebar project controls provide full coarse-pointer hit areas without changing navigation geometry", () => {
  assert.match(css, /\/\* Coarse-pointer project controls retain the compact row while providing full-size hit areas\. \*\/[\s\S]*?@media \(hover: none\), \(pointer: coarse\) \{/);
  assert.match(css, /\.sidebar-projects-heading\s*\{[^}]*height:\s*var\(--sidebar-action-size\);[^}]*min-height:\s*var\(--sidebar-action-size\);/s);
  assert.match(css, /\.sidebar-projects-title-group,\s*\.sidebar-projects-controls\s*\{[^}]*margin-block:\s*-8px;/s);
  assert.match(css, /\.sidebar-project-toggle,\s*\.sidebar-project-add\s*\{[^}]*width:\s*var\(--control-height-touch\);[^}]*height:\s*var\(--control-height-touch\);/s);
  assert.match(css, /\.sidebar-project-list\s*\{\s*row-gap:\s*6px;\s*\}/);
  assert.match(css, /\.sidebar-project-row\s*\{[^}]*height:\s*var\(--sidebar-row-size\);[^}]*min-height:\s*var\(--sidebar-row-size\);/s);
  assert.match(css, /\.sidebar-project-pin\s*\{[^}]*width:\s*var\(--control-height-touch\);[^}]*height:\s*var\(--control-height-touch\);[^}]*margin-block:\s*-2px;/s);
  assert.match(css, /\.sidebar-project-row \.project-actions-menu\s*\{\s*margin-block:\s*-2px;\s*\}/);
  assert.match(css, /\.sidebar-project-row \.project-action-trigger,\s*\.project-detail-actions \.project-action-trigger\s*\{[^}]*width:\s*var\(--control-height-touch\);[^}]*height:\s*var\(--control-height-touch\);/s);
});
