import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { snapshotSourceTree, sourceSnapshotsEqual } from "../scripts/watch-client.ts";

test("client source snapshots detect edits, additions and removals recursively", () => {
  const root = mkdtempSync(path.join(tmpdir(), "folio-client-watch-"));

  try {
    const nested = path.join(root, "components");
    mkdirSync(nested);
    writeFileSync(path.join(root, "app.ts"), "export const value = 1;\n", "utf8");
    writeFileSync(path.join(nested, "view.tsx"), "export const View = () => null;\n", "utf8");
    writeFileSync(path.join(root, "style.css"), ".view { display: block; }\n", "utf8");

    const initial = snapshotSourceTree(root);
    assert.deepEqual([...initial.keys()].sort(), ["app.ts", "components/view.tsx"]);
    assert.equal(initial.size, 2);
    assert.equal(sourceSnapshotsEqual(initial, snapshotSourceTree(root)), true);

    writeFileSync(path.join(root, "app.ts"), "export const value = 2;\n", "utf8");
    assert.equal(sourceSnapshotsEqual(initial, snapshotSourceTree(root)), false);

    const edited = snapshotSourceTree(root);
    writeFileSync(path.join(nested, "new.ts"), "export const added = true;\n", "utf8");
    assert.equal(sourceSnapshotsEqual(edited, snapshotSourceTree(root)), false);

    const added = snapshotSourceTree(root);
    rmSync(path.join(root, "app.ts"));
    assert.equal(sourceSnapshotsEqual(added, snapshotSourceTree(root)), false);

    const afterRemoval = snapshotSourceTree(root);
    writeFileSync(path.join(root, "style.css"), ".view { display: grid; }\n", "utf8");
    assert.equal(sourceSnapshotsEqual(afterRemoval, snapshotSourceTree(root)), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
