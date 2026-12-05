import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoot = mkdtempSync(path.join(tmpdir(), "folio-compose-development-"));
const projectName = process.env.FOLIO_DEV_COMPOSE_PROJECT_NAME || ("folio-development-smoke-" + path.basename(tempRoot).replace(/^folio-compose-development-/, ""));
const libraryRoot = process.env.FOLIO_DEV_COMPOSE_LIBRARY || path.join(tempRoot, "library");
const backupsRoot = process.env.FOLIO_DEV_COMPOSE_BACKUPS || path.join(tempRoot, "backups");
const envFile = process.env.FOLIO_DEV_COMPOSE_ENV_FILE || path.join(tempRoot, ".env.development");
const composeBase = ["compose", "--project-name", projectName, "--env-file", envFile, "-f", "compose.yaml", "-f", "compose.development.yaml"];
const modifiedFiles = new Map<string, string | null>();
let projectStarted = false;

function command(
  commandName: string,
  args: string[],
  timeout = 120_000,
  streamOutput = false,
): string {
  const result = spawnSync(commandName, args, {
    cwd: root,
    encoding: "utf8",
    timeout,
    maxBuffer: 64 * 1024 * 1024,
    stdio: streamOutput ? "inherit" : "pipe",
    env: { ...process.env, BUILDKIT_PROGRESS: "plain" },
  });
  const stdout = typeof result.stdout === "string" ? result.stdout : "";
  const stderr = typeof result.stderr === "string" ? result.stderr : "";
  const capturedOutput = [stdout, stderr].filter(Boolean).join("\n");

  if (result.error) {
    throw new Error(
      commandName + " " + args.join(" ") + " could not complete: " + result.error.message +
        (capturedOutput ? "\nCaptured output:\n" + capturedOutput : ""),
    );
  }
  if (result.status !== 0) {
    throw new Error(
      commandName + " " + args.join(" ") + " failed (exit " + result.status + ").\n" + capturedOutput,
    );
  }
  return stdout;
}

function docker(args: string[], timeout?: number, streamOutput = false): string {
  return command("docker", args, timeout, streamOutput);
}

function compose(args: string[], timeout?: number, streamOutput = false): string {
  return docker([...composeBase, ...args], timeout, streamOutput);
}

function reportComposeDiagnostic(label: string, args: string[]): void {
  try {
    const output = compose(args, 30_000);
    console.error(label + "\n" + (output.trim() || "(no output)"));
  } catch (error) {
    console.error(label + " could not be collected:", error);
  }
}

function inspectService(service: string): Record<string, any> {
  const id = compose(["ps", "-q", service]).trim();
  assert.ok(id, "Expected running Compose service: " + service);
  return JSON.parse(docker(["inspect", id]))[0] as Record<string, any>;
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function envValue(name: string, value: string): string {
  return name + "=" + JSON.stringify(value);
}

async function waitFor(
  description: string,
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 45_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      if (await predicate()) return;
    } catch (error) {
      lastError = error;
    }
    await delay(300);
  }
  throw new Error("Timed out waiting for " + description + (lastError ? ": " + String(lastError) : ""));
}

async function waitForHttp(url: string, status: number): Promise<Response> {
  let response: Response | undefined;
  await waitFor(url + " to return HTTP " + status, async () => {
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      return response.status === status;
    } catch {
      return false;
    }
  }, 90_000);
  assert.ok(response);
  return response;
}

function replaceSource(relativePath: string, next: string): void {
  const absolutePath = path.join(root, relativePath);
  if (!modifiedFiles.has(absolutePath)) {
    modifiedFiles.set(absolutePath, existsSync(absolutePath) ? readFileSync(absolutePath, "utf8") : null);
  }
  writeFileSync(absolutePath, next, "utf8");
}

function restoreSources(): void {
  for (const [file, original] of modifiedFiles) {
    if (original === null) rmSync(file, { force: true });
    else writeFileSync(file, original, "utf8");
  }
}

function requestCookie(response: Response): string {
  return response.headers.getSetCookie().map((header) => header.split(";", 1)[0]).join("; ");
}

