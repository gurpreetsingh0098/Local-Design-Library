import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("the repository has one pinned Node.js runtime across local, CI and Docker tooling", () => {
  const version = read(".nvmrc").trim();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const major = Number(version.split(".")[0]);
  const supportedEngine = ">=" + version + " <" + (major + 1);
  const manifest = JSON.parse(read("package.json")) as {
    engines: { node: string };
    devDependencies: Record<string, string>;
  };
  const lock = JSON.parse(read("package-lock.json")) as {
    packages: Record<string, {
      engines?: { node?: string };
      devDependencies?: Record<string, string>;
      version?: string;
      dependencies?: Record<string, string>;
    }>;
  };

  assert.equal(manifest.engines.node, supportedEngine);
  assert.equal(lock.packages[""].engines?.node, supportedEngine);
  assert.equal(manifest.devDependencies["@types/node"], "^26.6.11");
  assert.equal(lock.packages[""].devDependencies?.["@types/node"], "^26.6.11");
  assert.equal(lock.packages["node_modules/@types/node"].version, "26.6.11");
  assert.equal(lock.packages["node_modules/@types/node"].dependencies?.["undici-types"], "~8.9.0");
  assert.equal(lock.packages["node_modules/undici-types"].version, "8.9.0");

  const dockerfile = read("Dockerfile");
  assert.ok(dockerfile.includes("FROM node:" + version + "-bookworm-slim AS build"));
  assert.ok(dockerfile.includes("FROM node:" + version + "-bookworm-slim AS runtime"));

  for (const workflow of [
    ".github/workflows/ci.yml",
    ".github/workflows/runtime-smoke.yml",
    ".github/workflows/sync-generated-ui.yml",
    ".github/workflows/webawesome-poc.yml",
  ]) {
    const source = read(workflow);
    assert.match(source, /node-version-file:\s*\.nvmrc/, workflow + " must use the repository Node pin");
    assert.doesNotMatch(source, /node-version:\s*24\b/, workflow + " must not pin Node 24");
  }

  const hook = read("scripts/git-hook.ts");
  assert.match(hook, /readFileSync\(path\.join\(root, "\.nvmrc"\), "utf8"\)/);
  assert.ok(hook.includes("const required = /^(\\d+)\\.(\\d+)\\.(\\d+)$/.exec(requiredVersion);"));
  assert.match(read("README.md"), /\.nvmrc/);
  assert.match(read("AGENTS.md"), /\.nvmrc/);
  assert.match(read("docs/deployment/docker.md"), /Node\.js 26\.14\.0/);
});
