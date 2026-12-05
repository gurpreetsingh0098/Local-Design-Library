import { existsSync, readFileSync } from "node:fs";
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
  console.log("[Folio pre-push] Checking dependencies and the Node.js version pinned in .nvmrc...");
  if (!existsSync(path.join(root, "node_modules"))) {
    reportFailure("[Folio pre-push] Push blocked: dependencies are not installed. Run 'npm ci' from the repository root, then retry.");
    return;
  }

  let requiredVersion: string;
  try {
    requiredVersion = readFileSync(path.join(root, ".nvmrc"), "utf8").trim();
  } catch {
    reportFailure("[Folio pre-push] Push blocked: could not read the repository's .nvmrc file.");
    return;
  }

  const required = /^(\d+)\.(\d+)\.(\d+)$/.exec(requiredVersion);
  const current = /^(\d+)\.(\d+)\.(\d+)/.exec(process.versions.node);
  if (!required || !current) {
    reportFailure("[Folio pre-push] Push blocked: .nvmrc or the running Node.js version is invalid.");
    return;
  }

  const requiredMajor = Number(required[1]);
  const requiredMinor = Number(required[2]);
  const requiredPatch = Number(required[3]);
  const currentMajor = Number(current[1]);
  const currentMinor = Number(current[2]);
  const currentPatch = Number(current[3]);
  const meetsPinnedBaseline =
    currentMajor === requiredMajor &&
    (currentMinor > requiredMinor ||
      (currentMinor === requiredMinor && currentPatch >= requiredPatch));

  if (!meetsPinnedBaseline) {
    reportFailure(
      `[Folio pre-push] Push blocked: Node.js ${requiredVersion} or newer within major ${requiredMajor} is required (found ${process.versions.node}). Install the version from .nvmrc and retry.`,
    );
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
