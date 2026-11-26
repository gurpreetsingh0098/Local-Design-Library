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
