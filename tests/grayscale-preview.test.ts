"use strict";

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEditableTarget, shouldStartQuickView } from '../client/grayscale-preview.ts';

test("grayscale shortcut accepts G without modifiers", () => {
  assert.equal(shouldStartQuickView({
    key: "g", repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
    target: { closest: () => null },
  }), true);
});

test("grayscale shortcut is case-insensitive", () => {
  assert.equal(shouldStartQuickView({
    key: "G", repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
    target: { closest: () => null },
  }), true);
});

test("grayscale shortcut ignores repeats and modified key combinations", () => {
  const base = { key: "g", repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: { closest: () => null } };
  for (const patch of [{ repeat: true }, { altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
    assert.equal(shouldStartQuickView({ ...base, ...patch }), false);
  }
});

test("grayscale shortcut does not activate while typing in editable controls", () => {
  const editableTarget: unknown = { closest: () => ({}) };
  assert.equal(isEditableTarget(editableTarget), true);
  assert.equal(shouldStartQuickView({
    key: "g", repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
    target: editableTarget,
  }), false);
});

test("non-editable targets are not treated as text inputs", () => {
  assert.equal(isEditableTarget({ closest: () => null } as unknown), false);
  assert.equal(isEditableTarget(null), false);
});
