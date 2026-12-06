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
  assert.equal(read("src/database/database.ts").includes("D:" + "\\" + "\\" + "D Drive"), false);
});

test("native and shared-host runtime artifacts are removed", () => {
  for (const file of [
    "Start.bat",
    "Start-MariaDB.ps1",
    "scripts/index-batch.ts",
    "tools/FolioManager/FolioManager.cpp",
  ]) {
    assert.equal(exists(file), false, `${file} must not remain as an application runtime path`);
  }
});

test("completed catalog migrations leave no legacy export, import or path-remap tools", () => {
  for (const file of [
    "scripts/export-windows-catalog.ts",
    "scripts/import-sqlite.ts",
    "scripts/remap-source-paths.ts",
    "scripts/source-path-mapping.ts",
  ]) {
    assert.equal(exists(file), false, file + " must be retired after the verified catalog cutover");
  }
  assert.equal(pkg.scripts["export:windows-catalog"], undefined);
  assert.equal(pkg.scripts["import:sqlite"], undefined);
  assert.ok(exists(".env.example"));
  assert.equal(exists("docker.env.example"), false);
  assert.match(read(".gitignore"), /!\.env\.example/);
});

test("Docker Compose uses .env for non-secret settings and separate secret files", () => {
  const compose = read("compose.yaml");
  const dockerIgnore = read(".dockerignore");
  const gitIgnore = read(".gitignore");
  assert.doesNotMatch(compose, /docker\.env|--env-file/);
  assert.match(compose, /FOLIO_SECRETS_PATH/);
  assert.match(compose, /DB_PASSWORD_FILE: \/run\/secrets\/db_password/);
  assert.doesNotMatch(compose, /Set DB_PASSWORD in \.env/);
  assert.doesNotMatch(compose, /MARIADB_ROOT_PASSWORD: "\$\{/);
  assert.doesNotMatch(compose, /^  catalog-tools:/m);
  assert.match(gitIgnore, /^\.env$/m);
  assert.match(gitIgnore, /^!\.env\.example$/m);
  assert.match(gitIgnore, /^\/secrets\/$/m);
  assert.match(dockerIgnore, /^\.env$/m);
  assert.match(dockerIgnore, /^\.env\.\*$/m);
  assert.match(dockerIgnore, /^\/secrets\/$/m);
});

test("Docker image reuses one lockfile install for production dependencies", () => {
  const dockerfile = read("Dockerfile");

  assert.match(dockerfile, /COPY package\.json package-lock\.json \.\/[\r\n]+RUN npm ci\b/);
  assert.match(dockerfile, /RUN npm prune --omit=dev\b/);
  assert.doesNotMatch(dockerfile, /npm ci --omit=dev/);
  assert.doesNotMatch(dockerfile, /rm -rf node_modules/);
});

test("Docker smoke builds import and export a pinned GitHub Actions layer cache", () => {
  const workflow = read(".github/workflows/runtime-smoke.yml");

  assert.match(workflow, /docker\/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069 # v4\.4\.1/);
  assert.match(workflow, /docker\/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc # v7\.4\.0/);
  assert.match(workflow, /cache-from: type=gha,scope=folio-docker-smoke/);
  assert.match(workflow, /cache-to: type=gha,mode=max,scope=folio-docker-smoke/);
  assert.match(workflow, /tags: folio:local/);
  assert.match(workflow, /load: true/);
  assert.match(workflow, /docker compose up -d --no-build/);
});

test("server proxy trust is derived only from the validated security policy", () => {
  const server = read("server.ts");

  assert.doesNotMatch(server, /IS_PRODUCTION\s*\?\s*1/);
  assert.match(server, /resolveProxySecuritySettings\(process\.env\)/);
  assert.match(server, /app\.set\(['"]trust proxy['"], PROXY_SECURITY_SETTINGS\.trustProxy\)/);
  assert.match(server, /secure:\s*PROXY_SECURITY_SETTINGS\.sessionCookieSecure/);
  assert.doesNotMatch(server, /resolveLoopbackProxyTrust/);
});

test('Express uses the validated proxy trust and Secure-cookie settings as one policy', () => {
  const server = read('server.ts');

  assert.match(server, /resolveProxySecuritySettings\(process\.env\)/);
  assert.match(server, /app\.set\(['"]trust proxy['"],\s*PROXY_SECURITY_SETTINGS\.trustProxy\)/);
  assert.match(server, /secure:\s*PROXY_SECURITY_SETTINGS\.sessionCookieSecure/);
  assert.doesNotMatch(server, /resolveLoopbackProxyTrust/);
});
