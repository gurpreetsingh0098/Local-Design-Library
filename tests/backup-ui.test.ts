import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nunjucks from "nunjucks";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const environment = new nunjucks.Environment(undefined, { autoescape: true });
const render = (file: string, context: Record<string, unknown>) =>
  environment.renderString(read("views/" + file), context);

const baseBackup = {
  id: "4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31",
  createdAtLabel: "9 Dec 2026, 10:15",
  originLabel: "Manual",
  type: "recovery-set",
  typeLabel: "Folio recovery set",
  sizeLabel: "2.4 GB",
  folioVersion: "0.1.0",
  databaseVersion: "11.4.14-MariaDB",
  schemaVersion: "20261208",
  status: "verified",
  statusLabel: "Verified",
  integrityState: "verified",
  integrityLabel: "Integrity verified",
  restoreTest: {
    status: "not-tested",
    statusLabel: "Not tested",
    lastTestedAtLabel: "",
    failureLabel: "",
  },
  sourceProvenance: "unverified-import",
  sourceProvenanceLabel: "Source not authenticated",
  compatibility: {
    state: "compatible",
    stateLabel: "Compatible",
    warnings: [],
  },
  components: [
    { kind: "database", label: "Database", sizeLabel: "1.8 GB", required: true },
    { kind: "runtime-secrets", label: "Runtime secrets", sizeLabel: "12 KB", required: true },
    { kind: "caddy-data", label: "Caddy data", sizeLabel: "640 MB", required: false },
  ],
};

test("schedule partial makes manager unavailability recoverable without blocking Libraries", () => {
  const html = render("backup-settings.html", {
    managerAvailable: false,
    managerMessage: "The backup manager is unavailable.",
    schedule: null,
    retention: { enabled: false },
  });

  assert.match(html, /Automatic backups/);
  assert.match(html, /role="status"/);
  assert.match(html, /backup manager is unavailable/i);
  assert.match(html, /retention policy details are unavailable/i);
  assert.doesNotMatch(html, /Maximum backup sets|30 days|100 GB|Retention impact preview/);
  assert.match(html, /Libraries settings remain available/i);
  assert.doesNotMatch(html, /<form\b|name="intervalHours"|name="timeZone"/i);
});

test("schedule and retention remain unavailable when the backup manager is offline", () => {
  const html = render("backup-settings.html", {
    managerAvailable: false,
    managerMessage: "The backup manager is unavailable.",
    schedule: {
      enabled: true,
      intervalHours: 24,
      timeZone: "Asia/Kolkata",
      scope: "recovery-set",
    },
    retention: {
      enabled: true,
      maxBackupSets: 8,
      maxAgeDays: 30,
      maxBytesLabel: "100 GB",
    },
    retentionPreview: {
      eligibleCount: 1,
      protectedCount: 1,
      estimatedReclaimedLabel: "512 MB",
    },
  });

  assert.equal((html.match(/data-state="unknown">Unavailable/g) ?? []).length, 2);
  assert.doesNotMatch(html, /data-state="disabled">Off|data-state="enabled">On/);
  assert.match(html, /backup manager is unavailable/i);
  assert.match(html, /retention policy details are unavailable/i);
  assert.doesNotMatch(html, /Maximum backup sets|30 days|100 GB|Retention impact preview/);
  assert.doesNotMatch(html, /<form\b/);
});

test("schedule partial explicitly shows disabled scheduling and disabled-by-default retention", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: { enabled: false },
    retention: { enabled: false },
  });

  assert.match(html, /Automatic backups are off/i);
  assert.match(html, /No schedule is configured/i);
  assert.match(html, /Automatic pruning is off/i);
  assert.doesNotMatch(html, /24 hours|1 day|daily|weekly/i,
    "the view must not invent a schedule interval");
  assert.doesNotMatch(html, /<form\b/,
    "unwired view-only state must not imply a working management route");
});

test("retention preview is shown before policy is enabled and never deletes", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: { enabled: false },
    retention: { enabled: false },
    retentionPreview: {
      eligibleCount: 2,
      protectedCount: 1,
      estimatedReclaimedLabel: "1.2 GB",
      protectedEntries: [{ label: "Last complete recovery point", reason: "Only known-good copy" }],
    },
  });

  assert.match(html, /Retention impact preview/);
  assert.match(html, /Eligible for pruning/);
  assert.match(html, /Last complete recovery point/);
  assert.match(html, /Only known-good copy/);
  assert.match(html, /Preview only/);
  assert.doesNotMatch(html, /<button[^>]*>\\s*Prune|<button[^>]*>\\s*Delete/i);
});

