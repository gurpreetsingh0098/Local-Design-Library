import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const exists = (file: string) => existsSync(path.join(root, file));
const pkg = JSON.parse(read("package.json")) as { description: string; scripts: Record<string, string> };

test("Docker Compose is the only supported app runtime and indexing trigger", () => {
  assert.match(pkg.description, /Docker Compose/);
  assert.equal(pkg.scripts.start, undefined, "there must be no direct-host app start command");
  assert.equal(pkg.scripts["index:batch"], undefined, "scheduled host batch indexing is retired");
  assert.match(read("README.md"), /Docker Compose is the only supported way to run or deploy Folio/i);
  assert.doesNotMatch(read("README.md"), /Deploy to Hostinger shared hosting|Optional Windows tray manager/i);
  assert.match(read("compose.yaml"), /^  worker:/m);
  assert.match(read("compose.yaml"), /IMAGE_ROOT: \/library/);
});

test("native and shared-host runtime artifacts are removed", () => {
  for (const file of [
    ".env.example",
    "Start.bat",
    "Start-MariaDB.ps1",
    "scripts/index-batch.ts",
    "tools/FolioManager/FolioManager.cpp",
  ]) {
    assert.equal(exists(file), false, `${file} must not remain as an application runtime path`);
  }
});

test("one-time catalog migration tools and their package entrypoint remain available", () => {
  assert.ok(exists("scripts/export-windows-catalog.ts"));
  assert.ok(exists("scripts/remap-source-paths.ts"));
  assert.ok(exists("scripts/source-path-mapping.ts"));
  assert.ok(exists("scripts/import-sqlite.ts"));
  assert.ok(pkg.scripts["export:windows-catalog"]);
  assert.ok(pkg.scripts["import:sqlite"]);
  assert.ok(exists("docker.env.example"));
});
