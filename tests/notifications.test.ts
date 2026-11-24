import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationLevelFromData, notificationSignature } from "../client/notifications.ts";

test("unknown notification levels default to success", () => {
  assert.equal(notificationLevelFromData(undefined), "success");
  assert.equal(notificationLevelFromData("unexpected"), "success");
});

test("notification signatures distinguish levels and message content", () => {
  assert.equal(notificationSignature("success", "Saved"), "success\\u0000Saved");
  assert.notEqual(notificationSignature("success", "Saved"), notificationSignature("warning", "Saved"));
  assert.notEqual(notificationSignature("success", "Saved"), notificationSignature("success", "Updated"));
});
