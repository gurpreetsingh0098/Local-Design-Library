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

test("the default app configuration is loopback-only and does not trust forwarded headers", () => {
  const compose = read("compose.yaml");
  const app = composeService(compose, "app");

  assert.match(app, /SESSION_COOKIE_SECURE: "\$\{SESSION_COOKIE_SECURE:-false\}"/);
  assert.match(app, /TRUST_PROXY: "\$\{TRUST_PROXY:-false\}"/);
  assert.match(app, /FOLIO_PROXY_IP: "\$\{FOLIO_PROXY_IP:-10\.255\.240\.2\}"/);
  assert.match(app, /FOLIO_APP_PROXY_IP: "\$\{FOLIO_APP_PROXY_IP:-10\.255\.240\.3\}"/);
  assert.match(app, /FOLIO_PROXY_SUBNET: "\$\{FOLIO_PROXY_SUBNET:-10\.255\.240\.0\/24\}"/);
  assert.match(app, /FOLIO_PROXY_GATEWAY: "\$\{FOLIO_PROXY_GATEWAY:-10\.255\.240\.1\}"/);
  assert.match(app, /127\.0\.0\.1:\$\{FOLIO_PORT:-5057\}:5057/);
});

test("only app and Caddy join the opt-in ingress network", () => {
  const compose = read("compose.yaml");
  const app = composeService(compose, "app");
  const caddy = composeService(compose, "caddy");
  assert.match(app, /^    networks:\n      folio: \{\}\n      ingress:\n        ipv4_address: "\$\{FOLIO_APP_PROXY_IP:-10\.255\.240\.3\}"$/m);
  assert.match(caddy, /^    networks:\n      ingress:\n        ipv4_address: "\$\{FOLIO_PROXY_IP:-10\.255\.240\.2\}"$/m);
  for (const service of ["db", "provision-db-users", "migrate", "grant-db-users", "worker", "db-tools"]) {
    assert.match(composeService(compose, service), /^    networks:\n      - folio$/m, service);
    assert.doesNotMatch(composeService(compose, service), /- ingress/);
  }
});

test("indexing worker resources are explicitly bounded without weakening isolation", () => {
  const compose = read("compose.yaml");
  const worker = composeService(compose, "worker");

  assert.match(worker, /^    cpus: 2\.0$/m);
  assert.match(worker, /^    mem_limit: 2g$/m);
  assert.match(worker, /^    memswap_limit: 2g$/m);
  assert.match(worker, /pids_limit: 128/);
  assert.match(worker, /cap_drop:\n      - ALL/);
  assert.match(worker, /no-new-privileges:true/);
  assert.match(worker, /target: \/library\n        read_only: true/);
  assert.match(worker, /^    networks:\n      - folio$/m);
  assert.doesNotMatch(worker, /docker\.sock|privileged: true|network_mode: host/);
});

test("ingress IPAM declares the strict configurable IPv4 subnet and gateway", () => {
  const compose = read("compose.yaml");
  assert.match(compose, /ingress:\n    driver: bridge\n    ipam:\n      config:\n        - subnet: "\$\{FOLIO_PROXY_SUBNET:-10\.255\.240\.0\/24\}"\n          gateway: "\$\{FOLIO_PROXY_GATEWAY:-10\.255\.240\.1\}"/);
  assert.doesNotMatch(compose, /aux_addresses:/);
  assert.doesNotMatch(compose, /internal: true/);
});