test("schedule partial renders explicit current schedule and retention values", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: {
      enabled: true,
      intervalHours: 24,
      timeZone: "Asia/Kolkata",
      scope: "recovery-set",
      lastSuccessAtLabel: "8 Dec 2026, 21:15",
      nextDueAtLabel: "9 Dec 2026, 21:15",
    },
    retention: {
      enabled: true,
      maxBackupSets: 8,
      maxAgeDays: 30,
      maxBytesLabel: "100 GB",
    },
  });

  assert.match(html, /data-state="enabled">On/);
  assert.match(html, /Every 24 hours/i);
  assert.match(html, /Asia\/Kolkata/);
  assert.match(html, /Folio recovery set/i);
  assert.match(html, /8 Dec 2026, 21:15/);
  assert.match(html, /9 Dec 2026, 21:15/);
  assert.match(html, /Maximum backup sets<\/dt>\s*<dd>8 backup sets/i);
  assert.match(html, /30 days/i);
  assert.match(html, /100 GB/);
});

test("schedule edit form only appears when an explicit route is supplied and has native labels", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: {
      enabled: false,
      intervalHours: null,
      timeZone: "",
      scope: "",
    },
    retention: { enabled: false },
    scheduleAction: "/settings/backup/schedule",
    csrfToken: "csrf-token-value",
  });

  assert.match(html, /<form[^>]+action="\/settings\/backup\/schedule"/);
  assert.match(html, /name="_csrf"/);
  assert.match(html, /for="backup-schedule-interval"/);
  assert.match(html, /for="backup-schedule-time-zone"/);
  assert.match(html, /<fieldset[^>]*>/);
  assert.match(html, /<legend>Backup scope<\/legend>/);
  assert.match(html, /name="scope"[^>]+value="database"/);
  assert.match(html, /name="scope"[^>]+value="recovery-set"/);
  assert.match(html, /whole number from 1 to 720 hours/i);
  assert.match(html, /Save schedule/i);

  const withoutCsrf = render("backup-settings.html", {
    managerAvailable: true,
    schedule: { enabled: false },
    retention: { enabled: false },
    scheduleAction: "/settings/backup/schedule",
  });
  assert.doesNotMatch(withoutCsrf, /<form\\b/);
});

test("history partial provides an honest manager-unavailable and empty state", () => {
  const unavailable = render("backup-history.html", {
    managerAvailable: false,
    managerMessage: "Backup discovery is temporarily unavailable.",
    backups: [],
  });
  const empty = render("backup-history.html", {
    managerAvailable: true,
    backups: [],
  });

  assert.match(unavailable, /role="status"/);
  assert.match(unavailable, /temporarily unavailable/i);
  assert.match(empty, /No recovery points yet/i);
  assert.match(empty, /Create a backup/i);
});

test("history keeps status, integrity, restore-test and provenance separate", () => {
  const html = render("backup-history.html", {
    managerAvailable: true,
    backups: [
      { ...baseBackup, status: "queued", statusLabel: "Queued" },
      {
        ...baseBackup,
        id: "5c2bde93-0b3d-4c77-9aab-9f3a8c3f5e32",
        status: "running",
        statusLabel: "Running",
        job: {
          state: "running",
          phase: "Encrypting runtime secrets",
          progress: { kind: "indeterminate", phase: "Encrypting runtime secrets" },
        },
      },
      {
        ...baseBackup,
        id: "6c2bde93-0b3d-4c77-9aab-9f3a8c3f5e33",
        status: "verifying",
        statusLabel: "Verifying",
        job: {
          state: "verifying",
          phase: "Checking component checksums",
          progress: {
            kind: "determinate",
            phase: "Checking component checksums",
            completedUnits: 40,
            totalUnits: 100,
            percentage: 40,
          },
        },
      },
      {
        ...baseBackup,
        id: "7c2bde93-0b3d-4c77-9aab-9f3a8c3f5e34",
        status: "failed",
        statusLabel: "Failed",
      },
      {
        ...baseBackup,
        id: "8c2bde93-0b3d-4c77-9aab-9f3a8c3f5e35",
        status: "incompatible",
        statusLabel: "Incompatible",
      },
    ],
  });

  assert.match(html, /Queued/);
  assert.match(html, /Running/);
  assert.match(html, /Verifying/);
  assert.match(html, /Failed/);
  assert.match(html, /Incompatible/);
  assert.match(html, /Integrity verified/);
  assert.match(html, /Not tested/);
  assert.match(html, /Source not authenticated/);
  assert.match(html, /Encrypting runtime secrets/);
  assert.match(html, /<progress[^>]*>/);
  assert.match(html, /max="100" value="40"/);
  assert.match(html, /40%/);
  assert.doesNotMatch(html, /<button[^>]*>\s*Restore\s*<\/button>/i);
});

