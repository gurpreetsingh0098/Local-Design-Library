import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";

type HookName = "pre-commit" | "pre-push";

function reportFailure(message: string, exitCode = 1): void {
  console.error(message);
  process.exitCode = exitCode;
}

function repositoryRoot(): string | null {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });

  if (result.error || result.status !== 0 || !result.stdout?.trim()) {
    reportFailure("[Folio hooks] Could not locate the Git repository root. Run this hook from a valid checkout.");
    return null;
  }

  return result.stdout.trim();
}

function runPreCommit(root: string): void {
  console.log("[Folio pre-commit] Checking staged changes for whitespace errors...");
  const result = spawnSync("git", ["diff", "--cached", "--check"], { cwd: root, encoding: "utf8" });

  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  if (result.error) {
    reportFailure(`[Folio pre-commit] Could not run Git's whitespace check: ${result.error.message}`);
  } else if (result.status !== 0) {
    reportFailure(
      "[Folio pre-commit] Commit blocked. Fix the reported whitespace errors, stage the corrected files, and retry.",
      result.status ?? 1,
    );
  } else {
    console.log("[Folio pre-commit] Passed.");
  }
}

function runPrePush(root: string): void {
  console.log("[Folio pre-push] Checking the supported Node.js runtime...");
  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);

  if (major < 24 || (major === 24 && minor < 15)) {
    reportFailure(
      `[Folio pre-push] Push blocked: Node.js 24.15 or newer is required (found ${process.versions.node}). Update Node.js and retry.`,
    );
    return;
  }

  if (!existsSync(path.join(root, "node_modules"))) {
    reportFailure("[Folio pre-push] Push blocked: dependencies are not installed. Run 'npm ci' from the repository root, then retry.");
    return;
  }

  console.log("[Folio pre-push] Running strict TypeScript checks and the regression suite (npm run check:update)...");
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(command, ["run", "check:update"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    reportFailure(`[Folio pre-push] Could not start npm: ${result.error.message}`);
  } else if (result.status !== 0) {
    reportFailure(
      "[Folio pre-push] Push blocked. Fix the first reported type or test failure, rerun 'npm run check:update', and retry the push.",
      result.status ?? 1,
    );
  } else {
    console.log("[Folio pre-push] Passed.");
  }
}

const hook = process.argv[2] as HookName | undefined;
if (hook !== "pre-commit" && hook !== "pre-push") {
  reportFailure("[Folio hooks] Expected hook name 'pre-commit' or 'pre-push'.", 2);
} else {
  const root = repositoryRoot();
  if (root) {
    if (hook === "pre-commit") runPreCommit(root);
    else runPrePush(root);
  }
}