test("Caddy is an opt-in hardened ingress with loopback-only host bindings", () => {
  const compose = read("compose.yaml");
  const caddy = composeService(compose, "caddy");
  assert.match(caddy, /^    profiles: \["ingress"\]$/m);
  assert.match(caddy, /user: "10001:10001"/);
  assert.match(caddy, /^    read_only: true$/m);
  assert.match(caddy, /cap_drop:\n      - ALL/);
  assert.match(caddy, /cap_add:\n      - NET_BIND_SERVICE/);
  assert.match(caddy, /no-new-privileges:true/);
  assert.match(caddy, /\/tmp:rw,noexec,nosuid,nodev,size=16m/);
  assert.match(caddy, /caddy-data:\/data/);
  assert.match(caddy, /caddy-config:\/config/);
  assert.match(caddy, /^      - "\$\{FOLIO_INGRESS_BIND:-127\.0\.0\.1\}:80:80"$/m);
  assert.match(caddy, /^      - "\$\{FOLIO_INGRESS_BIND:-127\.0\.0\.1\}:443:443"$/m);
  assert.doesNotMatch(caddy, /2019:2019|docker\.sock|\/library/);
  assert.match(caddy, /entrypoint: \["\/bin\/sh", "\/etc\/caddy\/entrypoint\.sh"\]/);
  assert.doesNotMatch(caddy, /^    command:/m);
  const entrypoint = read("caddy/entrypoint.sh");
  assert.match(entrypoint, /TRUST_PROXY.*FOLIO_PROXY_IP/);
  assert.match(entrypoint, /SESSION_COOKIE_SECURE=true/);
  assert.match(entrypoint, /exec caddy run --config \/etc\/caddy\/Caddyfile/);
  assert.match(caddy, /SESSION_COOKIE_SECURE/);
});

test("Caddyfile skips trust-store mutation, disables its admin API and proxies only to Folio", () => {
  const caddyfile = read("caddy/Caddyfile");
  assert.match(caddyfile, /skip_install_trust/);
  assert.match(caddyfile, /admin off/);
  assert.match(caddyfile, /reverse_proxy app:5057/);
  assert.doesNotMatch(caddyfile, /root\.key|docker\.sock/);
});


test("the maintenance target verifies pinned age release assets before including them", () => {
  const dockerfile = read("Dockerfile");
  const sigsumKeys = read("docker/age-sigsum-keys.pub");

  assert.match(dockerfile, /FROM --platform=\$BUILDPLATFORM golang:1\.27\.4-bookworm@sha256:4fa7c968ba93f1635670522dbb01a2c78150443e1385746924566079f36570ea AS age-verification/);
  assert.match(dockerfile, /go install sigsum\.org\/sigsum-go\/cmd\/sigsum-verify@v0\.13\.1/);
  assert.match(dockerfile, /sigsum-verify -k .* -P sigsum-generic-2025-1/);
  assert.match(dockerfile, /FROM mariadb:11\.4\.14@sha256:221c31c85c2243416cd7067326bc803694243bcf1d1edd3e655bee3e3124a476 AS maintenance/);
  assert.match(dockerfile, /COPY --from=age-verification \/out\/age \/usr\/local\/bin\/age/);
  assert.match(dockerfile, /COPY --from=age-verification \/out\/age-keygen \/usr\/local\/bin\/age-keygen/);
  assert.match(dockerfile, /COPY --from=age-verification \/out\/age-inspect \/usr\/local\/bin\/age-inspect/);
  assert.match(dockerfile, /age --version/);
  assert.match(dockerfile, /mariadb-dump --version/);

  for (const [name, digest] of [
    ["age-v1.4.0-linux-amd64.tar.gz", "63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd"],
    ["age-v1.4.0-linux-amd64.tar.gz.proof", "ceca6514c1e74e3e17de97e17736b0b1cfc59deab9a11bb9ac12ef4b2477f865"],
    ["age-v1.4.0-linux-arm64.tar.gz", "2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436"],
    ["age-v1.4.0-linux-arm64.tar.gz.proof", "a44288eeefa0fa2a03dcd2bab72ad44224964c9511aabbe02c56f64fce43df2e"],
  ]) {
    assert.ok(
      dockerfile.includes("ADD --checksum=sha256:" + digest + " https://github.com/FiloSottile/age/releases/download/v1.4.0/" + name),
      "pin the published SHA-256 for " + name,
    );
  }

  assert.match(sigsumKeys, /^ssh-ed25519 [A-Za-z0-9+/]+$/m);
  assert.equal(sigsumKeys.trim().split("\n").length, 2);
  assert.doesNotMatch(sigsumKeys, /PRIVATE KEY|AGE-SECRET-KEY/);

  const maintenanceStage = dockerfile.split("FROM mariadb:11.4.14@sha256:221c31c85c2243416cd7067326bc803694243bcf1d1edd3e655bee3e3124a476 AS maintenance")[1]?.split("\nFROM ")[0] ?? "";
  assert.doesNotMatch(maintenanceStage, /apt-get (?:update|install)/);
  const runtimeStage = dockerfile.slice(dockerfile.lastIndexOf("FROM node:26.14.0-bookworm-slim AS runtime"));
  assert.doesNotMatch(runtimeStage, /age-verification|age-keygen|AGE-SECRET-KEY/);
});