test("history does not invent a numeric percentage for indeterminate jobs", () => {
  const html = render("backup-history.html", {
    managerAvailable: true,
    backups: [{
      ...baseBackup,
      status: "running",
      statusLabel: "Running",
      job: {
        state: "running",
        phase: "Creating encrypted archive",
        progress: { kind: "indeterminate", phase: "Creating encrypted archive" },
      },
    }],
  });
  const progress = html.match(/<progress[^>]*>/i)?.[0] || "";

  assert.match(progress, /<progress/);
  assert.doesNotMatch(progress, /\bvalue=/i);
  assert.match(html, /Creating encrypted archive/);
});

test("details partial explains integrity, provenance and restore-test evidence independently", () => {
  const html = render("backup-details.html", {
    managerAvailable: true,
    backup: {
      ...baseBackup,
      restoreTest: {
        status: "failed",
        statusLabel: "Failed",
        lastTestedAtLabel: "8 Dec 2026, 18:00",
        failureLabel: "Disposable restore failed",
      },
      compatibility: {
        state: "warning",
        stateLabel: "Compatibility warning",
        warnings: ["The source database version is newer than this installation."],
      },
    },
  });

  assert.match(html, /Backup details/);
  assert.match(html, /Integrity verified/);
  assert.match(html, /Source not authenticated/);
  assert.match(html, /Restore test/i);
  assert.match(html, /Failed/);
  assert.match(html, /8 Dec 2026, 18:00/);
  assert.match(html, /Disposable restore failed/);
  assert.match(html, /Compatibility warning/);
  assert.match(html, /newer than this installation/);
  assert.match(html, /Database/);
  assert.match(html, /Runtime secrets/);
  assert.match(html, /Caddy data/);
  assert.doesNotMatch(html, /<button[^>]*>\s*Restore\s*<\/button>/i);
});

test("details partial labels an unsigned imported package as unauthenticated", () => {
  const html = render("backup-details.html", {
    managerAvailable: true,
    backup: { ...baseBackup, sourceProvenance: "unverified-import" },
  });

  assert.match(html, /Source not authenticated/);
  assert.match(html, /integrity verification does not authenticate/i);
});

test("upload partial makes the staging-only boundary explicit", () => {
  const html = render("backup-upload.html", {
    managerAvailable: true,
    upload: {
      fileName: "folio-recovery-20261209.folio-backup",
      sizeLabel: "2.4 GB",
      state: "staged",
      stateLabel: "Staged",
      message: "Package received in private staging.",
      summary: baseBackup,
    },
  });

  assert.match(html, /Upload and validate/i);
  assert.match(html, /Staged — not restored/);
  assert.match(html, /private staging/i);
  assert.match(html, /folio-recovery-20261209\.folio-backup/);
  assert.match(html, /Upload does not restore or replace live data/i);
  assert.doesNotMatch(html, /<button[^>]*>\s*Restore\s*<\/button>/i);
});

test("upload validation states remain distinct and manager outage is recoverable", () => {
  const states = ["validating", "validated", "rejected"];
  for (const state of states) {
    const html = render("backup-upload.html", {
      managerAvailable: true,
      upload: {
        fileName: "folio-recovery.folio-backup",
        sizeLabel: "2 MB",
        state,
        stateLabel: state,
        message: "Validation message.",
        summary: state === "validated" ? baseBackup : null,
      },
    });
    assert.match(html, new RegExp(state, "i"));
    assert.match(html, /Staged — not restored/);
  }

  const unavailable = render("backup-upload.html", {
    managerAvailable: false,
    managerMessage: "The staging service is unavailable.",
    upload: null,
  });
  assert.match(unavailable, /role="status"/);
  assert.match(unavailable, /staging service is unavailable/i);
  assert.doesNotMatch(unavailable, /<input\b[^>]*type="file"/i);
});

