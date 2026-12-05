import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath: string): string =>
  readFileSync(path.join(root, relativePath), "utf8");

test("the development stack is explicit and never auto-overrides production Compose", () => {
  const production = read("compose.yaml");
  const development = read("compose.development.yaml");

  assert.match(development, /services:/);
  assert.match(development, /target: development/);
  assert.match(development, /client-builder:/);
  assert.match(development, /ui-builder:/);
  assert.match(development, /AUTH_REQUIRED: "true"/);
  assert.doesNotMatch(production, /client-builder|ui-builder|folio-development/);
  assert.equal(existsSync(path.join(root, "compose.override.yaml")), false);
});

test("the development image retains build tools while production still prunes them", () => {
  const dockerfile = read("Dockerfile");

  assert.match(dockerfile, /FROM build AS development/);
  assert.match(dockerfile, /FROM build AS production-dependencies/);
  assert.match(dockerfile, /RUN npm prune --omit=dev/);
  assert.match(dockerfile, /COPY --from=production-dependencies/);
  assert.match(dockerfile, /USER node/);
});

test("development watchers build only into isolated static output", () => {
  const packageJson = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
  };
  const development = read("compose.development.yaml");
  const clientWatcher = read("scripts/watch-client.ts");

  assert.equal(packageJson.scripts["dev:client"], "node scripts/watch-client.ts");
  assert.match(clientWatcher, /snapshotSourceTree/);
  assert.match(clientWatcher, /sourceSnapshotsEqual/);
  assert.match(clientWatcher, /setInterval\(/);
  assert.match(clientWatcher, /spawn\(process\.execPath/);
  assert.match(clientWatcher, /typescript", "bin", "tsc/);
  assert.match(clientWatcher, /FOLIO_CLIENT_WATCH_INTERVAL_MS/);
  assert.match(clientWatcher, /every " \+ intervalMs \+ "ms/);
  assert.equal(
    packageJson.scripts["dev:ui"],
    "vite build --config ui/vite.config.mjs --configLoader native --watch",
  );
  const viteConfig = read("ui/vite.config.mjs");
  assert.match(viteConfig, /process\.env\.FOLIO_UI_WATCH === "1"/);
  assert.match(viteConfig, /usePolling: true/);
  assert.match(viteConfig, /\.\.\.watchBuildOptions/);
  assert.match(development, /ui-builder:[\s\S]*?FOLIO_UI_WATCH:\s*"1"/);
  assert.match(development, /folio-development-static:\/app\/static/);
  assert.match(development, /folio-development-node-modules:\/app\/node_modules/);
});

test("the app binds on the container interface only when explicitly configured", () => {
  const server = read("server.ts");
  const development = read("compose.development.yaml");

  assert.match(server, /const host = process\.env\.HOST \?\? \(IS_PRODUCTION \? '0\.0\.0\.0' : '127\.0\.0\.1'\)/);
  assert.match(development, /HOST:\s*"?0\.0\.0\.0"?/);
  assert.match(development, /node --watch|--watch-preserve-output/);
});

test("the development overlay mounts selected source read-only and never mounts secrets or Docker", () => {
  const development = read("compose.development.yaml");

  for (const target of ["/app/server.ts", "/app/src", "/app/views", "/app/scripts", "/app/client", "/app/ui"]) {
    assert.ok(
      development.includes(target),
      `Expected selected read-only source mount at ${target}`,
    );
  }

  assert.match(development, /read_only: true/);
  assert.doesNotMatch(development, /source: \.\s*\n\s*target: \/app\s*\n\s*read_only: false/);
  assert.doesNotMatch(development, /docker\.sock|privileged: true/);
  assert.doesNotMatch(development, /\.env:/);
});

test("the existing Runtime smoke workflow executes the development Compose smoke on pull requests", () => {
  const runtime = read(".github/workflows/runtime-smoke.yml");
  const smoke = read("scripts/compose-development-smoke.ts");

  assert.match(runtime, /development-compose:/);
  assert.match(runtime, /Docker development Compose isolation and watcher smoke/);
  assert.match(runtime, /node scripts\/compose-development-smoke\.ts/);
  assert.match(runtime, /Remove development project and all project-scoped volumes/);
  assert.match(runtime, /if: always\(\)/);
  assert.doesNotMatch(runtime, /\$\{\{\s*runner\.temp/);
  assert.match(smoke, /const composeBase = \["compose"/);
  assert.match(smoke, /function docker\(args: string\[\]/);
  assert.match(smoke, /127\.0\.0\.1/);
  assert.match(smoke, /ReadonlyRootfs/);
  assert.ok(smoke.includes('path.join(root, "client", "app.ts")'));
  assert.match(smoke, /FOLIO_COMPOSE_CLIENT_WATCH_PROBE: CLIENT_WATCH_FIRST/);
  assert.match(smoke, /FOLIO_COMPOSE_CLIENT_WATCH_PROBE: CLIENT_WATCH_SECOND/);
  assert.match(smoke, /clientSourceInBuilder/);
  assert.match(smoke, /The client-builder bind mount must reflect host source edits/);
  assert.match(smoke, /tail -n 6 \/app\/client\/app\.ts/);
  assert.match(smoke, /docker\.sock/);
  assert.match(smoke, /folio-development-static/);
});

test("the development smoke harness never deletes caller-supplied paths", () => {
  const smoke = read("scripts/compose-development-smoke.ts");

  assert.match(smoke, /rmSync\(tempRoot/);
  assert.doesNotMatch(
    smoke,
    /rmSync\(process\.env\.FOLIO_DEV_COMPOSE_(?:LIBRARY|BACKUPS|ENV_FILE)/,
  );
});

test("the development smoke streams the image build separately from service startup", () => {
  const smoke = read("scripts/compose-development-smoke.ts");

  assert.match(smoke, /stdio: streamOutput \? "inherit" : "pipe"/);
  assert.match(smoke, /result\.error\.message/);
  assert.match(smoke, /result\.stdout/);
  assert.match(smoke, /result\.stderr/);
  assert.match(smoke, /compose\(\["build", "--progress", "plain", "app"\], 600_000, true\)/);
  assert.match(smoke, /compose\(\["up", "--detach", "--no-build"\], 120_000, true\)/);
  assert.match(smoke, /function reportComposeDiagnostic/);
  assert.doesNotMatch(smoke, /compose\(\["exec", "-T", "client-builder"/);
});

test("the development smoke harness uses exclusive environment files and cleans partial starts", () => {
  const smoke = read("scripts/compose-development-smoke.ts");

  assert.match(smoke, /flag: "wx"/);
  assert.ok(
    smoke.indexOf("projectStarted = true;") < smoke.indexOf('compose(["build", "--progress", "plain", "app"]'),
    "Cleanup must run even when the image build fails before any container starts",
  );
});
test("the development smoke harness safely restores new source probes and exercises CSRF login", () => {
  const smoke = read("scripts/compose-development-smoke.ts");

  assert.match(smoke, /existsSync\(absolutePath\) \? readFileSync/);
  assert.match(smoke, /original === null\) rmSync\(file/);
  assert.match(smoke, /getSetCookie\(\)/);
  assert.match(smoke, /Development sign-in must render a session-bound CSRF token/);
  assert.match(smoke, /CSRF-protected sign-in should redirect/);
  assert.match(smoke, /Development Compose logs for " \+ service \+ " before cleanup/);
});
