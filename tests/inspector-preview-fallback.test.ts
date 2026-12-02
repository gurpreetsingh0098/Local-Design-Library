import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectorPreviewState } from "../client/inspector-preview.ts";

test("reports an image as loading until its request completes", () => {
  assert.equal(inspectorPreviewState({ complete: false, naturalWidth: 0, naturalHeight: 0 }), "loading");
});

test("reports a completed image with dimensions as available", () => {
  assert.equal(inspectorPreviewState({ complete: true, naturalWidth: 800, naturalHeight: 600 }), "available");
});

test("reports a completed image without intrinsic dimensions as failed", () => {
  assert.equal(inspectorPreviewState({ complete: true, naturalWidth: 0, naturalHeight: 0 }), "failed");
  assert.equal(inspectorPreviewState({ complete: true, naturalWidth: 800, naturalHeight: 0 }), "failed");
});