test("upload selector stays inactive until a staging route is provided", () => {
  const unconfigured = render("backup-upload.html", {
    managerAvailable: true,
    upload: null,
  });
  const configured = render("backup-upload.html", {
    managerAvailable: true,
    upload: null,
    uploadAction: "/settings/backup/upload",
    csrfToken: "csrf-token-value",
  });

  assert.doesNotMatch(unconfigured, /<input\b[^>]*type="file"/i);
  assert.match(unconfigured, /Package staging is not connected yet/i);
  assert.match(configured, /<form[^>]+action="\/settings\/backup\/upload"/);
  assert.match(configured, /type="file"/);
  assert.match(configured, /name="backupBundle"/);
  assert.match(configured, /accept="\.folio-backup,application\/vnd\.folio\.backup"/);
  assert.match(configured, /Stage package for validation/i);
  assert.match(configured, /name="_csrf"/);

  const withoutCsrf = render("backup-upload.html", {
    managerAvailable: true,
    upload: null,
    uploadAction: "/settings/backup/upload",
  });
  assert.doesNotMatch(withoutCsrf, /<form\b|type="file"/);
});

test("isolated stylesheet stays within the Backup & Restore namespace and respects themes and reduced motion", () => {
  const css = read("static/css/backup-settings.css");

  assert.match(css, /\.backup-section\s*\{/);
  assert.doesNotMatch(css, /(?:^|,)\s*(?:body|html|:root|input|button)\b/m);
  assert.match(css, /@media \(max-width:/);
  assert.match(css, /@media \(pointer: coarse\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /var\(--surface\)/);
  assert.match(css, /var\(--ink\)/);
  assert.match(css, /var\(--line\)/);
});

test("Settings integrates a manual database-only backup form with CSRF and idempotency", () => {
  const html = render("backup-history.html", {
    managerAvailable: true,
    backups: [],
    manualAction: "/settings/backups/manual",
    csrfToken: "csrf-value",
    manualIdempotencyKey: "request-key-20261210-000001",
  });
  assert.ok(html.includes('action="/settings/backups/manual"'));
  assert.ok(html.includes('name="_csrf" value="csrf-value"'));
  assert.ok(html.includes('name="idempotencyKey" value="request-key-20261210-000001"'));
  assert.ok(html.includes('Create database backup'));
  assert.ok(html.includes('Integrity remains unverified'));
});

test("schedule editor can be explicitly enabled or disabled without offering unsupported recovery-set scope", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: {
      enabled: true,
      intervalHours: 24,
      timeZone: "Asia/Kolkata",
      scope: "database",
    },
    retention: { enabled: false },
    scheduleAction: "/settings/backups/schedule",
    csrfToken: "csrf-value",
  });
  assert.ok(html.includes('name="enabled" value="true" checked'));
  assert.ok(html.includes('name="scope" value="database" required checked'));
  assert.ok(html.includes('name="scope" value="recovery-set" disabled'));
  assert.ok(html.includes('Not yet schedulable'));
  assert.ok(html.includes('name="_csrf" value="csrf-value"'));
  assert.ok(!html.includes('name="scope" value="recovery-set" checked'));
});

test("Backup & Restore is a separate Settings section and loads its focused stylesheet only on Settings pages", () => {
  const panel = read("views/settings-panel.html");
  const index = read("views/index.html");
  assert.ok(panel.includes('aria-labelledby="backup-settings-panel-heading"'));
  assert.ok(panel.includes('<h2 id="backup-settings-panel-heading">Backup &amp; Restore</h2>'));
  assert.ok(panel.includes('backup-settings.html'));
  assert.ok(panel.includes('backup-history.html'));
  assert.ok(index.includes('{% if settings_page %}'));
  assert.ok(index.includes('backup-settings.css?v=20261210-1'));
});