test("db-tools uses the opt-in, hardened maintenance build and receives no age identity", () => {
  const compose = read("compose.yaml");
  const dbTools = composeService(compose, "db-tools");

  assert.match(dbTools, /^    profiles: \["maintenance"\]$/m);
  assert.match(dbTools, /image: folio-maintenance:local/);
  assert.match(dbTools, /build:\n      context: \.\n      dockerfile: Dockerfile\n      target: maintenance/);
  assert.match(dbTools, /user: "\$\{FOLIO_BACKUP_UID:-1000\}:\$\{FOLIO_BACKUP_GID:-1000\}"/);
  assert.match(dbTools, /^    read_only: true$/m);
  assert.match(dbTools, /cap_drop:\n      - ALL/);
  assert.match(dbTools, /no-new-privileges:true/);
  assert.match(dbTools, /- db_root_password/);
  assert.doesNotMatch(dbTools, /age.*identity|AGE-SECRET-KEY|docker\.sock/);
});

test("Docker runtime smoke builds and executes the maintenance tools without starting the database", () => {
  const workflow = read(".github/workflows/runtime-smoke.yml");

  assert.match(workflow, /docker compose --profile maintenance build db-tools/);
  assert.match(workflow, /docker compose --profile maintenance run --rm --no-deps --entrypoint \/bin\/bash db-tools/);
  assert.match(workflow, /age-keygen --version/);
  assert.match(workflow, /mariadb-dump --version/);
});
function composeService(compose: string, name: string): string {
  const marker = `  ${name}:\n`;
  const start = compose.indexOf(marker);
  assert.notEqual(start, -1, `Compose service ${name} must exist`);
  const rest = compose.slice(start + marker.length);
  const boundaries = [rest.search(/^  [a-z][a-z0-9_-]*:\s*$/m), rest.search(/^[a-z][a-z0-9_-]*:\s*$/m)]
    .filter((index) => index >= 0)
    .sort((left, right) => left - right);
  return rest.slice(0, boundaries[0] ?? rest.length);
}


test("the age verification stage does not execute target-platform binaries", () => {
  const dockerfile = read("Dockerfile");
  const verificationStart = dockerfile.indexOf(" AS age-verification");
  const maintenanceStart = dockerfile.indexOf("\n# The maintenance target");
  const maintenanceStageStart = dockerfile.indexOf(" AS maintenance");
  const appStagesStart = dockerfile.indexOf("\n# Keep the app stages");
  const verificationStage = dockerfile.slice(verificationStart, maintenanceStart);
  const maintenanceStage = dockerfile.slice(maintenanceStageStart, appStagesStart);

  assert.equal(verificationStage.includes("/out/age --version"), false);
  assert.equal(verificationStage.includes("/out/age-keygen --version"), false);
  assert.ok(maintenanceStage.includes("age --version"));
  assert.ok(maintenanceStage.includes("age-keygen --version"));
});

test("Docker smoke cross-builds the ARM64 maintenance image with QEMU", () => {
  const workflow = read(".github/workflows/runtime-smoke.yml");
  const qemuSetup = workflow.indexOf(
    "docker/setup-qemu-action@99012661954931238ded8c8b007157a8430204e1",
  );
  const buildxSetup = workflow.indexOf(
    "docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069",
  );

  assert.ok(qemuSetup >= 0, "register the pinned QEMU action");
  assert.ok(buildxSetup > qemuSetup, "register QEMU before creating the Buildx builder");
  assert.ok(workflow.includes("docker buildx build --platform linux/arm64 --target maintenance"));
});

