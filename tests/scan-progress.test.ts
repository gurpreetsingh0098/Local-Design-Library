import assert from "node:assert/strict";
import { test } from "node:test";
import { scanProgressPercent } from "../src/catalog/scan-progress.ts";

test("scan progress stays indeterminate until discovery has finished", () => {
  assert.equal(scanProgressPercent(0, 0, false), null);
  assert.equal(scanProgressPercent(25, 50, false), null);
});

test("scan progress uses processed files against the discovered total", () => {
  assert.equal(scanProgressPercent(0, 100, true), 0);
  assert.equal(scanProgressPercent(1, 3, true), 33);
  assert.equal(scanProgressPercent(50, 100, true), 50);
  assert.equal(scanProgressPercent(99, 100, true), 99);
});

test("an active scan never reports 100 percent before its completion state", () => {
  assert.equal(scanProgressPercent(100, 100, true), 99);
  assert.equal(scanProgressPercent(250, 100, true), 99);
  assert.equal(scanProgressPercent(0, 0, true), 100);
});

test("invalid scan counters do not produce a misleading percentage", () => {
  assert.equal(scanProgressPercent(Number.NaN, 10, true), null);
  assert.equal(scanProgressPercent(1, Number.POSITIVE_INFINITY, true), null);
  assert.equal(scanProgressPercent(-1, 10, true), null);
});
