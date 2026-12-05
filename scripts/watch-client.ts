import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type SourceSnapshot = ReadonlyMap<string, string>;

export function snapshotSourceTree(sourceRoot: string): Map<string, string> {
  const snapshot = new Map<string, string>();

  function visit(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        visit(absolutePath);
        continue;
      }

      if (!entry.isFile() || !/\\.tsx?$/.test(entry.name)) continue;

      const relativePath = path.relative(sourceRoot, absolutePath).split(path.sep).join("/");
      const digest = createHash("sha256").update(readFileSync(absolutePath)).digest("hex");
      snapshot.set(relativePath, digest);
    }
  }

  visit(sourceRoot);
  return snapshot;
}

export function sourceSnapshotsEqual(left: SourceSnapshot, right: SourceSnapshot): boolean {
  if (left.size !== right.size) return false;

  for (const [relativePath, digest] of left) {
    if (right.get(relativePath) !== digest) return false;
  }

  return true;
}

function startClientWatcher(): void {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const sourceRoot = path.join(root, "client");
  const compiler = path.join(root, "node_modules", "typescript", "bin", "tsc");
  const config = path.join(root, "tsconfig.client.json");
  const requestedInterval = Number.parseInt(process.env.FOLIO_CLIENT_WATCH_INTERVAL_MS || "500", 10);
  const intervalMs = Number.isInteger(requestedInterval) && requestedInterval >= 250 && requestedInterval <= 10_000
    ? requestedInterval
    : 500;

  let lastSnapshot = snapshotSourceTree(sourceRoot);
  let activeBuild: ChildProcess | null = null;
  let rebuildQueued = false;
  let stopping = false;

  function runBuild(): void {
    if (stopping) return;
    if (activeBuild) {
      rebuildQueued = true;
      return;
    }

    console.info("[watch-client] Building client TypeScript...");
    const child = spawn(process.execPath, [compiler, "--project", config], {
      cwd: root,
      stdio: "inherit",
    });
    activeBuild = child;

    child.once("error", (error) => {
      console.error("[watch-client] Could not start TypeScript compiler:", error);
    });

    child.once("close", (code, signal) => {
      if (activeBuild === child) activeBuild = null;

      if (code === 0) {
        console.info("[watch-client] Client TypeScript build completed.");
      } else {
        console.error(
          "[watch-client] Client TypeScript build failed.",
          { code, signal },
        );
      }

      if (rebuildQueued && !stopping) {
        rebuildQueued = false;
        runBuild();
      }
    });
  }

  const poller = setInterval(() => {
    try {
      const nextSnapshot = snapshotSourceTree(sourceRoot);
      if (sourceSnapshotsEqual(lastSnapshot, nextSnapshot)) return;

      lastSnapshot = nextSnapshot;
      console.info("[watch-client] Client source changed; scheduling a rebuild.");

      if (activeBuild) rebuildQueued = true;
      else runBuild();
    } catch (error) {
      console.error("[watch-client] Could not scan client source tree:", error);
    }
  }, intervalMs);

  function shutdown(signal: NodeJS.Signals): void {
    if (stopping) return;
    stopping = true;
    clearInterval(poller);
    console.info("[watch-client] Received " + signal + "; stopping client watcher.");
    activeBuild?.kill("SIGTERM");
  }

  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  console.info(
    "[watch-client] Polling " + sourceRoot + " every " + intervalMs + "ms for TypeScript source changes.",
  );
  runBuild();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startClientWatcher();
}
