import assert from "node:assert/strict";
import { test } from "node:test";
import { syncNotificationProgressTargets } from "../client/notification-progress.ts";

class FakeElement {
  dataset: Record<string, string> = {};
  textContent = "";
  attributes = new Map<string, string>();
  children = new Map<string, FakeElement>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  querySelector(selector: string): FakeElement | null {
    return this.children.get(selector) || null;
  }

  attribute(name: string): string | undefined {
    return this.attributes.get(name);
  }
}

function notificationCopy(): { entry: HTMLElement; progress: FakeElement; label: FakeElement } {
  const entry = new FakeElement();
  const progress = new FakeElement();
  const label = new FakeElement();
  entry.children.set("[data-notification-progress]", progress);
  entry.children.set("[data-notification-progress-label]", label);
  return { entry: entry as unknown as HTMLElement, progress, label };
}

test("scan progress updates both history and toast copies with a bounded accessible value", () => {
  const history = notificationCopy();
  const toast = notificationCopy();

  syncNotificationProgressTargets({
    determinate: true,
    value: 135,
    label: "135 of 100 images",
  }, [history.entry, toast.entry]);

  for (const copy of [history, toast]) {
    assert.equal(copy.progress.attribute("value"), "100");
    assert.equal(copy.progress.attribute("aria-valuetext"), "135 of 100 images");
    assert.equal(copy.progress.dataset.mode, "determinate");
    assert.equal(copy.label.textContent, "135 of 100 images");
  }
});

test("indeterminate scan progress removes stale values from history and toast copies", () => {
  const history = notificationCopy();
  const toast = notificationCopy();
  history.progress.setAttribute("value", "42");
  toast.progress.setAttribute("value", "42");

  syncNotificationProgressTargets({
    determinate: false,
    value: 42,
    label: "Finding visible folders",
  }, [history.entry, toast.entry]);

  for (const copy of [history, toast]) {
    assert.equal(copy.progress.attribute("value"), undefined);
    assert.equal(copy.progress.attribute("aria-valuetext"), "Finding visible folders");
    assert.equal(copy.progress.dataset.mode, "indeterminate");
    assert.equal(copy.label.textContent, "Finding visible folders");
  }
});

test("a determinate flag with an invalid value remains visually indeterminate", () => {
  const copy = notificationCopy();

  syncNotificationProgressTargets({
    determinate: true,
    value: Number.NaN,
    label: "Progress unavailable",
  }, [copy.entry]);

  assert.equal(copy.progress.attribute("value"), undefined);
  assert.equal(copy.progress.dataset.mode, "indeterminate");
  assert.equal(copy.progress.attribute("aria-valuetext"), "Progress unavailable");
});
