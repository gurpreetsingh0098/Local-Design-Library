import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const design = read("DESIGN.md");
const settings = read("views/settings.html");
const panel = read("views/settings-panel.html");
const sourceManager = read("views/source-manager.html");
const index = read("views/index.html");
const login = read("views/login.html");

test("Settings is a single Libraries surface without a server destination", () => {
  assert.doesNotMatch(settings, /settings-section-nav|data-settings-section="server"|\/settings\/server/);
  assert.match(settings, /<h1>Settings<\/h1>/);
  assert.match(settings, /settings-panel\.html/);
  assert.doesNotMatch(settings, />\s*Server\s*</);
});

test("the Settings panel only renders the mounted image-library controls", () => {
  assert.doesNotMatch(panel, /settings-server-facts|server-restart|can_restart_server|hosting control panel|Start\.bat/);
  assert.match(panel, /Libraries/);
  assert.match(panel, /source-manager\.html/);
});

test("folder entry explains the Docker mount path and removes host browsing", () => {
  assert.match(sourceManager, /absolute path inside the mounted \/library directory/i);
  assert.match(sourceManager, /\/library\/design-references/);
  assert.doesNotMatch(sourceManager, /Browse this PC|data-browse-folder|sources\/browse|can_browse|hosted/);
});

test("Settings uses a content-first single-column layout without server or browse styles", () => {
  assert.match(css, /\.settings-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.doesNotMatch(css, /\.settings-section-nav|\.settings-section-link|\.settings-server-facts|\.server-restart-|\.server-status-dot/);
  assert.doesNotMatch(css, /\.source-browse-option|\.source-browse-icon|\.source-browse-copy|\.source-browse-status/);
  assert.match(css, /\.source-row-actions \.source-button/);
});

test("Settings design records the Libraries and Backup & Restore surfaces", () => {
  assert.match(design, /focused Settings content column with separate Libraries and Backup & Restore sections/);
  assert.match(design, /live Restore action remains unavailable until the no-Docker-socket restore-orchestration gate is accepted and verified/);
  assert.doesNotMatch(design, /two-destination switcher|Server presents Status|Start\.bat enables it|Windows tray companion/i);
  const appCssVersion = index.match(/\/static\/css\/app\.css\?v=([^"']+)/)?.[1] || "";
  assert.match(appCssVersion, /^\d{8}-\d+$/);
  assert.ok(login.includes("/static/css/app.css?v=" + appCssVersion));
});

test("Settings exposes a separate Backup & Restore section without changing the Libraries folder manager", () => {
  const panel = read("views/settings-panel.html");
  assert.match(panel, /Libraries/);
  assert.match(panel, /Backup &amp; Restore/);
  assert.match(panel, /source-manager.html/);
  assert.match(panel, /backup-settings.html/);
  assert.match(panel, /backup-history.html/);
  assert.match(panel, /backup-upload.html/);
});

test("Backup management mutations are authenticated, CSRF protected and do not expose restore or deletion routes", () => {
  const server = read("server.ts");
  assert.ok(server.includes("app.post('/settings/backups/schedule', requireCsrf"));
  assert.ok(server.includes("app.post('/settings/backups/manual', requireCsrf"));
  assert.ok(server.includes("readSecret('BACKUP_MANAGER_TOKEN')"));
  assert.ok(server.includes("new BackupManagementClient"));
  assert.ok(server.includes("parseIdempotencyKey"));
  assert.ok(!server.includes("app.post('/settings/backups/restore"));
  assert.ok(!server.includes("app.post('/settings/backups/delete"));
});