test("the opt-in backup manager has an isolated Node maintenance image and no app-side Docker privileges", () => {
  const dockerfile = read("Dockerfile");
  const managerStart = dockerfile.indexOf("FROM node:26.14.0-bookworm-slim AS backup-manager");
  const runtimeStart = dockerfile.indexOf("FROM node:26.14.0-bookworm-slim AS runtime");
  const runtimeStage = dockerfile.slice(runtimeStart);
  assert.ok(runtimeStage.includes("COPY --chown=node:node src/backups/ /app/src/backups/"));
  assert.ok(managerStart >= 0);
  assert.ok(runtimeStart > managerStart);
  const managerStage = dockerfile.slice(managerStart, runtimeStart);
  assert.ok(managerStage.includes("COPY --from=age-verification /out/age /usr/local/bin/age"));
  assert.ok(managerStage.includes("mariadb-client"));
  assert.ok(managerStage.includes("folio-db-maintenance"));
  assert.ok(managerStage.includes("folio-recovery-set"));
  assert.ok(managerStage.includes("COPY --chown=node:node src/backups/ /app/src/backups/"));
  assert.ok(managerStage.includes("COPY --chown=node:node scripts/backup-manager-server.ts /app/scripts/backup-manager-server.ts"));
  assert.ok(managerStage.includes('CMD ["node", "scripts/backup-manager-server.ts"]'));
  assert.ok(!managerStage.includes("age-identity"));
  assert.ok(!managerStage.includes("AGE-SECRET-KEY"));
  assert.ok(!managerStage.includes("docker.sock"));

  const compose = read("compose.backup-management.yaml");
  const manager = composeService(compose, "backup-manager");
  const app = composeService(compose, "app");
  assert.ok(manager.includes('profiles: ["backup-management"]'));
  assert.ok(manager.includes("MARIADB_ROOT_PASSWORD_FILE: /run/secrets/db_root_password"));
  assert.ok(manager.includes("FOLIO_AGE_RECIPIENTS_FILE: /run/secrets/age_recipients"));
  assert.ok(manager.includes("FOLIO_BACKUP_MANAGER_TOKEN_FILE: /run/secrets/backup_manager_token"));
  assert.ok(manager.includes("FOLIO_BACKUP_VERIFIER_TOKEN_FILE: /run/secrets/backup_verifier_token"));
  assert.ok(manager.includes("target: /backups"));
  assert.ok(manager.includes("read_only: true"));
  assert.ok(manager.includes("  folio: {}"));
  assert.ok(manager.includes("  backup-verification: {}"));
  assert.ok(!manager.includes("ports:"));
  assert.ok(!manager.includes("docker.sock"));
  assert.ok(!manager.includes("AGE_IDENTITY_FILE"));
  assert.ok(!manager.includes("age_identity"));
  assert.ok(!manager.includes("FOLIO_AGE_IDENTITY_FILE"));
  assert.ok(!manager.includes("target: /library"));
  assert.ok(!manager.includes("privileged: true"));
  assert.ok(!manager.includes("network_mode: host"));
  assert.ok(app.includes("BACKUP_MANAGER_URL: http://backup-manager:5058"));
  assert.ok(app.includes("BACKUP_MANAGER_TOKEN_FILE: /run/secrets/backup_manager_token"));
  assert.ok(!app.includes("backup_verifier_token"));
  assert.ok(!app.includes("db_root_password"));
  assert.ok(!app.includes("docker.sock"));
  assert.ok(!app.includes("/backups"));
});

test("backup manager subprocesses never inherit a private age identity", () => {
  const manager = read("scripts/backup-manager-server.ts");
  assert.ok(manager.includes("delete baseEnv.AGE_IDENTITY_FILE"));
  assert.ok(manager.includes("delete baseEnv.FOLIO_AGE_IDENTITY_FILE"));
  assert.ok(!manager.includes("AGE_IDENTITY_FILE:"));
});

test("Docker build context excludes backup payloads but includes backup-management source modules", () => {
  const patterns = read(".dockerignore").split(/\r?\n/);
  const broadBackupExclusion = patterns.lastIndexOf("**/backups");
  const sourceDirectoryException = patterns.lastIndexOf("!src/backups/");
  const sourceFilesException = patterns.lastIndexOf("!src/backups/**");
  assert.ok(broadBackupExclusion >= 0);
  assert.ok(sourceDirectoryException > broadBackupExclusion);
  assert.ok(sourceFilesException > sourceDirectoryException);
});
