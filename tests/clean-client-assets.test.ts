import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cleanGeneratedClientAssets } from "../scripts/clean-client-assets.ts";

test("removes orphaned generated JavaScript but preserves vendored and non-JavaScript assets", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "folio-client-assets-"));
  const stale = path.join(directory, "obsolete-controller.js");
  const htmx = path.join(directory, "htmx.min.js");
  const metadata = path.join(directory, "asset-manifest.json");

  try {
    writeFileSync(stale, "obsolete");
    writeFileSync(htmx, "vendored");
    writeFileSync(metadata, "{}");

    cleanGeneratedClientAssets(directory);

    assert.equal(existsSync(stale), false);
    assert.equal(readFileSync(htmx, "utf8"), "vendored");
    assert.equal(readFileSync(metadata, "utf8"), "{}");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test("generated asset sync removes stale checkout files before restoring fresh outputs", () => {
  const workflow = readFileSync(new URL("../.github/workflows/sync-generated-ui.yml", import.meta.url), "utf8");
  const cleanupIndex = workflow.indexOf("- name: Remove checked-out generated assets before synchronization");
  const extractIndex = workflow.indexOf("tar -xzf generated-ui-assets.tar.gz");
  assert.ok(cleanupIndex >= 0 && extractIndex > cleanupIndex,
    "the clean checkout must be synchronized before fresh generated files are extracted");
  const cleanup = workflow.slice(cleanupIndex, extractIndex);
  assert.match(cleanup, /find static\/js -maxdepth 1 -type f -name '\*\.js' ! -name 'htmx\.min\.js' -delete/);
  assert.match(cleanup, /rm -rf static\/ui/);
  assert.ok(workflow.includes('.github/workflows/sync-generated-ui.yml'),
    "editing the sync workflow itself can trigger the corrected generator");
});
