import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationLevelFromData, notificationSignature } from "../client/notifications.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("unknown notification levels default to success", () => {
  assert.equal(notificationLevelFromData(undefined), "success");
  assert.equal(notificationLevelFromData("unexpected"), "success");
  for (const level of ["progress", "success", "warning", "error"] as const) {
    assert.equal(notificationLevelFromData(level), level);
  }
});

test("notification signatures distinguish levels and message content", () => {
  assert.equal(notificationSignature("success", "Saved"), "success\u0000Saved");
  assert.notEqual(notificationSignature("success", "Saved"), notificationSignature("warning", "Saved"));
  assert.notEqual(notificationSignature("success", "Saved"), notificationSignature("success", "Updated"));
});

test("the app delegates notification lifecycle and user feedback to the notification module", () => {
  const app = readFileSync(path.join(root, "client/app.ts"), "utf8");
  const module = readFileSync(path.join(root, "client/notifications.ts"), "utf8");

  assert.match(app, /import \{ initNotifications \} from ['"]\.\/notifications\.js['"]/);
  assert.match(app, /const notifications = initNotifications\(\)/);
  assert.match(app, /notifications\.processSources\(/);
  assert.match(app, /notifications\.pauseForDialog\(\)/);
  assert.match(app, /notifications\.notify\(/);
  assert.match(module, /document\.addEventListener\("close"/);
  assert.match(module, /data-notification-clear-all/);
});

test("visible-folder scan notifications include a progress bar that updates in history and toast copies", () => {
  const template = readFileSync(path.join(root, "views/gallery.html"), "utf8");
  const module = readFileSync(path.join(root, "client/notifications.ts"), "utf8");

  assert.match(template, /<progress class="notification-progress"[^>]*data-notification-progress/);
  assert.match(template, /data-notification-progress-determinate=/);
  assert.match(template, /data-notification-progress-label/);
  assert.match(module, /function syncNotificationProgress\(/);
  assert.match(module, /syncNotificationProgress\(id, source\)/);
  assert.match(module, /data-notification-toast/);
});


test("clearing notification history restores keyboard focus to the empty state", () => {
  const template = readFileSync(path.join(root, "views/index.html"), "utf8");
  const module = readFileSync(path.join(root, "client/notifications.ts"), "utf8");

  assert.match(template, /<p class="notification-empty"[^>]*tabindex="-1"/);
  assert.match(module, /const clearAllHadFocus = event\.detail === 0 && document\.activeElement === notificationClearAll;/);
  assert.match(module, /if \(clearAllHadFocus\) notificationEmpty\?\.focus\(\{ preventScroll: true \}\);/);
});
