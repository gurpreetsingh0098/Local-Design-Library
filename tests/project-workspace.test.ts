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
  const touchStyles = css.slice(css.lastIndexOf("@media (hover: none)"));
  assert.ok(touchStyles.includes(".project-image-remove { width: var(--control-height-touch); height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".project-suggestion-add { min-height: var(--control-height-touch); }"));
});

const projectActionsTemplate = readFileSync(path.join(root, "views/project-actions-menu.html"), "utf8");
const projectSidebarTemplate = readFileSync(path.join(root, "views/project-sidebar-list.html"), "utf8");
const client = readFileSync(path.join(root, "client/app.ts"), "utf8");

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

  const sidebarPinForm = projectSidebarTemplate.match(/<form class="sidebar-project-pin-form"[^>]*>/)?.[0] || "";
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