test("backup history displays durable job activity without inventing progress percentages", () => {
  const html = render("backup-history.html", {
    managerAvailable: true,
    backups: [],
    jobs: [{
      id: "4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31",
      state: "running",
      stateLabel: "Running",
      phase: "Creating encrypted database archive",
      message: "",
      originLabel: "Manual",
      createdAtLabel: "10 Dec 2026, 13:30",
      finishedAtLabel: "",
    }],
  });
  assert.ok(html.includes("Recent backup activity"));
  assert.ok(html.includes("Creating encrypted database archive"));
  assert.ok(html.includes("Running"));
  assert.ok(html.includes("Job status is saved outside the database and remains available after a page reload."));
  const progress = html.match(/<progress[^>]*>/i)?.[0] ?? "";
  assert.ok(!progress.includes("value="));
});

test("backup history refreshes active jobs and publishes only requested, recent notifications", () => {
  const serverSource = read("server.ts");
  const active = render("backup-history.html", {
    managerAvailable: true,
    hasActiveBackupJobs: true,
    historyPollInterval: "2s",
    backups: [],
    jobs: [{
      id: "4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31",
      state: "running",
      stateLabel: "Running",
      phase: "Creating encrypted database archive",
      message: "",
      originLabel: "Manual",
      createdAtLabel: "10 Dec 2026, 13:30",
      finishedAtLabel: "",
      showNotification: true,
      notificationLevel: "progress",
      notificationMessage: "Creating encrypted database archive.",
      notificationCreatedAt: 1796909400000,
    }],
  });

  assert.ok(serverSource.includes("app.get('/settings/backups/history'"));
  assert.ok(serverSource.includes("backupSettingsContext(undefined, true)"));
  assert.ok(serverSource.includes("render('backup-history.html'"));
  assert.ok(active.includes('id="backup-history"'));
  assert.ok(active.includes('hx-get="/settings/backups/history"'));
  assert.ok(active.includes('hx-trigger="every 2s"'));
  assert.ok(active.includes('data-notification-source'));
  assert.ok(active.includes('data-notification-id="backup-job:4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31"'));
  assert.ok(active.includes('data-notification-level="progress"'));
  assert.ok(active.includes('Creating encrypted database archive.'));
  assert.ok(active.includes('data-notification-created="1796909400000"'));

  const completed = render("backup-history.html", {
    managerAvailable: true,
    hasActiveBackupJobs: false,
    historyPollInterval: "30s",
    backups: [],
    jobs: [{
      id: "4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31",
      state: "completed",
      stateLabel: "Completed",
      phase: "Database package created",
      message: "",
      originLabel: "Manual",
      createdAtLabel: "10 Dec 2026, 13:30",
      finishedAtLabel: "10 Dec 2026, 13:34",
      showNotification: true,
      notificationLevel: "success",
      notificationMessage: "Database package created. Integrity remains unverified.",
      notificationCreatedAt: 1796909400000,
    }],
  });
  assert.ok(completed.includes('hx-trigger="every 30s"'));
  assert.ok(completed.includes('data-notification-level="success"'));
  assert.ok(completed.includes('Database package created. Integrity remains unverified.'));

  const historical = render("backup-history.html", {
    managerAvailable: true,
    hasActiveBackupJobs: false,
    backups: [],
    jobs: [{
      id: "5c2bde93-0b3d-4c77-9aab-9f3a8c3f5e32",
      state: "completed",
      stateLabel: "Completed",
      phase: "Database package created",
      message: "",
      originLabel: "Manual",
      createdAtLabel: "10 Dec 2026, 13:30",
      finishedAtLabel: "10 Dec 2026, 13:34",
      showNotification: false,
      notificationLevel: "success",
      notificationMessage: "Database package created. Integrity remains unverified.",
      notificationCreatedAt: 1796909400000,
    }],
  });
  assert.ok(!historical.includes('data-notification-source'));

  const idle = render("backup-history.html", {
    managerAvailable: true,
    hasActiveBackupJobs: false,
    backups: [],
    jobs: [],
  });
  assert.ok(!idle.includes('hx-get="/settings/backups/history"'));
});

