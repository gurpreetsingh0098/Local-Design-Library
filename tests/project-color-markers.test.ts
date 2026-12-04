import assert from "node:assert/strict";
import { test } from "node:test";
import { projectColorStylesheetRules } from "../src/projects/projects.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");

test("saved project colors style markers rather than project-name text", () => {
  assert.equal(
    projectColorStylesheetRules([{ id: 7, color: "#ff00aa" }]),
    [
      '.project-color-marker[data-project-id="7"] { background-color: #ff00aa; }',
      '.inspector-project-picker-name[data-project-id="7"] { color: #ff00aa; }',
      '.inspector-project-picker-color[data-project-id="7"] { background-color: #ff00aa; }',
    ].join("\n"),
  );
});

test("project color marker rules ignore invalid IDs, colors and the no-color value", () => {
  assert.equal(
    projectColorStylesheetRules([
      { id: 0, color: "#ff00aa" },
      { id: -1, color: "#ff00aa" },
      { id: 8, color: "red" },
      { id: 9, color: "#fff" },
      { id: 10, color: "none" },
      { id: 11, color: "#00ff88" },
    ]),
    [
      '.project-color-marker[data-project-id="11"] { background-color: #00ff88; }',
      '.inspector-project-picker-name[data-project-id="11"] { color: #00ff88; }',
      '.inspector-project-picker-color[data-project-id="11"] { background-color: #00ff88; }',
    ].join("\n"),
  );
});


test("project color markers transition paint-only properties with the shared motion token", () => {
  const rule = css.match(/\.project-color-marker\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(
    rule,
    /transition:\s*background-color\s+var\(--motion-fast\)\s+var\(--ease-standard\),\s*border-color\s+var\(--motion-fast\)\s+var\(--ease-standard\)/,
  );
  const transition = rule.match(/(?:^|;)\s*transition\s*:\s*([^;]+)/)?.[1] || "";
  assert.doesNotMatch(transition, /\b(?:transform|width|height)\b/);
  assert.match(
    css,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?--motion-fast:\s*0ms;/,
  );
});
