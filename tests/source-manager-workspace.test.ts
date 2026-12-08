import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(root, "views/source-manager.html"), "utf8");
const server = readFileSync(path.join(root, "server.ts"), "utf8");
const client = readFileSync(path.join(root, "client/app.ts"), "utf8");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");

test("unavailable library rows explain how to reconnect a folder", () => {
  assert.ok(template.includes("Check the path below and save to reconnect."));
  assert.ok(template.includes('class="source-visibility{% if not source.available %} source-visibility--recovery{% endif %}"'));
  assert.ok(template.includes("{% if not source.available %}Check the path below and save to reconnect."));
});

test("the source manager names its primary action Add folder", () => {
  const triggerStart = template.indexOf("source-add-trigger");
  const buttonStart = template.lastIndexOf("<button", triggerStart);
  const buttonEnd = template.indexOf("</button>", triggerStart);
  const trigger = template.slice(buttonStart, buttonEnd);
  assert.ok(trigger.includes("<span>Add folder</span>"));
});

test("the source manager preserves its read-only warning and remove confirmation", () => {
  assert.ok(template.includes("The library only reads your folders."));
  assert.ok(template.includes("Files on disk will remain untouched."));
});

test("folder path validation stays beside the affected field and preserves the submitted path", () => {
  assert.match(template, /<p id="add-folder-error"[^>]*role="alert"[^>]*data-source-form-error/);
  assert.match(template, /<p id="source-path-error-\{\{ source\.id \}\}"[^>]*role="alert"[^>]*data-source-form-error/);
  assert.ok(template.includes('aria-invalid="true"'));
  assert.ok(template.includes("source_form_error.path"));
  assert.ok(server.includes("sourceValidationMessage(error)"));
  assert.doesNotMatch(server, /setFlash\(req,\s*error\.message,\s*'error'\)/);
});

test("source form feedback restores the Add folder dialog and focuses the invalid field", () => {
  assert.ok(template.includes('data-reopen="true"'));
  assert.ok(client.includes("function restoreSourceFormFeedback"));
  assert.ok(client.includes("restoreSourceFormFeedback(sourceRoot)"));
  assert.ok(client.includes("restoreSourceFormFeedback(document)"));
});

test("successful Add folder swaps restore focus to the replacement trigger", () => {
  assert.ok(client.includes("pendingAddFolderFocusReturn"));
  assert.ok(client.includes('function htmxRequestForm(element: Element | null | undefined): HTMLFormElement | null'));
  assert.equal(client.split('htmxRequestForm(event.detail.elt)').length - 1, 2);
  assert.ok(client.includes('document.addEventListener("submit", (event) =>'));
  assert.ok(client.includes('form.matches(".source-add-form")'));
  assert.ok(client.includes('const action = form.dataset.sourceAction;'));
  assert.ok(client.includes('const sourceRow = form.closest<HTMLElement>(".source-row");'));
  assert.ok(client.includes('pendingSourceActionFocus = sourceRow?.dataset.sourceId && rowIndex >= 0'));
  assert.ok(client.includes('pendingAddFolderFocusReturn = document.getElementById("add-folder-dialog")?.open === true;'));
  assert.ok(client.includes('pendingAddFolderFocusReturn = false;'));
  assert.ok(client.includes('pendingSourceActionFocus = null;'));
  assert.ok(client.includes('Otherwise preserve the intent recorded by the native submit listener.'));
  assert.ok(client.includes('if (form?.matches(".source-add-form"))'));
  assert.ok(client.includes('document.getElementById("add-folder-dialog")?.open === true'));
  assert.ok(client.includes('const hasSourceFormError = !!sourceRoot.querySelector("[data-source-form-error]");'));
  assert.ok(client.includes('const restoreAddFolderFocus = pendingAddFolderFocusReturn && !hasSourceFormError;'));
  assert.ok(client.includes('const addFolderButton = sourceRoot.querySelector<HTMLElement>("[data-open-add-folder]");'));
  assert.ok(client.includes('addFolderButton?.focus({ preventScroll: true });'));
  assert.ok(client.includes('if (sourceRequestSucceeded) pulseConfirmation(addFolderButton);'));
  assert.ok(client.includes('restoreSourceFormFeedback(sourceRoot);'));
  assert.ok(client.includes('if (!event.detail.successful) {'));
  assert.ok(client.includes('pendingAddFolderFocusReturn = false;'));
  assert.ok(client.includes('pendingSourceActionFocus = null;'));
});

test("folder-management submissions disable each submit button while HTMX requests are pending", () => {
  const forms = Array.from(template.matchAll(/<form\b[^>]*>/g), ([markup]) => markup)
    .filter((markup) =>
      markup.includes('class="source-add-form"') ||
      markup.includes('class="source-edit-form"') ||
      markup.includes('action="/sources/{{ source.id }}/visibility"') ||
      markup.includes('action="/sources/{{ source.id }}/remove"'),
    );

  assert.equal(forms.length, 4, "Add folder, Save path, Hide/Show, and Remove forms should be covered");
  for (const form of forms) {
    assert.match(form, /hx-disabled-elt="find button\[type='submit'\]"/);
  }
  assert.ok(css.includes(".source-button:disabled { cursor: wait; opacity: 0.65; }"));
});

test("successful source actions restore focus to the changed or nearest surviving folder", () => {
  assert.ok(template.includes('<li class="source-row" data-slot="card" data-source-id="{{ source.id }}">'));

  const forms = Array.from(template.matchAll(/<form\b[^>]*>/g), ([markup]) => markup);
  const actionForms = [
    ["edit", forms.find((markup) => markup.includes('class="source-edit-form"'))],
    ["visibility", forms.find((markup) => markup.includes('action="/sources/{{ source.id }}/visibility"'))],
    ["remove", forms.find((markup) => markup.includes('action="/sources/{{ source.id }}/remove"'))],
  ] as const;

  for (const [action, markup] of actionForms) {
    assert.ok(markup?.includes(`data-source-action="${action}"`), `${action} form should identify its focus-return action`);
  }

  assert.ok(client.includes("pendingSourceActionFocus"));
  assert.ok(client.includes('sourceActionFocus.action === "edit"'));
  assert.ok(client.includes('sourceActionFocus.action === "visibility"'));
  assert.ok(client.includes('sourceRows[Math.min(sourceActionFocus.rowIndex, sourceRows.length - 1)]'));
  assert.ok(client.includes('sourceRoot.querySelector<HTMLElement>("[data-open-add-folder]")'));
  assert.ok(client.includes('focusTarget?.focus({ preventScroll: true })'));
});

test("source management accepts container mount paths and has no host folder picker", () => {
  assert.match(template, /absolute path inside the mounted \/library directory/i);
  assert.match(template, /\/library\/design-references/);
  assert.doesNotMatch(template, /Browse this PC|data-browse-folder|sources\/browse|can_browse|hosted/);
  assert.doesNotMatch(server, /chooseWindowsFolder|sources\/browse|powershell\.exe|FOLIO_MANAGER|_folio-manager|CAN_RESTART_SERVER|settings\/restart|settings\/server/);
  assert.doesNotMatch(client, /data-browse-folder|sources\/browse|data-restart-server|settings\/server|Restarting server/);
  assert.doesNotMatch(css, /source-browse-option|source-browse-status/);
});