test("backup history briefly polls after a recently finished job even when scheduling is off", () => {
  const serverSource = read("server.ts");
  assert.ok(serverSource.includes("hasRecentFinishedBackupJobs"));
  assert.ok(serverSource.includes("hasRecentFinishedBackupJobs ? '2s'"));

  const completed = render("backup-history.html", {
    managerAvailable: true,
    hasActiveBackupJobs: false,
    historyPollInterval: "2s",
    backups: [],
    jobs: [{
      id: "4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31",
      state: "completed",
      stateLabel: "Completed",
      phase: "Database package created",
      message: "",
      originLabel: "Manual",
      createdAtLabel: "11 Dec 2026, 07:00",
      finishedAtLabel: "11 Dec 2026, 07:00",
      showNotification: true,
      notificationLevel: "success",
      notificationMessage: "Database package created. Integrity remains unverified.",
      notificationCreatedAt: 1797058800000,
    }],
  });
  assert.ok(completed.includes('hx-get="/settings/backups/history"'));
  assert.ok(completed.includes('hx-trigger="every 2s"'));
  assert.ok(completed.includes('data-notification-id="backup-job:4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31"'));
});

test("backup schedule describes unverified package creation without implying integrity verification", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: {
      enabled: true,
      intervalHours: 24,
      timeZone: "Asia/Kolkata",
      scope: "database",
      lastSuccessAtLabel: "10 Dec 2026, 13:20",
      nextDueAtLabel: "After the current run",
    },
    retention: { enabled: false },
  });
  assert.ok(html.includes("Last package created"));
  assert.ok(html.includes("After the current run"));
  assert.ok(html.includes("later of the last created package and any failed scheduled attempt"));
  assert.ok(html.includes("Verification remains a separate status"));
  assert.ok(!html.includes("Last successful backup"));

  const empty = render("backup-settings.html", {
    managerAvailable: true,
    schedule: {
      enabled: true,
      timeZone: "Asia/Kolkata",
      scope: "database",
      lastSuccessAtLabel: null,
      nextDueAtLabel: "Not scheduled yet",
    },
    retention: { enabled: false },
  });
  assert.ok(empty.includes("No package created yet"));
});


test("retention editor exposes bounded opt-in limits and a read-only preview action", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: {
      enabled: false,
      intervalHours: 24,
      timeZone: "Asia/Kolkata",
      scope: "database",
    },
    retention: { enabled: true, maxBackupSets: 8, maxAgeDays: 30, maxBytes: 107374182400 },
    scheduleAction: "/settings/backups/schedule",
    retentionPreviewAction: "/settings/backups/retention/preview",
    csrfToken: "csrf-token-value",
  });

  assert.match(html, /name="retentionEnabled" value="true" checked/);
  assert.match(html, /name="maxBackupSets"[^>]+min="1"[^>]+max="365"/);
  assert.match(html, /name="maxAgeDays"[^>]+min="1"[^>]+max="3650"/);
  assert.match(html, /name="maxBytes"[^>]+min="1"/);
  assert.match(html, /formaction="\/settings\/backups\/retention\/preview"/);
  assert.match(html, /Preview retention impact/);
  assert.match(html, /Save schedule/);
  assert.match(html, /No files are removed until you confirm each deletion/i);
});

test("retention preview offers a separate confirmation step for eligible recovery points only", () => {
  const html = render("backup-settings.html", {
    managerAvailable: true,
    schedule: { enabled: false, intervalHours: 24, timeZone: "Asia/Kolkata", scope: "database" },
    retention: { enabled: true, maxBackupSets: 8 },
    retentionPreview: {
      indexRevision: "revision-42",
      eligibleCount: 1,
      protectedCount: 1,
      estimatedReclaimedLabel: "512 MB",
      eligibleEntries: [{
        id: "4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31",
        label: "Database recovery point · 9 Dec 2026, 10:15",
        sizeLabel: "512 MB",
      }],
      protectedEntries: [{ label: "Last complete recovery point", reason: "Only known-good copy" }],
    },
    retentionDeleteAction: "/settings/backups/4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31/delete",
    csrfToken: "csrf-token-value",
  });

  assert.match(html, /Retention impact preview/);
  assert.match(html, /Review permanent deletion/);
  assert.match(html, /name="indexRevision" value="revision-42"/);
  assert.match(html, /name="_csrf" value="csrf-token-value"/);
  assert.match(html, /Delete this recovery point/);
  assert.match(html, /name="confirmDelete" value="true" required/);
  assert.match(html, /Last complete recovery point/);
  assert.match(html, /Only known-good copy/);
});
