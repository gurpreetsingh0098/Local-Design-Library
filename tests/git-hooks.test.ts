import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hookScript = path.join(root, "scripts", "git-hook.ts");

function createTemporaryRepository(): string {
  const repository = mkdtempSync(path.join(os.tmpdir(), "folio-git-hook-test-"));
  execFileSync("git", ["init", "--quiet"], { cwd: repository });
  execFileSync("git", ["config", "user.name", "Folio Hook Test"], { cwd: repository });
  execFileSync("git", ["config", "user.email", "folio-hook-test@example.invalid"], { cwd: repository });
  return repository;
}

type HookResult = {
  status: number | null;
  stdout: string | null;
  stderr: string | null;
};

function runHook(repository: string, hook: string): HookResult {
  const result = spawnSync(process.execPath, [hookScript, hook], {
    cwd: repository,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("pre-commit blocks staged files with trailing whitespace and explains the failure", () => {
  const repository = createTemporaryRepository();
  try {
    writeFileSync(path.join(repository, "staged.txt"), "trailing whitespace  \n");
    execFileSync("git", ["add", "staged.txt"], { cwd: repository });
    const result = runHook(repository, "pre-commit");
    const output = (result.stdout ?? "") + (result.stderr ?? "");

    assert.notEqual(result.status, 0);
    assert.match(output, /trailing whitespace/i);
    assert.match(output, /Commit blocked/i);
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test("pre-commit accepts clean staged files", () => {
  const repository = createTemporaryRepository();
  try {
    writeFileSync(path.join(repository, "staged.txt"), "clean content\n");
    execFileSync("git", ["add", "staged.txt"], { cwd: repository });
    const result = runHook(repository, "pre-commit");

    assert.equal(result.status, 0, (result.stdout ?? "") + (result.stderr ?? ""));
    assert.match(result.stdout ?? "", /Passed/);
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test("pre-push reports the missing dependency-install step before attempting validation", () => {
  const repository = createTemporaryRepository();
  try {
    const result = runHook(repository, "pre-push");
    const output = (result.stdout ?? "") + (result.stderr ?? "");
    const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);

    assert.notEqual(result.status, 0);
    if (major < 24 || (major === 24 && minor < 15)) {
      assert.match(output, /Node\.js 24\.15 or newer is required/);
    } else {
      assert.match(output, /Run 'npm ci'/);
    }
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});