function checkContainerSecurity(container: Record<string, any>, label: string): void {
  assert.equal(container.Config.User, "node", label + " must run as node");
  assert.equal(container.HostConfig.ReadonlyRootfs, true, label + " must have a read-only rootfs");
  assert.equal(container.HostConfig.Privileged, false, label + " must not be privileged");
  assert.ok(container.HostConfig.CapDrop?.includes("ALL"), label + " must drop all capabilities");
  assert.ok(
    container.HostConfig.SecurityOpt?.some((option: string) => option.includes("no-new-privileges:true")),
    label + " must enable no-new-privileges",
  );
  assert.equal(
    container.Mounts.some((mount: Record<string, any>) => mount.Destination === "/var/run/docker.sock"),
    false,
    label + " must not mount the Docker socket",
  );
  assert.equal(
    container.Mounts.some((mount: Record<string, any>) => mount.Destination === "/app" || mount.Destination === "/app/.env"),
    false,
    label + " must not mount the whole checkout or .env",
  );
}

async function main(): Promise<void> {
  mkdirSync(libraryRoot, { recursive: true });
  mkdirSync(backupsRoot, { recursive: true });
  const libraryFixture = path.join(libraryRoot, "compose-development-smoke.svg");
  if (!existsSync(libraryFixture)) {
    writeFileSync(
      libraryFixture,
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="#e24b30"/></svg>',
    );
  }
  const libraryHash = sha256(libraryFixture);
  const port = process.env.FOLIO_DEV_COMPOSE_PORT || "57557";
  const environment = [
    envValue("FOLIO_LIBRARY_PATH", libraryRoot),
    envValue("FOLIO_PORT", port),
    envValue("FOLIO_BACKUP_PATH", backupsRoot),
    envValue("FOLIO_BACKUP_UID", "1000"),
    envValue("FOLIO_BACKUP_GID", "1000"),
    envValue("DB_NAME", "folio_development_smoke"),
    envValue("DB_USER", "folio_smoke"),
    envValue("DB_PASSWORD", "development-smoke-database-password"),
    envValue("MARIADB_ROOT_PASSWORD", "development-smoke-root-password"),
    envValue("AUTH_PASSWORD", "development-smoke-login-password"),
    envValue("SESSION_SECRET", "development-smoke-session-secret-0123456789abcdef0123456789abcdef"),
    envValue("SCAN_BATCH_SIZE", "25"),
  ].join("\n");
  try {
    writeFileSync(envFile, environment + "\n", { encoding: "utf8", flag: "wx" });
    const baseConfig = JSON.parse(
      command("docker", ["compose", "--project-name", projectName, "--env-file", envFile, "-f", "compose.yaml", "config", "--format", "json"]),
    ) as Record<string, any>;
    assert.deepEqual(
      Object.keys(baseConfig.services).sort(),
      ["app", "db", "worker"],
      "The production Compose file must not gain development-only services",
    );
    assert.equal(baseConfig.services.app.ports[0].host_ip, "127.0.0.1");
    assert.equal(baseConfig.services.db.ports?.length || 0, 0);
    assert.equal(baseConfig.services.worker.ports?.length || 0, 0);

    const effective = JSON.parse(compose(["config", "--format", "json"])) as Record<string, any>;
    assert.ok(effective.services["client-builder"]);
    assert.ok(effective.services["ui-builder"]);
    assert.equal(effective.services.app.build.target, "development");
    assert.equal(effective.services.app.image, "folio:development");
    assert.equal(effective.services.worker.image, "folio:development");
    assert.equal(effective.services.app.ports[0].host_ip, "127.0.0.1");
    assert.equal(effective.services.db.ports?.length || 0, 0);
    assert.equal(effective.services.worker.ports?.length || 0, 0);
    assert.equal(effective.services["client-builder"].network_mode, "none");
    assert.equal(effective.services["ui-builder"].network_mode, "none");

    for (const volumeName of [
      "folio-development-db-data",
      "folio-development-app-data",
      "folio-development-static",
      "folio-development-node-modules",
    ]) {
      assert.ok(
        effective.volumes[volumeName]?.name?.startsWith(projectName + "_"),
        "Expected " + volumeName + " to be scoped to Compose project " + projectName,
      );
    }

    projectStarted = true;
    console.info("Building the isolated folio:development image once for all development services...");
    compose(["build", "--progress", "plain", "app"], 600_000, true);
    console.info("Starting the isolated development Compose project from the completed image...");
    compose(["up", "--detach", "--no-build"], 120_000, true);

    const healthUrl = "http://127.0.0.1:" + port + "/health";
    await waitForHttp(healthUrl, 200);
    const loginUrl = "http://127.0.0.1:" + port + "/login";
    const login = await waitForHttp(loginUrl, 200);
    const loginHtml = await login.text();
    assert.match(loginHtml, /type="password"/i);
    const csrfToken = loginHtml.match(/name="_csrf" value="([a-f0-9]{64})"/i)?.[1];
    assert.ok(csrfToken, "Development sign-in must render a session-bound CSRF token");
    const loginCookie = requestCookie(login);
    assert.match(loginCookie, /ldl_session=/i, "Development sign-in must issue its session cookie");
    const loginResponse = await fetch(loginUrl, {
      method: "POST",
      headers: {
        cookie: loginCookie,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        _csrf: csrfToken,
        password: "development-smoke-login-password",
      }),
      redirect: "manual",
    });
    assert.equal(loginResponse.status, 302, "CSRF-protected sign-in should redirect after valid credentials");
    const authenticated = await fetch("http://127.0.0.1:" + port + "/", {
      headers: { cookie: requestCookie(loginResponse) },
      redirect: "manual",
    });
    assert.equal(authenticated.status, 200, "An authenticated development session should reach the library");

    const app = inspectService("app");
    const worker = inspectService("worker");
    const clientBuilder = inspectService("client-builder");
    const uiBuilder = inspectService("ui-builder");
    for (const pair of [
      ["app", app],
      ["worker", worker],
      ["client-builder", clientBuilder],
      ["ui-builder", uiBuilder],
    ] as const) {
      checkContainerSecurity(pair[1], pair[0]);
    }

    assert.equal(
      app.Mounts.find((mount: Record<string, any>) => mount.Destination === "/library")?.RW,
      false,
      "App image-library mount must be read-only",
    );
    assert.equal(
      worker.Mounts.find((mount: Record<string, any>) => mount.Destination === "/library")?.RW,
      false,
      "Worker image-library mount must be read-only",
    );
    assert.ok(
      app.Mounts.some((mount: Record<string, any>) => mount.Destination === "/app/static" && !mount.RW),
      "App must share generated assets read-only",
    );
    assert.ok(
      clientBuilder.Mounts.some((mount: Record<string, any>) => mount.Destination === "/app/static" && mount.RW),
      "Client builder must write to the isolated static volume",
    );
    assert.ok(
      uiBuilder.Mounts.some((mount: Record<string, any>) => mount.Destination === "/app/static" && mount.RW),
      "UI builder must write to the isolated static volume",
    );
    assert.equal(clientBuilder.HostConfig.NetworkMode, "none");
    assert.equal(uiBuilder.HostConfig.NetworkMode, "none");

    const appBindings = app.HostConfig.PortBindings?.["5057/tcp"] || [];
    assert.equal(appBindings.length, 1);
    assert.equal(appBindings[0].HostIp, "127.0.0.1");
    for (const pair of [["db", inspectService("db")], ["worker", worker]] as const) {
      const ports = pair[1].HostConfig.PortBindings || {};
      assert.equal(Object.values(ports).flat().length, 0, pair[0] + " must not publish a host port");
    }

    const hostStaticFiles = ["static/js/app.js", "static/ui/app.js", "static/ui/app.css"]
      .filter((file) => existsSync(path.join(root, file)));
    const hostStaticHashes = new Map(hostStaticFiles.map((file) => [file, sha256(path.join(root, file))]));

    const clientProbe = path.join(root, "client", "app.ts");
    const clientOutput = "/app/static/js/app.js";
    const clientSource = readFileSync(clientProbe, "utf8");
    replaceSource(
      path.relative(root, clientProbe),
      clientSource + "\n// FOLIO_COMPOSE_CLIENT_WATCH_PROBE: CLIENT_WATCH_FIRST\n",
    );
    const clientSourceInBuilder = docker([
      ...composeBase,
      "exec",
      "-T",
      "client-builder",
      "sh",
      "-lc",
      "tail -n 6 /app/client/app.ts",
    ]);
    assert.match(
      clientSourceInBuilder,
      /FOLIO_COMPOSE_CLIENT_WATCH_PROBE: CLIENT_WATCH_FIRST/,
      "The client-builder bind mount must reflect host source edits before compilation",
    );
    await waitFor("client TypeScript watcher to rebuild an existing source file", () =>
      docker([...composeBase, "exec", "-T", "client-builder", "cat", clientOutput]).includes("CLIENT_WATCH_FIRST"),
    );
    writeFileSync(
      clientProbe,
      clientSource + "\n// FOLIO_COMPOSE_CLIENT_WATCH_PROBE: CLIENT_WATCH_SECOND\n",
      "utf8",
    );
    await waitFor("client TypeScript watcher to emit an updated output", () =>
      docker([...composeBase, "exec", "-T", "client-builder", "cat", clientOutput]).includes("CLIENT_WATCH_SECOND"),
    );

    const uiCssPath = path.join(root, "ui", "src", "index.css");
    const originalCss = readFileSync(uiCssPath, "utf8");
    replaceSource(
      path.relative(root, uiCssPath),
      originalCss + "\n:root { --folio-compose-watch-probe: 137; }\n",
    );
    const readBuiltCss = (): string =>
      docker([...composeBase, "exec", "-T", "ui-builder", "cat", "/app/static/ui/app.css"]);
    await waitFor("Vite watcher to emit the initial CSS sentinel", () =>
      readBuiltCss().includes("--folio-compose-watch-probe:137"),
    );
    writeFileSync(uiCssPath, originalCss + "\n:root { --folio-compose-watch-probe: 138; }\n", "utf8");
    await waitFor("Vite watcher to emit the updated CSS sentinel", () =>
      readBuiltCss().includes("--folio-compose-watch-probe:138"),
    );

    const serverSourcePath = path.join(root, "src", "security", "session.ts");
    const serverSource = readFileSync(serverSourcePath, "utf8");
    replaceSource(path.relative(root, serverSourcePath), serverSource + "\n// FOLIO_COMPOSE_SERVER_WATCH_PROBE\n");
    await waitFor("Node watch to restart the app after an imported TypeScript edit", () =>
      compose(["logs", "--no-color", "app"]).includes("Restarting"),
    );
    await waitForHttp(healthUrl, 200);

    const loginTemplatePath = path.join(root, "views", "login.html");
    const loginTemplate = readFileSync(loginTemplatePath, "utf8");
    const templateMarker = "FOLIO_COMPOSE_TEMPLATE_NO_CACHE_PROBE";
    replaceSource(path.relative(root, loginTemplatePath), loginTemplate + "\n<!-- " + templateMarker + " -->\n");
    const refreshedLogin = await (await fetch("http://127.0.0.1:" + port + "/login")).text();
    assert.ok(refreshedLogin.includes(templateMarker), "Nunjucks must reload edited templates in development");

    assert.equal(sha256(libraryFixture), libraryHash, "The original image-library fixture must remain unchanged");
    for (const pair of hostStaticHashes) {
      assert.equal(sha256(path.join(root, pair[0])), pair[1], "Host generated asset changed unexpectedly: " + pair[0]);
    }
    console.log("Development Compose smoke passed: base config, isolated project, container controls, source watchers, Nunjucks reload and synthetic-library immutability.");
  } catch (error) {
    if (projectStarted) {
      reportComposeDiagnostic(
        "Development Compose service state before cleanup:",
        ["ps", "--all"],
      );
      for (const service of ["db", "app", "worker", "client-builder", "ui-builder"]) {
        reportComposeDiagnostic(
          "Development Compose logs for " + service + " before cleanup:",
          ["logs", "--no-color", "--tail", "120", service],
        );
      }
    }
    throw error;
  } finally {
    restoreSources();
    if (projectStarted) {
      try {
        compose(["down", "--volumes", "--remove-orphans"], 120_000);
      } catch (error) {
        console.error("Development Compose cleanup failed; the workflow's always-run cleanup will retry.", error);
      }
    }
    // The caller owns any FOLIO_DEV_COMPOSE_* paths; only remove this harness's private temp root.
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

await main();
