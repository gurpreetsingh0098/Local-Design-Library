import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(relativePath: string): string {
  return readFileSync(path.join(root, relativePath), "utf8");
}

test("fast and full contributor checks are explicit and retain legacy aliases", () => {
  const packageJson = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
  };

  assert.equal(packageJson.scripts["check:fast"], "npm run typecheck && npm test");
  assert.equal(
    packageJson.scripts["check:full"],
    "npm run typecheck && npm run build:client && npm test && npm run build:ui",
  );
  assert.equal(packageJson.scripts["check:update"], "npm run check:fast");
  assert.equal(packageJson.scripts.check, "npm run check:full");
});

test("the local pre-push hook selects the fast check without building generated assets", () => {
  const hook = read("scripts/git-hook.ts");

  assert.match(hook, /npm run check:fast/);
  assert.doesNotMatch(hook, /npm run check:update/);
  assert.doesNotMatch(hook, /npm run check:full/);
});

test("Biome pilot is limited to first-party TypeScript and does not format templates or generated output", () => {
  const biome = JSON.parse(read("biome.json")) as {
    files?: { includes?: string[] };
    formatter?: { enabled?: boolean };
    linter?: {
      enabled?: boolean;
      rules?: {
        recommended?: boolean;
        correctness?: Record<string, string>;
        suspicious?: Record<string, string>;
      };
    };
  };
  const includes = biome.files?.includes ?? [];

  assert.deepEqual(includes, [
    "server.ts",
    "client/**/*.ts",
    "scripts/**/*.ts",
    "src/**/*.ts",
    "tests/**/*.ts",
    "types/**/*.ts",
    "ui/src/**/*.ts",
    "ui/src/**/*.tsx",
  ]);
  assert.equal(biome.formatter?.enabled, false);
  assert.equal(biome.linter?.enabled, true);
  assert.equal(biome.linter?.rules?.recommended, false);
  assert.equal(biome.linter?.rules?.correctness?.noUnreachable, "error");
  assert.equal(biome.linter?.rules?.correctness?.noUnusedImports, "error");
  assert.equal(biome.linter?.rules?.suspicious?.noDebugger, "error");
  assert.equal(biome.linter?.rules?.suspicious?.noDoubleEquals, "error");
  assert.equal(includes.some((pattern) => pattern.startsWith("views/")), false);
  assert.equal(includes.some((pattern) => pattern.startsWith("static/")), false);
});

test("Biome pilot uses one exact CLI version and runs the package script", () => {
  const packageJson = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
  };
  const workflow = read(".github/workflows/biome-pilot.yml");

  assert.equal(
    packageJson.scripts["lint:pilot"],
    "npx --yes @biomejs/biome@2.6.10 lint .",
  );
  assert.match(workflow, /npm run lint:pilot/);
  assert.match(workflow, /workflow_dispatch/);
  assert.doesNotMatch(workflow, /required_status_checks|check_suite/);
});
