import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(root, "views/source-manager.html"), "utf8");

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
