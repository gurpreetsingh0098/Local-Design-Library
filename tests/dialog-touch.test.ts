import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");
const touchStyles = css;

test("shared dialog actions and close controls meet touch target sizing", () => {
  assert.ok(touchStyles.includes(".app-dialog-actions .source-button { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".app-dialog-header .icon-button, .source-add-dialog-header .icon-button { width: var(--control-height-touch); height: var(--control-height-touch); }"));
});

test("project color choices remain comfortably tappable in the editor dialog", () => {
  assert.ok(touchStyles.includes(".project-color-option { min-height: var(--control-height-touch); }"));
  assert.ok(touchStyles.includes(".project-color-swatch-wrap { width: 44px; height: 44px; }"));
  assert.ok(touchStyles.includes(".project-color-option--custom .project-color-custom-control { width: 32px; height: 32px; }"));
  assert.ok(touchStyles.includes(".project-color-option--custom .project-color-wheel { width: 26px; height: 26px; }"));
  assert.ok(touchStyles.includes('.project-editor-form .project-color-option--custom input[type="color"] { width: 32px; height: 32px; }'));
  assert.ok(touchStyles.includes(".gallery-color-swatch,\n  .gallery-color-custom-item { width: 44px; height: 44px; }"));
});

test("project editor advertises a focus-return trigger for its close lifecycle", () => {
  const client = readFileSync(path.join(root, "client/app.ts"), "utf8");
  assert.ok(client.includes("function restoreProjectEditorFocus"));
  assert.ok(client.includes("projectEditorReturnFocus"));
  assert.ok(client.includes('projectEditorDialog?.addEventListener("close", restoreProjectEditorFocus)'));
  assert.ok(client.includes("trigger?.isConnected"));
  assert.ok(client.includes("projectEditorReturnFocus = null"));
  assert.ok(client.includes('document.querySelector<HTMLElement>("[data-open-project-create]")?.focus({ preventScroll: true })'));
});

test("project editor disables its submit action while the HTMX request is in flight", () => {
  const template = readFileSync(path.join(root, "views/index.html"), "utf8");
  const formStart = template.indexOf('<form class="project-editor-form"');
  assert.notEqual(formStart, -1, "project editor form should exist");
  const formEnd = template.indexOf(">", formStart);
  const formAttributes = template.slice(formStart, formEnd);
  assert.match(formAttributes, /hx-disabled-elt="find button\[type='submit'\]"/);
});

test("project editor returns focus to the outer popover invoker when opened from nested popovers", () => {
  const client = readFileSync(path.join(root, "client/app.ts"), "utf8");
  assert.ok(client.includes("function resolveProjectEditorFocusReturnTarget(trigger: HTMLElement): HTMLElement"));
  assert.ok(client.includes('[popovertarget], [data-inspector-project-picker-toggle]'));
  assert.ok(client.includes('candidate.getAttribute("aria-controls") === popoverId'));
  assert.ok(client.includes('popover = invoker.closest<HTMLElement>("[popover]")'));
  assert.ok(client.includes("projectEditorReturnFocus = resolveProjectEditorFocusReturnTarget(trigger);"));
});
