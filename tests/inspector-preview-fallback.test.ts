import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath: string) => readFileSync(path.join(root, relativePath), "utf8");

test("a runtime inspector thumbnail failure becomes the existing accessible unavailable state", () => {
  const app = read("client/app.ts");
  const css = read("static/css/app.css");

  assert.match(app, /function showInspectorPreviewUnavailable\(/);
  assert.match(app, /image\.addEventListener\("error", showFallback, \{ once: true \}\)/);
  assert.match(app, /notice\.setAttribute\("role", "status"\)/);
  assert.match(app, /image\.replaceWith\(notice\)/);
  assert.match(app, /viewport\.setAttribute\("aria-label", "Image preview unavailable\."\)/);
  assert.match(app, /syncInspectorZoomControls\(root\)/);
  assert.match(css, /\.inspector-preview-unavailable\s*\{/);
});

test("the preview failure state is available for both late and already-completed image errors", () => {
  const app = read("client/app.ts");
  assert.match(app, /inspectorPreviewState\(image\)/);
  assert.match(app, /previewState === "failed"/);
  assert.match(app, /previewState === "loading"/);
});
