import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createConnection, createPool } from 'mysql2/promise';
import type { ChildProcess } from 'node:child_process';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { buildImageSearch } from '../src/catalog/search.ts';
import { chromium } from 'playwright';
import type { Page } from 'playwright';
import { test } from 'node:test';

interface SmokeImageRow extends RowDataPacket {
  id: string;
  visual_status: string | null;
  palette_count: string;
}

interface ScanProgressSmokeRow extends RowDataPacket {
  processed: number;
  discovered: number;
  queue_built: number;
}

interface ChildResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runWithMariaDb = process.env.FOLIO_RUNTIME_SMOKE === '1';

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function assertConfirmationPulse(
  page: Page,
  selector: string,
  animationName = "folio-confirmation-pulse",
): Promise<void> {
  await page.waitForFunction(
    ({ targetSelector, expectedAnimation }) => {
      const button = document.querySelector<HTMLElement>(targetSelector);
      return button?.classList.contains("is-confirmation-pulsing") === true &&
        getComputedStyle(button, "::after").animationName === expectedAnimation;
    },
    { targetSelector: selector, expectedAnimation: animationName },
    { timeout: 3000 },
  );

  const pulse = await page.locator(selector).evaluate((button) => {
    const pseudo = getComputedStyle(button, "::after");
    const probe = document.createElement("span");
    probe.style.borderTop = "1px solid var(--success)";
    document.body.append(probe);
    const expectedSuccess = getComputedStyle(probe).borderTopColor;
    probe.remove();
    const rect = button.getBoundingClientRect();
    return {
      animationName: pseudo.animationName,
      borderColor: pseudo.borderTopColor,
      transform: pseudo.transform,
      expectedSuccess,
      width: rect.width,
      height: rect.height,
      pulsing: button.classList.contains("is-confirmation-pulsing"),
    };
  });
  assert.equal(pulse.pulsing, true, selector + " keeps its confirmation state active");
  assert.equal(pulse.animationName, animationName, selector + " uses the expected confirmation motion");
  assert.equal(pulse.borderColor, pulse.expectedSuccess, selector + " uses the semantic success token");
  if (animationName === "folio-confirmation-pulse-reduced") {
    assert.equal(pulse.transform, "none", selector + " keeps a fixed-size ring under reduced motion");
  }
  assert.ok(pulse.width > 0 && pulse.height > 0, selector + " keeps its original button geometry");
}

async function assertPopoverOriginMatchesAnchor(
  page: Page,
  popoverSelector: string,
  triggerSelector: string,
): Promise<void> {
  const result = await page.locator(popoverSelector).evaluate((popover, selector) => {
    const trigger = document.querySelector<HTMLElement>(selector);
    if (!trigger) return null;
    const anchor = trigger.getBoundingClientRect();

    // Native Popover API surfaces use a temporary untransformed measurement
    // frame; their CSS may also include a translate during the reveal.
    if (popover.hasAttribute("popover")) {
      const wasMeasuring = popover.hasAttribute("data-popover-origin-measuring");
      popover.setAttribute("data-popover-origin-measuring", "");
      const panel = popover.getBoundingClientRect();
      const origin = getComputedStyle(popover).transformOrigin.split(/\s+/).slice(0, 2).map(Number.parseFloat);
      if (!wasMeasuring) popover.removeAttribute("data-popover-origin-measuring");
      return {
        expectedX: Math.min(Math.max(anchor.left + anchor.width / 2 - panel.left, 0), panel.width),
        expectedY: Math.min(Math.max(anchor.top + anchor.height / 2 - panel.top, 0), panel.height),
        actualX: origin[0],
        actualY: origin[1],
        storedX: Number(popover.getAttribute("data-popover-origin-x")),
        storedY: Number(popover.getAttribute("data-popover-origin-y")),
        measuring: wasMeasuring,
      };
    }

    // The native Filters <details> panel is not a top-layer popover. Its live
    // viewport-space transform origin is recovered from the transformed box.
    const panel = popover.getBoundingClientRect();
    const style = getComputedStyle(popover);
    const origin = style.transformOrigin.split(/\s+/).slice(0, 2).map((value) => Number.parseFloat(value));
    const matrix = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
    return {
      expectedX: anchor.left + anchor.width / 2,
      expectedY: anchor.top + anchor.height / 2,
      actualX: panel.left + origin[0] * matrix.a,
      actualY: panel.top + origin[1] * matrix.d,
      storedX: Number(popover.getAttribute("data-popover-origin-x")),
      storedY: Number(popover.getAttribute("data-popover-origin-y")),
      measuring: popover.hasAttribute("data-popover-origin-measuring"),
    };
  }, triggerSelector);
  assert.ok(result, popoverSelector + ' has a live anchor trigger');
  assert.equal(result.measuring, false, popoverSelector + ' releases its temporary measurement state');
  assert.ok(Number.isFinite(result.storedX) && Number.isFinite(result.storedY),
    popoverSelector + ' stores numeric anchor coordinates');
  assert.ok(Math.abs(result.expectedX - result.actualX) <= 1,
    popoverSelector + ' transform origin follows the trigger horizontally: ' + JSON.stringify(result));
  assert.ok(Math.abs(result.expectedY - result.actualY) <= 1,
    popoverSelector + ' transform origin follows the trigger vertically: ' + JSON.stringify(result));
}

async function armGalleryFilterTransformEnd(page: Page): Promise<void> {
  await page.locator(".gallery-filter-form--panel").evaluate((panel) => {
    const element = panel as HTMLElement;
    element.dataset.filterTransformFinished = "false";
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target !== element || event.propertyName !== "transform") return;
      element.dataset.filterTransformFinished = "true";
      element.removeEventListener("transitionend", onTransitionEnd);
    };
    element.addEventListener("transitionend", onTransitionEnd);
  });
}

async function waitForGalleryFilterTransformEnd(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const panel = document.querySelector<HTMLElement>(".gallery-filter-form--panel");
    if (!panel || panel.dataset.filterTransformFinished !== "true") return false;
    const transform = getComputedStyle(panel).transform;
    const matrix = new DOMMatrixReadOnly(transform === "none" ? undefined : transform);
    return Math.abs(matrix.a - 1) < 0.0001 && Math.abs(matrix.d - 1) < 0.0001;
  });
}

interface GalleryFilterMotionAuditEvent {
  phase: string;
  type: "transitionrun" | "transitionend" | "transitioncancel";
  propertyName: string;
  elapsedTimeMs: number;
  timeStamp: number;
  reopeningMarker?: boolean;
  initializingMarker?: boolean;
  computedOpacity?: string;
  computedTransform?: string;
  transitionProperty?: string;
  transitionDuration?: string;
  display?: string;
  disclosureOpen?: boolean;
}

async function waitForGalleryFilterMotionPhaseEnd(page: Page, phase: string): Promise<void> {
  await page.waitForFunction((phaseName) => {
    const panel = document.querySelector<HTMLElement>(".gallery-filter-form--panel");
    if (!panel) return false;
    const events = JSON.parse(panel.dataset.filterMotionAuditEvents || "[]") as GalleryFilterMotionAuditEvent[];
    return ["opacity", "transform"].every((propertyName) =>
      events.some((event) => event.phase === phaseName &&
        event.type === "transitionend" && event.propertyName === propertyName),
    );
  }, phase);
}

function assertGalleryFilterMotionDuration(
  events: GalleryFilterMotionAuditEvent[],
  phase: string,
  context: string,
  expectSingleEntrance = false,
): void {
  for (const propertyName of ["opacity", "transform"] as const) {
    const phaseEvents = events.filter((event) => event.phase === phase && event.propertyName === propertyName);
    // Native <details> can dispatch a transition event for the closed state
    // at the edge of a reopen. The reopening marker also deliberately suppresses
    // transition while it primes the 0.8-scale frame. Neither is a visible
    // entrance: count only transitions while the disclosure is open and the
    // priming marker has been released.
    const entranceEvents = expectSingleEntrance
      ? phaseEvents.filter((event) => event.disclosureOpen === true && event.reopeningMarker !== true)
      : phaseEvents;
    const completion = entranceEvents.findLast((event) =>
      event.type === "transitionend",
    );
    assert.ok(completion, `${context} completes its ${propertyName} transition`);

    const start = entranceEvents.findLast((event) =>
      event.type === "transitionrun" && event.timeStamp <= completion.timeStamp,
    );
    assert.ok(start, `${context} starts a fresh ${propertyName} transition`);

    if (expectSingleEntrance) {
      assert.equal(entranceEvents.filter((event) => event.type === "transitionrun").length, 1,
        context + " starts exactly one visible " + propertyName + " entrance: " +
        JSON.stringify({ allPhaseEvents: phaseEvents, visibleEntranceEvents: entranceEvents }));
      const interruptedEntrance = entranceEvents.find((event) =>
        event.type === "transitioncancel" && event.timeStamp > start.timeStamp,
      );
      assert.equal(interruptedEntrance, undefined,
        context + " does not cancel/restart its visible " + propertyName + " entrance: " +
        JSON.stringify({ allPhaseEvents: phaseEvents, visibleEntranceEvents: entranceEvents }));
      assert.equal(entranceEvents.filter((event) => event.type === "transitionend").length, 1,
        context + " completes exactly one visible " + propertyName + " entrance");
    }

    const wallDuration = completion.timeStamp - start.timeStamp;
    assert.ok(Math.abs(completion.elapsedTimeMs - 440) <= 35,
      `${context} ${propertyName} reports the full 440ms active duration (actual ${completion.elapsedTimeMs.toFixed(1)}ms)`);
    assert.ok(Math.abs(wallDuration - 440) <= 75,
      `${context} ${propertyName} runs for the full 440ms (actual ${wallDuration.toFixed(1)}ms)`);
  }
}

function databaseName(prefix: string): string {
  return `folio_${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
}

function childEnvironment(database: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...extra,
    DB_HOST: process.env.DB_HOST || '127.0.0.1',
    DB_PORT: process.env.DB_PORT || '3306',
    DB_USER: process.env.DB_USER || 'root',
    DB_PASSWORD: process.env.DB_PASSWORD || '',
    DB_NAME: database,
  };
}

function spawnCaptured(
  executable: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): { child: ChildProcess; output: () => string; errors: () => string } {
  const child = spawn(executable, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
  return { child, output: () => stdout, errors: () => stderr };
}

function waitForExit(child: ChildProcess, timeoutMs = 15_000): Promise<ChildResult> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({
      code: child.exitCode,
      signal: child.signalCode,
      stdout: '',
      stderr: '',
    });
  }
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Child process did not exit within the smoke-test timeout.'));
    }, timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal, stdout: '', stderr: '' });
    });
  });
}

async function waitForListeningPort(child: ChildProcess, logs: () => string): Promise<number> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const match = logs().match(/Local Design Library is listening at http:\/\/127\.0\.0\.1:(\d+)\//);
    const port = Number(match?.[1]);
    if (port > 0) return port;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Server exited before reporting its listening port.\n${logs()}`);
    }
    await delay(250);
  }
  throw new Error(`Server did not report its listening port.\n${logs()}`);
}

async function waitForHealth(
  child: ChildProcess,
  url: string,
  logs: () => string,
): Promise<void> {
  const deadline = Date.now() + 45_000;
  let lastError = 'Server did not become healthy.';
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Server exited before becoming healthy.\n${logs()}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `Health endpoint returned HTTP ${response.status}.`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(250);
  }
  throw new Error(`${lastError}\n${logs()}`);
}

async function waitForIndexedPalette(pool: Pool, fileName: string): Promise<SmokeImageRow> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const [rows] = await pool.execute<SmokeImageRow[]>(
      `SELECT i.id, a.status AS visual_status, COUNT(pc.color_rank) AS palette_count
       FROM images i
       LEFT JOIN image_visual_analysis a ON a.image_id = i.id
       LEFT JOIN image_palette_colors pc ON pc.image_id = i.id
       WHERE i.file_name = ?
       GROUP BY i.id, a.status`,
      [fileName],
    );
    const image = rows[0];
    if (image?.visual_status === 'complete' && Number(image.palette_count) > 0) return image;
    await delay(250);
  }
  throw new Error(`Image ${fileName} was not indexed and palette-analysed before the timeout.`);
}

async function verifyInspectorKeysetNavigation(
  baseUrl: string,
  pool: Pool,
  sourcePath: string,
  projectId: string,
): Promise<void> {
  const [sourceRows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
    'SELECT id FROM sources WHERE path = ? AND visible = 1',
    [sourcePath],
  );
  assert.equal(sourceRows.length, 1, 'the keyset fixture uses the visible runtime source');
  const sourceId = Number(sourceRows[0].id);

  const insertFixtures = async (
    rows: Array<{ relativePath: string; fileName: string; sizeBytes: string; modifiedNs: string }>,
  ): Promise<void> => {
    const placeholders = rows.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = rows.flatMap((fixture) => [
      sourceId,
      fixture.relativePath,
      createHash('sha256').update(fixture.relativePath).digest('hex'),
      fixture.fileName,
      'Keyset fixture',
      'png',
      fixture.sizeBytes,
      fixture.modifiedNs,
      randomUUID(),
      32,
      24,
      'image/png',
      'pending',
    ]);
    await pool.execute(
      'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height, mime_type, preview_status) VALUES ' +
      placeholders,
      values,
    );
  };

  const galleryFixtures = Array.from({ length: 86 }, (_unused, index) => ({
    relativePath: `keyset-gallery/${String(index).padStart(3, '0')}.png`,
    fileName: `gallery-fixture-${String(index).padStart(3, '0')}.png`,
    sizeBytes: String(100_000 + index),
    modifiedNs: String(1_700_000_000_000_000_000n + BigInt(index)),
  }));
  await insertFixtures(galleryFixtures);

  const orderBySort = {
    name: 'i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
    name_desc: 'i.file_name COLLATE utf8mb4_unicode_ci DESC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
    changed: 'i.modified_ns DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
    size: 'i.size_bytes DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
  } as const;

  const readNavigation = async (url: string): Promise<{ previous: string; next: string }> => {
    const response = await fetch(url);
    assert.equal(response.status, 200, 'the image inspector accepts a target outside the requested gallery page');
    const html = await response.text();
    const readId = (direction: 'previous' | 'next'): string => {
      const anchor = html.match(new RegExp(`<a\\b(?=[^>]*data-inspector-nav="${direction}")[^>]*>`, 's'))?.[0];
      const href = anchor?.match(/\bhref="([^"]+)"/)?.[1];
      assert.ok(href, `the inspector renders a ${direction} neighbor`);
      const id = new URL(href, baseUrl).pathname.match(/\/images\/(\d+)$/)?.[1];
      assert.ok(id, `the ${direction} neighbor links to an image`);
      return id;
    };
    return { previous: readId('previous'), next: readId('next') };
  };

  for (const sort of ['name', 'name_desc', 'changed', 'size'] as const) {
    const [orderedRows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
      'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id ' +
      'WHERE i.source_id = ? AND s.visible = 1 ORDER BY ' + orderBySort[sort],
      [sourceId],
    );
    assert.ok(orderedRows.length >= 86);
    const targetIndex = 82;
    const targetId = orderedRows[targetIndex].id;
    const neighbors = await readNavigation(`${baseUrl}/images/${targetId}?page=1&sort=${sort}`);
    assert.equal(neighbors.previous, orderedRows[targetIndex - 1].id, `${sort} predecessor follows the selected sort order`);
    assert.equal(neighbors.next, orderedRows[targetIndex + 1].id, `${sort} successor follows the selected sort order`);
  }

  const searchFixtures = [
    ...Array.from({ length: 82 }, (_unused, index) => ({
      relativePath: `keyset-search/exact/${String(index).padStart(3, '0')}.png`,
      fileName: 'needle',
      sizeBytes: String(200_000 + index),
      modifiedNs: String(1_710_000_000_000_000_000n + BigInt(index)),
    })),
    ...Array.from({ length: 4 }, (_unused, index) => ({
      relativePath: `keyset-search/prefix/${String(index).padStart(3, '0')}.png`,
      fileName: `needle-addon-${String(index).padStart(2, '0')}.png`,
      sizeBytes: String(300_000 + index),
      modifiedNs: String(1_720_000_000_000_000_000n + BigInt(index)),
    })),
  ];
  await insertFixtures(searchFixtures);

  const search = buildImageSearch('needle');
  assert.ok(search);
  const [rankedRows] = await pool.execute<Array<RowDataPacket & { id: string; search_rank: number }>>(
    'SELECT i.id, ' + search.orderBy + ' AS search_rank FROM images i JOIN sources s ON s.id = i.source_id ' +
    'WHERE i.source_id = ? AND s.visible = 1 AND ' + search.condition +
    ' ORDER BY search_rank ASC, ' + orderBySort.name,
    [...search.orderValues, sourceId, ...search.whereValues],
  );
  assert.equal(Number(rankedRows[81].search_rank), 0);
  assert.equal(Number(rankedRows[82].search_rank), 4);
  const searchTargetId = rankedRows[82].id;
  const searchNeighbors = await readNavigation(`${baseUrl}/images/${searchTargetId}?page=1&q=needle`);
  assert.equal(searchNeighbors.previous, rankedRows[81].id, 'fuzzy search navigation crosses the exact-to-prefix rank boundary');
  assert.equal(searchNeighbors.next, rankedRows[83].id, 'fuzzy search navigation stays within the matching rank and filename order');

  const [projectFixtureRows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
    "SELECT id FROM images WHERE source_id = ? AND relative_path LIKE 'keyset-gallery/%' ORDER BY relative_path ASC LIMIT 5",
    [sourceId],
  );
  assert.equal(projectFixtureRows.length, 5);
  const projectTimestamps = '2026-12-08 12:00:00';
  const projectSortOrders = [0, 1, 1, 1, 2];
  const projectPlaceholders = projectFixtureRows.map(() => '(?, ?, ?, ?)').join(', ');
  const projectValues = projectFixtureRows.flatMap((fixture, index) => [
    Number(projectId),
    fixture.id,
    projectSortOrders[index],
    projectTimestamps,
  ]);
  await pool.execute(
    'INSERT INTO project_images (project_id, image_id, sort_order, added_at) VALUES ' + projectPlaceholders,
    projectValues,
  );
  const [orderedProjectRows] = await pool.execute<Array<RowDataPacket & { image_id: string }>>(
    'SELECT pi.image_id FROM project_images pi JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id ' +
    'WHERE pi.project_id = ? AND s.visible = 1 ORDER BY pi.sort_order ASC, pi.added_at DESC, pi.image_id DESC',
    [Number(projectId)],
  );
  const projectTargetIndex = orderedProjectRows.findIndex((row) => row.image_id === projectFixtureRows[2].id);
  assert.ok(projectTargetIndex > 0 && projectTargetIndex < orderedProjectRows.length - 1,
    'the selected fixture is inside the three-member sort-order tie group');
  const projectTarget = orderedProjectRows[projectTargetIndex];
  const projectNeighbors = await readNavigation(
    `${baseUrl}/images/${projectTarget.image_id}?page=1&project_id=${projectId}`,
  );
  assert.equal(projectNeighbors.previous, orderedProjectRows[projectTargetIndex - 1].image_id, 'project predecessor retains manual order and descending image-id tie break');
  assert.equal(projectNeighbors.next, orderedProjectRows[projectTargetIndex + 1].image_id, 'project successor retains manual order and descending image-id tie break');

  // Keep this DB-backed fixture isolated from later gallery screenshots and smoke checks.
  // Cascades remove project membership and visual-analysis rows; palette rows have no FK.
  await pool.execute(
    "DELETE FROM image_palette_colors WHERE image_id IN (SELECT id FROM images WHERE source_id = ? AND (relative_path LIKE 'keyset-gallery/%' OR relative_path LIKE 'keyset-search/%'))",
    [sourceId],
  );
  await pool.execute(
    "DELETE FROM images WHERE source_id = ? AND (relative_path LIKE 'keyset-gallery/%' OR relative_path LIKE 'keyset-search/%')",
    [sourceId],
  );
}

async function runCommand(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<ChildResult> {
  const process = spawnCaptured(executable, args, { cwd: projectRoot, env });
  const result = await waitForExit(process.child, 90_000);
  return { ...result, stdout: process.output(), stderr: process.errors() };
}

async function verifyScanNotificationInteractions(
  baseUrl: string,
  runtimePool: Pool,
  sourcePath: string,
): Promise<void> {
  const [sourceRows] = await runtimePool.execute<Array<RowDataPacket & { id: number }>>(
    'SELECT id FROM sources WHERE path = ?',
    [sourcePath],
  );
  assert.equal(sourceRows.length, 1, 'The runtime fixture source must exist before scan-progress testing.');
  const sourceId = Number(sourceRows[0].id);
  const scanConnection = await runtimePool.getConnection();
  let scanLockAcquired = false;

  try {
    const [lockRows] = await scanConnection.execute<Array<RowDataPacket & { acquired: number | null }>>(
      'SELECT GET_LOCK(?, 10) AS acquired',
      ['local-design-library-indexer'],
    );
    scanLockAcquired = Number(lockRows[0]?.acquired) === 1;
    assert.equal(scanLockAcquired, true, 'The scan-progress fixture must be isolated from background indexing.');

    const [initialScanRows] = await runtimePool.execute<Array<RowDataPacket & {
      status: string;
      processed: number;
      discovered: number;
      queue_built: number;
    }>>(
      'SELECT status, processed, discovered, queue_built FROM scan_state WHERE source_id = ?',
      [sourceId],
    );
    assert.equal(initialScanRows.length, 1);
    assert.equal(initialScanRows[0].status, 'complete');
    assert.equal(initialScanRows[0].processed, 1);
    assert.equal(initialScanRows[0].discovered, 1);
    assert.equal(initialScanRows[0].queue_built, 1);

    const createPollGate = () => {
      let signalStarted = () => {};
      let release = () => {};
      const started = new Promise<void>((resolve) => { signalStarted = resolve; });
      const blocked = new Promise<void>((resolve) => { release = resolve; });
      return { started, signalStarted, blocked, release };
    };

    await runtimePool.execute(
      "UPDATE scan_state SET status = 'running', processed = 1, discovered = 4, queue_built = 1 WHERE source_id = ?",
      [sourceId],
    );

    const browser = await chromium.launch({ headless: true });
    let releaseBlockedPoll: (() => void) | null = null;
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const firstPollGate = createPollGate();
      let nextPollGate: ReturnType<typeof createPollGate> | null = firstPollGate;
      await page.route('**/gallery*', async (route) => {
        const request = route.request();
        if (request.method() === 'GET' && request.headers()['hx-request']?.toLowerCase() === 'true' && nextPollGate) {
          const gate = nextPollGate;
          nextPollGate = null;
          gate.signalStarted();
          releaseBlockedPoll = gate.release;
          await gate.blocked;
          releaseBlockedPoll = null;
        }
        await route.continue();
      });

      const waitForGalleryRefresh = () => page.waitForResponse((response) => {
        const request = response.request();
        return new URL(response.url()).pathname === '/gallery' &&
          request.method() === 'GET' &&
          request.headers()['hx-request']?.toLowerCase() === 'true';
      }, { timeout: 15_000 });

      await page.goto(baseUrl + '/gallery', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => {
        const content = document.querySelector<HTMLElement>('#content-region');
        const entry = document.querySelector<HTMLElement>('[data-notification-list] .notification-entry');
        const progress = entry?.querySelector<HTMLElement>('[data-notification-progress]');
        return content?.dataset.indexing === 'true' &&
          entry?.dataset.notificationLevel === 'progress' &&
          entry.dataset.notificationId?.startsWith('scan-progress:') &&
          progress?.getAttribute('value') === '25';
      });

      const historyEntry = page.locator('[data-notification-list] .notification-entry').first();
      const notificationId = await historyEntry.getAttribute('data-notification-id');
      assert.ok(notificationId?.startsWith('scan-progress:'));
      const toast = page.locator('#notification-toast-stack [data-notification-toast]').first();
      await toast.waitFor({ state: 'visible' });
      assert.equal(await toast.getAttribute('data-notification-id'), notificationId);
      await toast.hover();

      const progressResponsePromise = waitForGalleryRefresh();
      const progressGate = firstPollGate;
      await progressGate.started;
      await runtimePool.execute(
        "UPDATE scan_state SET processed = 3, discovered = 4 WHERE source_id = ? AND status = 'running'",
        [sourceId],
      );
      progressGate.release();

      const progressResponse = await progressResponsePromise;
      assert.equal(progressResponse.status(), 200);
      assert.equal(progressResponse.request().headers()['hx-request']?.toLowerCase(), 'true');
      assert.equal(progressResponse.headers()['vary'], 'HX-Request');
      const progressHtml = await progressResponse.text();
      assert.match(progressHtml, /id="content-region"/);
      assert.match(progressHtml, /data-indexing="true"/);
      assert.match(progressHtml, /data-notification-progress-value="75"/);
      assert.match(progressHtml, /Processing 3 of 4 images in this folder/);

      await page.waitForFunction((id) => {
        const findEntry = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
          .find((entry) => entry.dataset.notificationId === id);
        const history = findEntry('[data-notification-list] .notification-entry');
        const toastEntry = findEntry('#notification-toast-stack [data-notification-toast]');
        return [history, toastEntry].every((entry) => {
          const progress = entry?.querySelector<HTMLElement>('[data-notification-progress]');
          return progress?.getAttribute('value') === '75' &&
            progress.getAttribute('aria-valuetext') === 'Processing 3 of 4 images in this folder';
        });
      }, notificationId);
      assert.equal(await historyEntry.locator('[data-notification-progress]').getAttribute('value'), '75');
      assert.equal(await toast.locator('[data-notification-progress]').getAttribute('value'), '75');
      assert.equal(await toast.locator('[data-notification-progress-label]').textContent(), 'Processing 3 of 4 images in this folder');

      const completionGate = createPollGate();
      nextPollGate = completionGate;
      const completionResponsePromise = waitForGalleryRefresh();
      await completionGate.started;
      await runtimePool.execute(
        "UPDATE scan_state SET status = 'complete', processed = 4, discovered = 4, queue_built = 1 WHERE source_id = ?",
        [sourceId],
      );
      completionGate.release();

      const completionResponse = await completionResponsePromise;
      assert.equal(completionResponse.status(), 200);
      assert.equal(completionResponse.request().headers()['hx-request']?.toLowerCase(), 'true');
      const completionHtml = await completionResponse.text();
      assert.match(completionHtml, /id="content-region"/);
      assert.match(completionHtml, /data-indexing="false"/);
      assert.doesNotMatch(completionHtml, /data-scan-progress/);

      await page.waitForFunction((id) => {
        const findEntry = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
          .find((entry) => entry.dataset.notificationId === id);
        const history = findEntry('[data-notification-list] .notification-entry');
        const toastEntry = findEntry('#notification-toast-stack [data-notification-toast]');
        return [history, toastEntry].every((entry) =>
          entry?.dataset.notificationLevel === 'success' &&
          entry.querySelector('.notification-message')?.textContent?.trim() === 'Folder scan complete.',
        );
      }, notificationId);
      assert.equal(await historyEntry.getAttribute('data-notification-level'), 'success');
      assert.equal(await historyEntry.locator('.notification-message').textContent(), 'Folder scan complete.');
      assert.equal(await toast.getAttribute('data-notification-id'), notificationId);
      assert.equal(await toast.locator('.notification-message').textContent(), 'Folder scan complete.');
      assert.equal(await page.locator('#notification-region').getAttribute('data-open'), 'false');

      await page.locator('[data-notification-toggle]').click();
      const clearAll = page.locator('[data-notification-clear-all]');
      await clearAll.waitFor({ state: 'visible' });
      assert.equal(await clearAll.isDisabled(), false);
      await clearAll.focus();
      assert.equal(await clearAll.evaluate((element) => element === document.activeElement), true);
      await page.keyboard.press('Enter');

      const emptyState = page.locator('[data-notification-empty]');
      await page.waitForFunction(() => {
        const list = document.querySelector<HTMLElement>('[data-notification-list]');
        const empty = document.querySelector<HTMLElement>('[data-notification-empty]');
        return list?.childElementCount === 0 && empty?.hidden === false;
      });
      assert.equal(await page.locator('#notification-toast-stack [data-notification-toast]').count(), 0);
      assert.equal(await clearAll.isDisabled(), true);
      assert.equal(await emptyState.evaluate((element) => element === document.activeElement), true);
    } finally {
      releaseBlockedPoll?.();
      await browser.close();
    }
  } finally {
    await runtimePool.execute(
      "UPDATE scan_state SET status = 'complete', processed = 1, discovered = 1, queue_built = 1 WHERE source_id = ?",
      [sourceId],
    ).catch(() => {});
    if (scanLockAcquired) {
      await scanConnection.execute('SELECT RELEASE_LOCK(?)', ['local-design-library-indexer']).catch(() => {});
    }
    scanConnection.release();
  }
}

async function verifySourceActionConfirmationPulse(baseUrl: string, sourcePath: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  const addedSourcePath = path.join(path.dirname(sourcePath), "folio-confirmation-pulse-" + randomUUID());
  const savedSourcePath = addedSourcePath + "-saved";
  try {
    await fs.mkdir(addedSourcePath, { recursive: true });
    await fs.mkdir(savedSourcePath, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(baseUrl + "/settings", { waitUntil: "domcontentloaded" });
    const sourceRow = page.locator(".source-row").first();
    await sourceRow.waitFor({ state: "visible" });
    assert.equal(await sourceRow.locator('.source-edit-form input[name="path"]').inputValue(), sourcePath);
    const sourceId = await sourceRow.getAttribute("data-source-id");
    assert.ok(sourceId, "the Settings source row exposes its stable ID");
    const visibilitySelector = '.source-row[data-source-id="' + sourceId + '"] [data-source-action="visibility"] button[type="submit"]';

    const addFolderTrigger = page.locator("[data-open-add-folder]");
    await addFolderTrigger.click();
    const addFolderDialog = page.locator("#add-folder-dialog");
    await addFolderDialog.waitFor({ state: "visible" });
    await page.locator("#new-source-path").fill(addedSourcePath);
    const addResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/sources" && response.request().method() === "POST",
    );
    await addFolderDialog.locator('button[type="submit"]').click();
    const addResponse = await addResponsePromise;
    assert.equal(addResponse.status(), 200, "a new library folder is accepted before the trigger pulses");
    await assertConfirmationPulse(page, "[data-open-add-folder]");
    await page.waitForFunction((expectedPath) =>
      Array.from(document.querySelectorAll<HTMLElement>(".source-row")).some((row) =>
        row.querySelector<HTMLInputElement>('.source-edit-form input[name="path"]')?.value === expectedPath,
      ),
    addedSourcePath);

    const addedRow = page.locator(".source-row").filter({
      has: page.locator('.source-edit-form input[name="path"][value="' + addedSourcePath + '"]'),
    });
    const addedSourceId = await addedRow.getAttribute("data-source-id");
    assert.ok(addedSourceId, "the added source folder remains in the Settings list");
    const saveButtonSelector = '.source-row[data-source-id="' + addedSourceId + '"] .source-edit-form button[type="submit"]';
    await page.locator('.source-row[data-source-id="' + addedSourceId + '"] .source-edit-form input[name="path"]').fill(savedSourcePath);
    const saveResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/sources/" + addedSourceId + "/edit" &&
      response.request().method() === "POST",
    );
    await page.locator(saveButtonSelector).click();
    const saveResponse = await saveResponsePromise;
    assert.equal(saveResponse.status(), 200, "saving a valid source path succeeds before confirmation");
    await assertConfirmationPulse(page, saveButtonSelector);
    await page.waitForFunction(({ selector, expectedPath }) =>
      document.querySelector<HTMLInputElement>(selector)?.value === expectedPath,
    { selector: '.source-row[data-source-id="' + addedSourceId + '"] .source-edit-form input[name="path"]', expectedPath: savedSourcePath });
    await page.waitForFunction((selector) =>
      document.querySelector<HTMLElement>(selector)?.classList.contains("is-confirmation-pulsing") === false,
    saveButtonSelector);

    const invalidSourcePath = "/outside/folio-confirmation-pulse";
    await page.locator('.source-row[data-source-id="' + addedSourceId + '"] .source-edit-form input[name="path"]').fill(invalidSourcePath);
    const invalidSaveResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/sources/" + addedSourceId + "/edit" &&
      response.request().method() === "POST",
    );
    await page.locator(saveButtonSelector).click();
    const invalidSaveResponse = await invalidSaveResponsePromise;
    assert.equal(invalidSaveResponse.status(), 200, "path validation returns the form error fragment");
    await page.waitForFunction(({ id, expectedPath }) => {
      const row = document.querySelector<HTMLElement>('.source-row[data-source-id="' + id + '"]');
      const input = row?.querySelector<HTMLInputElement>('.source-edit-form input[name="path"]');
      const button = row?.querySelector<HTMLElement>('.source-edit-form [data-confirmation-pulse]');
      return input?.value === expectedPath &&
        row?.querySelector("[data-source-form-error]") !== null &&
        button?.classList.contains("is-confirmation-pulsing") !== true;
    }, { id: addedSourceId, expectedPath: invalidSourcePath });
    assert.equal(await page.locator(saveButtonSelector).evaluate((button) =>
      getComputedStyle(button, "::after").animationName,
    ), "none", "a rejected path must not receive success confirmation");
    await page.locator('.source-row[data-source-id="' + addedSourceId + '"] .source-edit-form input[name="path"]').fill(savedSourcePath);
    const retrySaveResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/sources/" + addedSourceId + "/edit" &&
      response.request().method() === "POST",
    );
    await page.locator(saveButtonSelector).click();
    const retrySaveResponse = await retrySaveResponsePromise;
    assert.equal(retrySaveResponse.status(), 200, "correcting the path restores the successful save action");
    await assertConfirmationPulse(page, saveButtonSelector);
    await page.waitForFunction(({ selector, sourceId, expectedPath }) =>
      document.querySelector<HTMLInputElement>(selector)?.value === expectedPath &&
      document.querySelector<HTMLElement>('.source-row[data-source-id="' + sourceId + '"] [data-source-form-error]') === null,
    {
      selector: '.source-row[data-source-id="' + addedSourceId + '"] .source-edit-form input[name="path"]',
      sourceId: addedSourceId,
      expectedPath: savedSourcePath,
    });

    for (let iteration = 0; iteration < 2; iteration++) {
      const button = page.locator(visibilitySelector);
      const previousLabel = (await button.innerText()).trim();
      const responsePromise = page.waitForResponse((response) =>
        new URL(response.url()).pathname === "/sources/" + sourceId + "/visibility" &&
        response.request().method() === "POST",
      );
      await button.click();
      const response = await responsePromise;
      assert.equal(response.status(), 200, "the source visibility action succeeds before confirmation");
      await assertConfirmationPulse(page, visibilitySelector);
      await page.waitForFunction(({ selector, label }) => {
        const current = document.querySelector<HTMLElement>(selector);
        return current !== null && current.textContent?.trim() !== label;
      }, { selector: visibilitySelector, label: previousLabel });
    }

    // Remove the temporary source through the real Settings flow so the
    // disposable runtime database and scan queue do not retain test fixtures.
    const sourceRowSelector = '.source-row[data-source-id="' + addedSourceId + '"]';
    const removeButton = page.locator(sourceRowSelector + ' [data-source-action="remove"] button[type="submit"]');
    const removeResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/sources/" + addedSourceId + "/remove" &&
      response.request().method() === "POST",
    );
    await removeButton.click();
    const confirmDialog = page.locator("#app-confirm-dialog");
    await confirmDialog.waitFor({ state: "visible" });
    await confirmDialog.locator("[data-confirm-submit]").click();
    const removeResponse = await removeResponsePromise;
    assert.equal(removeResponse.status(), 200, "the temporary source registration is removed after the pulse assertions");
    await page.waitForFunction((sourceId) =>
      document.querySelector('.source-row[data-source-id="' + sourceId + '"]') === null,
    addedSourceId);
  } finally {
    await browser.close();
    await fs.rm(addedSourcePath, { recursive: true, force: true });
    await fs.rm(savedSourcePath, { recursive: true, force: true });
  }
}


async function verifyMobileSidebarInteractions(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

    const sidebarStructure = await page.evaluate(() => {
      const appShell = document.querySelector('#app-shell');
      const sidebar = document.querySelector('#library-sidebar');
      const desktopToggle = sidebar?.querySelector<HTMLButtonElement>('.sidebar-collapse-toggle');
      const mobileToggle = document.querySelector<HTMLButtonElement>('.sidebar-mobile-toggle');
      const close = sidebar?.querySelector<HTMLButtonElement>('[data-sidebar-close]');
      const backdrop = document.querySelector<HTMLButtonElement>('.sidebar-backdrop');
      return {
        sidebarId: sidebar?.id ?? null,
        desktopToggleInBrandRow: desktopToggle instanceof HTMLButtonElement &&
          sidebar?.querySelector('.brand-row .sidebar-collapse-toggle') === desktopToggle,
        mobileToggleInTopbar: mobileToggle instanceof HTMLButtonElement &&
          document.querySelector('.topbar .sidebar-mobile-toggle') === mobileToggle,
        mobileToggleControls: mobileToggle?.getAttribute('aria-controls') ?? null,
        drawerCloseExists: close instanceof HTMLButtonElement,
        backdropImmediatelyAfterShell: appShell?.nextElementSibling === backdrop,
        backdropIsCloseButton: backdrop instanceof HTMLButtonElement &&
          backdrop.matches('[data-sidebar-close][aria-hidden="true"][tabindex="-1"]'),
      };
    });
    assert.deepEqual(sidebarStructure, {
      sidebarId: 'library-sidebar',
      desktopToggleInBrandRow: true,
      mobileToggleInTopbar: true,
      mobileToggleControls: 'library-sidebar',
      drawerCloseExists: true,
      backdropImmediatelyAfterShell: true,
      backdropIsCloseButton: true,
    }, 'the rendered mobile drawer exposes its close controls and adjacent backdrop');

    const mobileMetrics = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      return {
        brandHeight: rect('.brand-row').height,
        brandTop: rect('.brand-row').top,
        topbarHeight: rect('.topbar').height,
        topbarTop: rect('.topbar').top,
        logoHeight: rect('.brand-logo-full--light').height,
      };
    });
    assert.equal(mobileMetrics.brandHeight, 64);
    assert.equal(mobileMetrics.topbarHeight, 64);
    assert.equal(mobileMetrics.brandTop, mobileMetrics.topbarTop);
    assert.ok(mobileMetrics.logoHeight > 0 && mobileMetrics.logoHeight <= 48);
    const trigger = page.locator('.sidebar-mobile-toggle');
    await page.waitForFunction(() =>
      document.querySelector<HTMLButtonElement>('.sidebar-mobile-toggle')?.getAttribute('aria-label') === 'Open navigation',
    );
    assert.equal(await trigger.getAttribute('aria-controls'), 'library-sidebar');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'menu');
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);
    assert.notEqual(await page.locator('html').evaluate((element) => getComputedStyle(element).overflow), 'hidden');
    assert.deepEqual(await page.evaluate(() => ({
      drawerVisibility: getComputedStyle(document.querySelector('#library-sidebar')!).visibility,
      backdropDisplay: getComputedStyle(document.querySelector('.sidebar-backdrop')!).display,
      closeButtonDisplay: getComputedStyle(document.querySelector('.sidebar-drawer-close')!).display,
    })), {
      drawerVisibility: 'hidden',
      backdropDisplay: 'none',
      closeButtonDisplay: 'grid',
    }, 'the closed mobile drawer is hidden while its close affordance is styled for mobile');

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'true');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'close');
    assert.deepEqual(await page.evaluate(() => {
      const backdrop = document.querySelector<HTMLButtonElement>('.sidebar-backdrop')!;
      const bounds = backdrop.getBoundingClientRect();
      return {
        drawerVisibility: getComputedStyle(document.querySelector('#library-sidebar')!).visibility,
        backdropDisplay: getComputedStyle(backdrop).display,
        backdropCoversViewport: bounds.left <= 0 && bounds.top <= 0 &&
          bounds.right >= window.innerWidth && bounds.bottom >= window.innerHeight,
        backdropAriaHidden: backdrop.getAttribute('aria-hidden'),
        backdropTabIndex: backdrop.tabIndex,
      };
    }), {
      drawerVisibility: 'visible',
      backdropDisplay: 'block',
      backdropCoversViewport: true,
      backdropAriaHidden: 'true',
      backdropTabIndex: -1,
    }, 'opening navigation reveals a full-viewport, non-tab-stop backdrop');
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), true);
    assert.equal(await page.locator('html').evaluate((element) => element.hasAttribute('data-mobile-navigation-open')), true);
    assert.equal(await page.locator('html').evaluate((element) => getComputedStyle(element).overflow), 'hidden');
    await page.waitForFunction(() => document.activeElement?.closest('#library-sidebar') !== null);

    const mainLink = page.locator('.main-column a').first();
    await mainLink.evaluate((element) => (element as HTMLElement).focus());
    assert.equal(await mainLink.evaluate((element) => element === document.activeElement), false);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'menu');
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'true');
    await page.locator('.sidebar-backdrop').click({ position: { x: 350, y: 420 } });
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'menu');
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'true');
    const drawerClose = page.locator('.sidebar-drawer-close');
    await drawerClose.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.activeElement?.matches('.sidebar-drawer-close'));
    await drawerClose.click();
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);
    assert.equal(await page.locator('html').evaluate((element) => element.hasAttribute('data-mobile-navigation-open')), false);

    await page.evaluate(() => {
      localStorage.setItem('local-design-library-sidebar', 'true');
      document.documentElement.dataset.sidebarCollapsed = 'true';
    });
    await trigger.click();
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'true');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForFunction(() =>
      document.querySelector('#app-shell')?.getAttribute('data-sidebar-open') === 'false' &&
      document.querySelector('.main-column')?.inert === false &&
      !document.documentElement.hasAttribute('data-mobile-navigation-open'),
    );
    assert.equal(await page.evaluate(() => localStorage.getItem('local-design-library-sidebar')), 'true');
    assert.equal(await page.locator('.sidebar-collapse-toggle').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.sidebar-drawer-close').evaluate((element) => getComputedStyle(element).display), 'none',
      'the drawer-only close button is hidden again at the desktop breakpoint');
    assert.equal(await page.locator('.sidebar-backdrop').evaluate((element) => getComputedStyle(element).display), 'none');
  } finally {
    await browser.close();
  }
}


async function verifyGlobalSearchShortcuts(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    const search = page.locator('#global-search');
    const themeToggle = page.locator('[data-theme-toggle]');

    await search.fill('palette inspiration');
    await themeToggle.focus();
    await page.keyboard.press('/');
    await page.waitForFunction(() => document.activeElement?.id === 'global-search');
    assert.deepEqual(await search.evaluate((input) => {
      const field = input as HTMLInputElement;
      return [field.selectionStart, field.selectionEnd];
    }), [0, 'palette inspiration'.length]);

    await search.fill('keyboard shortcut');
    await themeToggle.focus();
    await page.keyboard.press('Control+k');
    await page.waitForFunction(() => document.activeElement?.id === 'global-search');
    assert.deepEqual(await search.evaluate((input) => {
      const field = input as HTMLInputElement;
      return [field.selectionStart, field.selectionEnd];
    }), [0, 'keyboard shortcut'.length]);

    await search.fill('editable');
    await search.focus();
    await page.keyboard.press('/');
    assert.equal(await search.inputValue(), 'editable/');
    assert.equal(await search.evaluate((element) => element === document.activeElement), true);

    const altCases = ['Alt+/', 'Control+Alt+k'];
    for (const shortcut of altCases) {
      await themeToggle.focus();
      await page.keyboard.press(shortcut);
      assert.equal(await themeToggle.evaluate((element) => element === document.activeElement),
        true, shortcut + ' must not steal focus from the active control');
    }

    await themeToggle.focus();
    const composingDefaultPrevented = await page.evaluate(() => {
      const event = new KeyboardEvent('keydown', {
        key: '/',
        bubbles: true,
        cancelable: true,
        isComposing: true,
      });
      document.activeElement?.dispatchEvent(event as unknown as Event);
      return event.defaultPrevented;
    });
    assert.equal(composingDefaultPrevented, false);
    assert.equal(await themeToggle.evaluate((element) => element === document.activeElement), true,
      'composition events must not steal focus');

    await themeToggle.focus();
    const repeatDefaultPrevented = await page.evaluate(() => {
      const event = new KeyboardEvent('keydown', {
        key: '/',
        bubbles: true,
        cancelable: true,
        repeat: true,
      });
      document.activeElement?.dispatchEvent(event as unknown as Event);
      return event.defaultPrevented;
    });
    assert.equal(repeatDefaultPrevented, false);
    assert.equal(await themeToggle.evaluate((element) => element === document.activeElement), true,
      'repeated events must not steal focus');

    await page.setViewportSize({ width: 390, height: 844 });
    const sidebarToggle = page.locator('.sidebar-mobile-toggle');
    await sidebarToggle.click();
    await page.waitForFunction(() => document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'true');
    await page.waitForFunction(() => document.activeElement?.closest('#library-sidebar') !== null);
    await page.keyboard.press('/');
    await page.waitForFunction(() =>
      document.querySelector('.sidebar-mobile-toggle')?.getAttribute('aria-expanded') === 'false' &&
      document.activeElement?.id === 'global-search',
    );
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);
    assert.equal(await page.locator('html').evaluate((element) => element.hasAttribute('data-mobile-navigation-open')), false);
  } finally {
    await browser.close();
  }
}


async function verifySearchSubmitButtonContract(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

    const searchForm = page.locator('form.search-form');
    const searchButton = page.getByRole('button', { name: 'Search', exact: true });
    await searchButton.waitFor({ state: 'visible' });
    assert.equal(await searchButton.count(), 1, 'the Search-submit island exposes exactly one named button');

    const contract = await searchButton.evaluate((element) => {
      const button = element as HTMLButtonElement;
      const form = button.form;
      return {
        type: button.type,
        accessibleName: button.getAttribute('aria-label'),
        formOwned: Boolean(form && form.classList.contains('search-form')),
        formMethod: form?.method.toLowerCase() || '',
        hxGet: form?.getAttribute('hx-get') || '',
        hxTarget: form?.getAttribute('hx-target') || '',
        hxPushUrl: form?.getAttribute('hx-push-url') || '',
        widget: element.closest('[data-shadcn-widget]')?.getAttribute('data-shadcn-widget') || '',
      };
    });
    assert.deepEqual(contract, {
      type: 'submit',
      accessibleName: 'Search',
      formOwned: true,
      formMethod: 'get',
      hxGet: '/gallery',
      hxTarget: '#content-region',
      hxPushUrl: 'false',
      widget: 'search-submit',
    }, 'the React island preserves the canonical named-submit and owning-form contract');

    await page.locator('#global-search').evaluate((element) => {
      (element as HTMLInputElement).value = 'folio-renderer-contract-query';
    });
    const expectedEntries = await searchForm.evaluate((form) =>
      Array.from(new FormData(form as HTMLFormElement).entries()).map(([name, value]) => [name, String(value)] as [string, string]),
    );
    assert.ok(expectedEntries.some(([name, value]) =>
      name === 'q' && value === 'folio-renderer-contract-query'),
    'the actual search form includes the query before submit');

    const originalUrl = page.url();
    await page.evaluate(() => {
      const body = document.body;
      body.dataset.rendererContractSwap = 'pending';
      const listener = (event: Event) => {
        const detail = (event as unknown as CustomEvent<{ target?: Element }>).detail;
        const eventTarget = event.target instanceof Element ? event.target : null;
        if (detail?.target?.id !== 'content-region' && eventTarget?.id !== 'content-region') return;
        body.dataset.rendererContractSwap = 'done';
        body.removeEventListener('htmx:afterSwap', listener);
      };
      body.addEventListener('htmx:afterSwap', listener);
    });
    const responsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return response.request().method() === 'GET' &&
        url.pathname === '/gallery' &&
        url.searchParams.get('q') === 'folio-renderer-contract-query';
    });

    await searchButton.focus();
    await page.keyboard.press('Enter');
    const response = await responsePromise;
    assert.equal(response.status(), 200, 'the Search-submit button receives a successful HTMX gallery response');
    await page.waitForFunction(() => document.body.dataset.rendererContractSwap === 'done', null, { timeout: 10000 });

    const submittedParams = new URL(response.url()).searchParams;
    for (const [name, value] of expectedEntries) {
      if (value === '') continue;
      assert.ok(submittedParams.getAll(name).includes(value),
        'the Search-submit request preserves form field ' + name + '=' + value);
    }
    const cleanUrl = await page.locator('#content-region').getAttribute('data-clean-url');
    assert.ok(cleanUrl, 'the swapped gallery supplies its canonical clean URL');
    const expectedCleanUrl = new URL(cleanUrl, originalUrl).toString();
    await page.waitForFunction((expected) => window.location.href === expected, expectedCleanUrl, { timeout: 10000 });
    assert.equal(page.url(), expectedCleanUrl,
      'Folio applies the swapped gallery canonical URL after HTMX disables its own URL push');
    assert.equal(await page.getByRole('button', { name: 'Search', exact: true }).count(), 1,
      'the Search-submit island remains mounted after the HTMX content replacement');
  } finally {
    await browser.close();
  }
}


async function verifyWorkspaceToolbar(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

    const toolbar = page.getByRole('group', { name: 'Workspace controls' });
    await toolbar.waitFor({ state: 'visible' });
    await page.waitForSelector('.gallery-density');
    const galleryControlStyles = await page.evaluate(() =>
      ['.gallery-category-chip', '.gallery-sort-trigger', '.gallery-density',
        '.gallery-filter-trigger'].map((selector) => {
        const element = document.querySelector<HTMLElement>(selector);
        if (!element) return { selector, height: 0, radius: '' };
        const style = getComputedStyle(element);
        return { selector, height: element.getBoundingClientRect().height, radius: style.borderRadius };
      }),
    );
    assert.equal(galleryControlStyles.length, 4);
    const expectedControlHeights: Record<string, number> = {
      '.gallery-category-chip': 36,
      '.gallery-sort-trigger': 36,
      '.gallery-density': 36,
      '.gallery-layout-control': 36,
      '.gallery-filter-trigger': 40,
    };
    for (const control of galleryControlStyles) {
      assert.equal(control.height, expectedControlHeights[control.selector],
        control.selector + ' keeps its documented gallery control height');
      assert.equal(control.radius, '999px', control.selector + ' uses the shared pill shape');
    }

    const filterSurface = await page.locator('.gallery-filter-trigger').evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      border: getComputedStyle(element).borderColor,
    }));
    const densitySurface = await page.locator('.gallery-density').evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      border: getComputedStyle(element).borderColor,
    }));
    assert.deepEqual(filterSurface, densitySurface,
      'Filters shares the density control background and border treatment');

    const categoryLabels = await page.locator('.gallery-category-chip').evaluateAll((elements) =>
      elements.map((element) => ({
        visible: element.querySelector('.gallery-category-label')?.textContent?.trim() ?? '',
        title: element.getAttribute('title') ?? '',
        accessibleName: element.getAttribute('aria-label') ?? '',
      })),
    );
    assert.ok(categoryLabels.length > 0, 'the gallery exposes category shortcuts');
    assert.ok(categoryLabels.every(({ visible, title, accessibleName }) =>
      visible.length > 0 && visible === title && visible === accessibleName),
    'category labels match their visible text, title and accessible name');

    assert.equal(await page.locator('.gallery-layout-control').count(), 0,
      'the gallery does not expose a second Masonry/Grid mode switch');

    await page.locator('.gallery-category-rail').evaluate((rail) => {
      const track = rail.querySelector<HTMLElement>('.gallery-category-track');
      const source = track?.querySelector<HTMLAnchorElement>('.gallery-category-chip');
      if (!track || !source) throw new Error('Category rail needs at least one source chip');
      for (let index = 0; index < 12; index += 1) {
        const clone = source.cloneNode(true) as HTMLAnchorElement;
        const label = 'Visual QA category ' + (index + 1);
        clone.href = '#visual-qa-category-' + index;
        clone.title = label;
        clone.setAttribute('aria-label', label);
        const text = clone.querySelector<HTMLElement>('.gallery-category-label');
        if (!text) throw new Error('Category chip needs a visible label element');
        text.textContent = label;
        track.append(clone);
      }
    });
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
    );
    const categoryRail = page.locator('.gallery-category-rail');
    // Add deterministic overflow so the start/middle/end veil states do not depend
    // on how many user categories happen to exist in the CI fixture.
    await categoryRail.evaluate((rail) => {
      const track = rail.querySelector<HTMLElement>('.gallery-category-track');
      const source = track?.querySelector<HTMLAnchorElement>('.gallery-category-chip');
      if (!track || !source) throw new Error('Category rail needs a source chip for overflow tests');
      for (let index = 0; index < 12; index += 1) {
        const clone = source.cloneNode(true) as HTMLAnchorElement;
        const label = 'Visual QA category ' + (index + 1);
        clone.href = '#visual-qa-category-' + index;
        clone.title = label;
        clone.setAttribute('aria-label', label);
        const text = clone.querySelector<HTMLElement>('.gallery-category-label');
        if (!text) throw new Error('Category chip needs a visible label element');
        text.textContent = label;
        track.append(clone);
      }
    });
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
    );
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      if (!rail) return false;
      const leading = Number.parseFloat(getComputedStyle(rail, '::before').opacity);
      const trailing = Number.parseFloat(getComputedStyle(rail, '::after').opacity);
      return leading <= 0.01 && trailing >= 0.99;
    });
    const initialEdgeGeometry = await categoryRail.evaluate((rail) => {
      const scroll = rail.querySelector<HTMLElement>('.gallery-category-scroll')!;
      const chip = rail.querySelector<HTMLElement>('.gallery-category-chip')!;
      const arrow = rail.querySelector<HTMLElement>('[data-category-scroll="right"]')!;
      const glyph = arrow.querySelector<HTMLElement>('.material-symbols-outlined')!;
      const leftArrow = rail.querySelector<HTMLElement>('[data-category-scroll="left"]')!;
      const before = getComputedStyle(rail, '::before');
      const after = getComputedStyle(rail, '::after');
      const rightArrowStyle = getComputedStyle(arrow);
      const leftArrowStyle = getComputedStyle(leftArrow);
      const centerY = (element: Element) => {
        const box = element.getBoundingClientRect();
        return box.top + box.height / 2;
      };
      return {
        paddingTop: getComputedStyle(scroll).paddingTop,
        paddingBottom: getComputedStyle(scroll).paddingBottom,
        chipCenterY: centerY(chip),
        arrowCenterY: centerY(arrow),
        glyphCenterY: centerY(glyph),
        glyphWidth: glyph.getBoundingClientRect().width,
        glyphHeight: glyph.getBoundingClientRect().height,
        rightArrowWidth: arrow.getBoundingClientRect().width,
        leftArrowWidth: leftArrow.getBoundingClientRect().width,
        beforeWidth: Number.parseFloat(before.width),
        beforeOpacity: before.opacity,
        afterOpacity: after.opacity,
        afterWidth: Number.parseFloat(after.width),
        afterBackdropFilter: after.backdropFilter,
        beforeBackground: before.backgroundImage,
        beforeMaskImage: before.maskImage,
        afterMaskImage: after.maskImage,
        rightArrowOpacity: rightArrowStyle.opacity,
        rightArrowPointerEvents: rightArrowStyle.pointerEvents,
        leftArrowOpacity: leftArrowStyle.opacity,
        leftArrowPointerEvents: leftArrowStyle.pointerEvents,
        beforePointerEvents: before.pointerEvents,
        afterPointerEvents: after.pointerEvents,
      };
    });
    assert.equal(initialEdgeGeometry.paddingTop, initialEdgeGeometry.paddingBottom,
      'the category viewport keeps symmetric vertical padding');
    assert.ok(Math.abs(initialEdgeGeometry.arrowCenterY - initialEdgeGeometry.chipCenterY) <= 1,
      'the arrow button centre follows the visible chip-row centreline within one CSS pixel');
    assert.ok(Math.abs(initialEdgeGeometry.glyphCenterY - initialEdgeGeometry.arrowCenterY) <= 1,
      'the arrow glyph is optically centred in its button hit target');
    assert.ok(initialEdgeGeometry.glyphWidth >= 18 && initialEdgeGeometry.glyphWidth <= 20 &&
      initialEdgeGeometry.glyphHeight >= 18 && initialEdgeGeometry.glyphHeight <= 20,
    'the Material Symbols arrow uses a deterministic square icon box');
    assert.equal(initialEdgeGeometry.beforeWidth, 64,
      'the leading edge veil uses the wider fade span');
    assert.equal(initialEdgeGeometry.afterWidth, 64,
      'the trailing edge veil uses the wider fade span');
    assert.ok(initialEdgeGeometry.beforeWidth > Math.max(initialEdgeGeometry.leftArrowWidth, 44),
      'the leading veil extends beyond the full coarse-pointer arrow target');
    assert.ok(initialEdgeGeometry.afterWidth > Math.max(initialEdgeGeometry.rightArrowWidth, 44),
      'the trailing veil extends beyond the full coarse-pointer arrow target');
    assert.match(initialEdgeGeometry.afterBackdropFilter, /blur\(/,
      'the visible edge veil applies a real backdrop blur');
    assert.match(initialEdgeGeometry.beforeBackground, /linear-gradient/,
      'the edge veil keeps a theme-aware gradient fallback');
    assert.equal(initialEdgeGeometry.beforePointerEvents, 'none');
    assert.equal(initialEdgeGeometry.afterPointerEvents, 'none');
    assert.ok(Number(initialEdgeGeometry.rightArrowOpacity) > 0.99,
      'the available next arrow is visible before hover or focus');
    assert.equal(initialEdgeGeometry.rightArrowPointerEvents, 'auto',
      'the available next arrow is immediately operable');
    assert.equal(initialEdgeGeometry.leftArrowOpacity, '0',
      'the unavailable previous arrow stays hidden at the scroll start');
    assert.equal(initialEdgeGeometry.leftArrowPointerEvents, 'none',
      'the unavailable previous arrow cannot intercept pointer input');
    assert.match(initialEdgeGeometry.beforeMaskImage, /linear-gradient/,
      'the leading veil fades its backdrop treatment with a directional mask');
    assert.match(initialEdgeGeometry.afterMaskImage, /linear-gradient/,
      'the trailing veil fades its backdrop treatment with a directional mask');
    assert.equal(Number(initialEdgeGeometry.beforeOpacity), 0,
      'the leading veil stays hidden at the scroll start');
    assert.ok(Number(initialEdgeGeometry.afterOpacity) > 0,
      'the trailing veil appears when more categories are available');

    const rightCategoryArrow = page.locator('[data-category-scroll="right"]');
    const leftCategoryArrow = page.locator('[data-category-scroll="left"]');
    const firstCategoryChip = categoryRail.locator('.gallery-category-chip').first();
    await firstCategoryChip.focus();
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      return Boolean(rail &&
        Number(getComputedStyle(rail, '::before').opacity) <= 0.01 &&
        Number(getComputedStyle(rail, '::after').opacity) <= 0.01);
    });
    const focusedChipEdges = await categoryRail.evaluate((rail) => ({
      leading: getComputedStyle(rail, '::before').opacity,
      trailing: getComputedStyle(rail, '::after').opacity,
    }));
    assert.ok(Number(focusedChipEdges.leading) <= 0.01,
      'the leading veil does not obscure a focused category chip');
    assert.ok(Number(focusedChipEdges.trailing) <= 0.01,
      'the trailing veil does not obscure a focused category chip');

    await rightCategoryArrow.focus();
    await page.waitForFunction(() => {
      const arrow = document.querySelector<HTMLElement>('[data-category-scroll="right"]');
      return Boolean(arrow && Number.parseFloat(getComputedStyle(arrow).opacity) > 0);
    });
    await rightCategoryArrow.click();
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
      return Boolean(scroll && scroll.scrollLeft > 0 &&
        rail?.dataset.canScrollStart === 'true' &&
        rail.dataset.canScrollEnd === 'true' &&
        Number.parseFloat(getComputedStyle(rail, '::before').opacity) >= 0.99 &&
        Number.parseFloat(getComputedStyle(rail, '::after').opacity) >= 0.99);
    });
    const middleEdges = await categoryRail.evaluate((rail) => ({
      leading: getComputedStyle(rail, '::before').opacity,
      trailing: getComputedStyle(rail, '::after').opacity,
    }));
    assert.ok(Number(middleEdges.leading) > 0 && Number(middleEdges.trailing) > 0,
      'both edge veils appear while the rail is between its start and end');

    await leftCategoryArrow.click();
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
      return Boolean(scroll && scroll.scrollLeft <= 1 && rail?.dataset.canScrollStart === 'false');
    });

    // Set the rail directly to its physical end/start for deterministic state coverage;
    // the adjacent tests above already verify that the native arrow scroll action works.
    await page.evaluate(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
      if (!rail || !scroll) return;
      scroll.scrollLeft = scroll.scrollWidth;
      scroll.dispatchEvent(new Event('scroll'));
    });
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
      return Boolean(scroll && rail?.dataset.canScrollStart === 'true' &&
        rail.dataset.canScrollEnd === 'false');
    });
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      return Boolean(rail &&
        Number.parseFloat(getComputedStyle(rail, '::before').opacity) >= 0.99 &&
        Number.parseFloat(getComputedStyle(rail, '::after').opacity) <= 0.01);
    });
    const endEdges = await categoryRail.evaluate((rail) => ({
      leading: getComputedStyle(rail, '::before').opacity,
      trailing: getComputedStyle(rail, '::after').opacity,
    }));
    assert.ok(Number(endEdges.leading) >= 0.99 && Number(endEdges.trailing) <= 0.01,
      'only the leading veil remains at the scroll end');

    await page.evaluate(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
      if (!rail || !scroll) return;
      scroll.scrollLeft = 0;
      scroll.dispatchEvent(new Event('scroll'));
    });
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
      return Boolean(scroll && scroll.scrollLeft <= 1 &&
        rail?.dataset.canScrollStart === 'false' &&
        rail.dataset.canScrollEnd === 'true');
    });
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      return Boolean(rail &&
        Number.parseFloat(getComputedStyle(rail, '::before').opacity) <= 0.01 &&
        Number.parseFloat(getComputedStyle(rail, '::after').opacity) >= 0.99);
    });
    const startEdges = await categoryRail.evaluate((rail) => ({
      leading: getComputedStyle(rail, '::before').opacity,
      trailing: getComputedStyle(rail, '::after').opacity,
    }));
    assert.ok(Number(startEdges.leading) <= 0.01);
    assert.ok(Number(startEdges.trailing) >= 0.99,
      'only the trailing veil remains at the scroll start');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reducedRailMotion = await categoryRail.evaluate((rail) => ({
      scrollBehavior: getComputedStyle(rail.querySelector('.gallery-category-scroll')!).scrollBehavior,
      veilTransition: getComputedStyle(rail, '::after').transitionDuration,
      arrowTransition: getComputedStyle(rail.querySelector('[data-category-scroll="right"]')!).transitionDuration,
    }));
    assert.equal(reducedRailMotion.scrollBehavior, 'auto',
      'reduced motion disables smooth category scrolling');
    assert.ok(Number.parseFloat(reducedRailMotion.veilTransition) <= 0.001,
      'reduced motion removes decorative edge-veil transitions within browser style quantization');
    assert.ok(Number.parseFloat(reducedRailMotion.arrowTransition) <= 0.001,
      'reduced motion removes arrow reveal transitions within browser style quantization');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const railTrack = categoryRail.locator('.gallery-category-track');
    const overflowMarkup = await railTrack.innerHTML();
    await railTrack.evaluate((track) => {
      const firstChip = track.querySelector('.gallery-category-chip');
      if (!firstChip) throw new Error('Category rail needs a chip for no-overflow verification');
      track.replaceChildren(firstChip.cloneNode(true));
    });
    await page.waitForFunction(() => {
      const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
      return rail?.dataset.hasOverflow === 'false' &&
        rail.dataset.canScrollStart === 'false' &&
        rail.dataset.canScrollEnd === 'false' &&
        Number.parseFloat(getComputedStyle(rail, '::before').opacity) <= 0.01 &&
        Number.parseFloat(getComputedStyle(rail, '::after').opacity) <= 0.01;
    });
    const noOverflowArrows = await categoryRail.evaluate((rail) => ({
      left: rail.querySelector<HTMLButtonElement>('[data-category-scroll="left"]')?.disabled,
      right: rail.querySelector<HTMLButtonElement>('[data-category-scroll="right"]')?.disabled,
    }));
    assert.equal(noOverflowArrows.left, true, 'no-overflow disables the leading arrow');
    assert.equal(noOverflowArrows.right, true, 'no-overflow disables the trailing arrow');
    await railTrack.evaluate((track, markup) => { track.innerHTML = markup; }, overflowMarkup);
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
    );

    const previousRailTheme = await page.locator('html').getAttribute('data-theme');
    const railThemeBackgrounds = await categoryRail.evaluate((rail, previousTheme) => {
      document.documentElement.dataset.theme = 'light';
      const light = getComputedStyle(rail, '::after').backgroundImage;
      document.documentElement.dataset.theme = 'dark';
      const dark = getComputedStyle(rail, '::after').backgroundImage;
      if (previousTheme === null) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = previousTheme;
      return { light, dark };
    }, previousRailTheme);
    assert.notEqual(railThemeBackgrounds.light, railThemeBackgrounds.dark,
      'category edge veil colours follow light and dark surface tokens');

    await page.emulateMedia({ forcedColors: 'active' });
    const forcedRailStyles = await categoryRail.evaluate((rail) => ({
      leadingDisplay: getComputedStyle(rail, '::before').display,
      trailingDisplay: getComputedStyle(rail, '::after').display,
      arrowBorder: getComputedStyle(rail.querySelector('[data-category-scroll="left"]')!).borderColor,
    }));
    assert.equal(forcedRailStyles.leadingDisplay, 'none');
    assert.equal(forcedRailStyles.trailingDisplay, 'none');
    assert.notEqual(forcedRailStyles.arrowBorder, 'rgba(0, 0, 0, 0)',
      'forced colours preserve a visible arrow boundary');
    await page.emulateMedia({ forcedColors: 'none' });

    for (const width of [640, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => {
        const rail = document.querySelector<HTMLElement>('.gallery-category-rail');
        const scroll = rail?.querySelector<HTMLElement>('.gallery-category-scroll');
        return Boolean(rail && scroll && scroll.clientWidth > 0);
      });
      const narrowRail = await categoryRail.evaluate((rail) => {
        const toolbar = rail.closest<HTMLElement>('.gallery-toolbar')!;
        const scroll = rail.querySelector<HTMLElement>('.gallery-category-scroll')!;
        const track = rail.querySelector<HTMLElement>('.gallery-category-track')!;
        const chips = Array.from(track.querySelectorAll<HTMLElement>('.gallery-category-chip'));
        const firstTop = chips[0]?.getBoundingClientRect().top ?? 0;
        return {
          toolbarWrap: getComputedStyle(toolbar).flexWrap,
          trackWrap: getComputedStyle(track).flexWrap,
          chipsStayOnOneRow: chips.every((chip) => Math.abs(chip.getBoundingClientRect().top - firstTop) <= 1),
          scrollWidth: scroll.scrollWidth,
          clientWidth: scroll.clientWidth,
        };
      });
      assert.equal(narrowRail.toolbarWrap, 'nowrap');
      assert.equal(narrowRail.trackWrap, 'nowrap');
      assert.equal(narrowRail.chipsStayOnOneRow, true);
      assert.ok(narrowRail.scrollWidth > narrowRail.clientWidth,
        'category chips remain horizontally scrollable at narrow/zoom-equivalent widths');
    }
    await page.setViewportSize({ width: 1280, height: 900 });

    const touchPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      await touchPage.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
      const touchRail = touchPage.locator('.gallery-category-rail');
      await touchRail.evaluate((rail) => {
        const track = rail.querySelector<HTMLElement>('.gallery-category-track');
        const source = track?.querySelector<HTMLAnchorElement>('.gallery-category-chip');
        if (!track || !source) throw new Error('Touch category rail needs a source chip');
        for (let index = 0; index < 12; index += 1) {
          const clone = source.cloneNode(true) as HTMLAnchorElement;
          const label = 'Touch QA category ' + (index + 1);
          clone.href = '#touch-category-' + index;
          clone.title = label;
          clone.setAttribute('aria-label', label);
          const text = clone.querySelector<HTMLElement>('.gallery-category-label');
          if (!text) throw new Error('Touch category chip needs a visible label');
          text.textContent = label;
          track.append(clone);
        }
      });
      await touchPage.waitForFunction(() =>
        document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
      );
      const touchArrowGeometry = await touchRail.evaluate((rail) => {
        const chip = rail.querySelector<HTMLElement>('.gallery-category-chip')!.getBoundingClientRect();
        const chipCentreY = chip.top + chip.height / 2;
        return ['left', 'right'].map((direction) => {
          const button = rail.querySelector<HTMLButtonElement>('[data-category-scroll="' + direction + '"]')!;
          const icon = button.querySelector<HTMLElement>('.material-symbols-outlined')!;
          const buttonBounds = button.getBoundingClientRect();
          const iconBounds = icon.getBoundingClientRect();
          return {
            buttonWidth: buttonBounds.width,
            buttonHeight: buttonBounds.height,
            buttonCentreY: buttonBounds.top + buttonBounds.height / 2,
            iconCentreY: iconBounds.top + iconBounds.height / 2,
            iconWidth: iconBounds.width,
            iconHeight: iconBounds.height,
            chipCentreY,
          };
        });
      });
      for (const geometry of touchArrowGeometry) {
        assert.equal(geometry.buttonWidth, 44);
        assert.equal(geometry.buttonHeight, 44);
        assert.ok(Math.abs(geometry.buttonCentreY - geometry.chipCentreY) <= 1);
        assert.ok(Math.abs(geometry.iconCentreY - geometry.buttonCentreY) <= 1);
        assert.ok(geometry.iconWidth >= 18 && geometry.iconWidth <= 20);
        assert.ok(geometry.iconHeight >= 18 && geometry.iconHeight <= 20);
      }
      const touchScroll = await touchRail.locator('.gallery-category-scroll').evaluate((scroll) => ({
        overflowX: getComputedStyle(scroll).overflowX,
        touchAction: getComputedStyle(scroll).touchAction,
      }));
      assert.equal(touchScroll.overflowX, 'auto');
      assert.notEqual(touchScroll.touchAction, 'none',
        'native touch swipe remains available on the category viewport');
    } finally {
      await touchPage.close();
    }
    await page.locator('#category-links').evaluate((container) => {
      const link = document.createElement('a');
      link.className = 'category-link is-active';
      link.href = '#visual-qa-category';
      link.setAttribute('aria-current', 'page');
      link.textContent = 'Visual QA category';
      container.append(link);
    });
    const selectedCategory = page.locator('#category-links .category-link.is-active').last();
    await selectedCategory.waitFor({ state: 'visible' });
    const assertSelectedCategoryAppearance = async (): Promise<void> => {
      await page.waitForFunction(() => {
        const element = document.querySelector<HTMLElement>('#category-links .category-link.is-active:last-child');
        if (!element) return false;
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--sidebar-active)';
        probe.style.color = 'var(--sidebar-active-ink)';
        document.body.append(probe);
        const expectedStyle = getComputedStyle(probe);
        const actualStyle = getComputedStyle(element);
        const settled = actualStyle.backgroundColor === expectedStyle.backgroundColor &&
          actualStyle.color === expectedStyle.color;
        probe.remove();
        return settled;
      });
      const expected = await selectedCategory.evaluate((element) => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--sidebar-active)';
        probe.style.color = 'var(--sidebar-active-ink)';
        document.body.append(probe);
        const expectedStyle = getComputedStyle(probe);
        const actualStyle = getComputedStyle(element);
        const result = {
          background: actualStyle.backgroundColor,
          foreground: actualStyle.color,
          expectedBackground: expectedStyle.backgroundColor,
          expectedForeground: expectedStyle.color,
        };
        probe.remove();
        return result;
      });
      assert.equal(expected.background, expected.expectedBackground, 'selected category uses the sidebar active surface');
      assert.equal(expected.foreground, expected.expectedForeground, 'selected category uses the sidebar active text token');
      await selectedCategory.hover();
      assert.equal(
        await selectedCategory.evaluate((element) => getComputedStyle(element).backgroundColor),
        expected.expectedBackground,
        'hovering a selected category must not replace its selected surface',
      );
      await page.mouse.move(0, 0);
    };
    await assertSelectedCategoryAppearance();
    assert.equal(await toolbar.getByRole('button').count(), 3);
    assert.equal(await page.getByRole('search').count(), 1);
    assert.equal(await toolbar.evaluate((element) => {
      const search = element.parentElement?.querySelector('[role="search"]');
      return Boolean(search && (search.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
    }), true, 'workspace controls follow global search in the topbar');
    assert.deepEqual(await toolbar.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        display: style.display,
        alignItems: style.alignItems,
        borderInlineStartWidth: style.borderInlineStartWidth,
      };
    }), {
      display: 'flex',
      alignItems: 'center',
      borderInlineStartWidth: '1px',
    }, 'workspace controls retain their aligned utility group and separator');

    const grayscale = toolbar.locator('[data-grayscale-toggle]');
    assert.equal(await grayscale.getAttribute('aria-label'), 'Toggle grayscale preview');
    assert.equal(await grayscale.getAttribute('aria-pressed'), 'false');
    await grayscale.click();
    await page.waitForFunction(() =>
      document.documentElement.dataset.grayscalePreview === 'true' &&
      document.querySelector('[data-grayscale-toggle]')?.getAttribute('aria-pressed') === 'true',
    );
    await grayscale.click();
    await page.waitForFunction(() =>
      document.documentElement.dataset.grayscalePreview === 'false' &&
      document.querySelector('[data-grayscale-toggle]')?.getAttribute('aria-pressed') === 'false',
    );

    const theme = toolbar.locator('[data-theme-toggle]');
    const themeColorMeta = page.locator('meta[name="theme-color"]');
    const canvasColor = () => page.locator('html').evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--canvas').trim(),
    );
    assert.equal(await theme.getAttribute('aria-pressed'), 'false');
    assert.equal(await theme.getAttribute('aria-label'), 'Switch to dark appearance');
    assert.equal(await themeColorMeta.getAttribute('content'), await canvasColor());
    await theme.click();
    await page.waitForFunction(() => {
      const canvas = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
      return document.documentElement.dataset.theme === 'dark' &&
        document.querySelector('[data-theme-toggle]')?.getAttribute('aria-pressed') === 'true' &&
        document.querySelector('[data-theme-toggle]')?.getAttribute('aria-label') === 'Switch to light appearance' &&
        document.querySelector('meta[name="theme-color"]')?.getAttribute('content') === canvas;
    });
    await assertSelectedCategoryAppearance();
    await theme.click();
    await page.waitForFunction(() => {
      const canvas = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
      return document.documentElement.dataset.theme === 'light' &&
        document.querySelector('[data-theme-toggle]')?.getAttribute('aria-pressed') === 'false' &&
        document.querySelector('[data-theme-toggle]')?.getAttribute('aria-label') === 'Switch to dark appearance' &&
        document.querySelector('meta[name="theme-color"]')?.getAttribute('content') === canvas;
    });
    await assertSelectedCategoryAppearance();

    const sortTrigger = page.locator('[data-gallery-sort-trigger]');
    await sortTrigger.click();
    await page.waitForFunction(() =>
      document.querySelector('#gallery-sort-options')?.matches(':popover-open') === true,
    );
    await assertPopoverOriginMatchesAnchor(page, '#gallery-sort-options', '[data-gallery-sort-trigger]');
    await sortTrigger.click();
    await page.waitForFunction(() =>
      document.querySelector('#gallery-sort-options')?.matches(':popover-open') === false,
    );

    const notifications = toolbar.getByRole('button', { name: 'Notifications' });
    assert.equal(await notifications.getAttribute('aria-controls'), 'notification-region');
    assert.equal(await notifications.getAttribute('aria-expanded'), 'false');
    await notifications.click();
    await page.waitForFunction(() =>
      document.querySelector('#notification-region')?.matches(':popover-open') === true &&
      document.querySelector('[data-notification-toggle]')?.getAttribute('aria-expanded') === 'true',
    );
    await assertPopoverOriginMatchesAnchor(page, '#notification-region', '[data-notification-toggle]');
    await notifications.click();
    await page.waitForFunction(() =>
      document.querySelector('#notification-region')?.matches(':popover-open') === false &&
      document.querySelector('[data-notification-toggle]')?.getAttribute('aria-expanded') === 'false',
    );

    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      const mobilePage = await mobileContext.newPage();
      await mobilePage.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
      await mobilePage.waitForSelector('.gallery-category-rail');
      await mobilePage.locator('.gallery-category-rail').evaluate((rail) => {
        const track = rail.querySelector<HTMLElement>('.gallery-category-track');
        const source = track?.querySelector<HTMLAnchorElement>('.gallery-category-chip');
        if (!track || !source) throw new Error('Mobile category rail needs one source chip');
        for (let index = 0; index < 12; index += 1) {
          const clone = source.cloneNode(true) as HTMLAnchorElement;
          const label = 'Touch QA category ' + (index + 1);
          clone.href = '#touch-qa-category-' + index;
          clone.title = label;
          clone.setAttribute('aria-label', label);
          clone.querySelector<HTMLElement>('.gallery-category-label')!.textContent = label;
          track.append(clone);
        }
      });
      await mobilePage.waitForFunction(() =>
        document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
      );
      const mobileArrowSizes = await mobilePage.locator('.gallery-category-scroll-arrow').evaluateAll((arrows) =>
        arrows.map((arrow) => {
          const box = arrow.getBoundingClientRect();
          return { width: box.width, height: box.height };
        }),
      );
      const mobileVeilWidths = await mobilePage.locator('.gallery-category-rail').evaluate((rail) => ({
        leading: Number.parseFloat(getComputedStyle(rail, '::before').width),
        trailing: Number.parseFloat(getComputedStyle(rail, '::after').width),
      }));
      assert.equal(mobileArrowSizes.length, 2);
      assert.ok(mobileArrowSizes.every(({ width, height }) => width >= 44 && height >= 44),
        'coarse-pointer category arrows retain 44px minimum hit targets');
      assert.ok(mobileVeilWidths.leading > mobileArrowSizes[0].width &&
        mobileVeilWidths.trailing > mobileArrowSizes[1].width,
      'edge veils extend beyond both 44px coarse-pointer arrow targets');
      assert.equal(
        await mobilePage.locator('.gallery-category-scroll').evaluate((scroll) => getComputedStyle(scroll).overflowX),
        'auto',
        'mobile category navigation remains natively swipe-scrollable',
      );
    } finally {
      await mobileContext.close();
    }
  } finally {
    await browser.close();
  }
}


async function verifyAccountMenuInteractions(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    const trigger = page.locator('[data-account-trigger]');
    const popover = page.locator('[data-account-popover]');
    assert.equal(await trigger.isVisible(), true);
    assert.equal(await page.locator('#library-sidebar .sidebar-bottom, #library-sidebar .source-status').count(), 0);
    assert.equal(await page.locator('#library-sidebar a[href="/settings"]').count(), 0);
    assert.equal(await page.locator('.topbar-utilities form[action="/logout"]').count(), 0);
    const triggerBox = await trigger.boundingBox();
    assert.ok(triggerBox);
    assert.equal(triggerBox.width, 44);
    assert.equal(triggerBox.height, 44);

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('#account-menu')?.matches(':popover-open'));
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assert.match(await popover.innerText(), /Local workspace/);
    assert.equal(await popover.locator('a[href="/settings"]').count(), 1);
    assert.equal(await popover.locator('form[action="/logout"]').count(), 0);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#account-menu')?.matches(':popover-open'));
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await trigger.evaluate((element) => document.activeElement === element), true,
      'Escape returns focus to the Account trigger');

    await trigger.click();
    await trigger.click();
    await page.waitForFunction(() => !document.querySelector('#account-menu')?.matches(':popover-open'));
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false',
      'the Account trigger toggles an already-open popover closed');

    await trigger.click();
    await page.locator('#content-region').click({ position: { x: 16, y: 16 } });
    await page.waitForFunction(() => !document.querySelector('#account-menu')?.matches(':popover-open'));
    await page.waitForFunction(() => document.querySelector('[data-account-trigger]')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false',
      'outside interaction light-dismisses the account popover and synchronizes its trigger state');

    await trigger.click();
    await popover.locator('a[href="/settings"]').click();
    await page.waitForURL((url) => url.pathname === '/settings');
    assert.match(await page.locator('body').innerText(), /Libraries/i);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    const mobileTrigger = page.locator('[data-account-trigger]');
    const mobileBox = await mobileTrigger.boundingBox();
    assert.ok(mobileBox);
    assert.equal(mobileBox.width, 44);
    assert.equal(mobileBox.height, 44);
    await mobileTrigger.click();
    const mobilePopover = page.locator('[data-account-popover]');
    await page.waitForFunction(() => document.querySelector('#account-menu')?.matches(':popover-open'));
    const bounds = await mobilePopover.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
    });
    assert.ok(bounds.left >= -1 && bounds.right <= 391, 'popover remains within mobile viewport width');
    assert.ok(bounds.top >= 0 && bounds.bottom <= 844, 'popover remains within mobile viewport height');
    assert.ok(bounds.width <= 366);
    assert.ok(await mobilePopover.locator('.account-menu-item').first().evaluate((element) =>
      (element as HTMLElement).offsetHeight >= 44,
    ), 'account actions retain 44px layout touch targets outside the entrance transform');
  } finally {
    await browser.close();
  }
}


async function verifyDesktopShell(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.category-link');
    await page.mouse.move(1000, 120);

    const expanded = await page.evaluate(() => {
      const rect = (selector: string) => {
        const value = document.querySelector(selector)!.getBoundingClientRect();
        return { x: value.x, y: value.y, width: value.width, height: value.height };
      };
      const nav = document.querySelector('.sidebar-nav')!;
      const buttons = Array.from(document.querySelectorAll<HTMLElement>('.topbar .icon-button')).filter((button) => button.getClientRects().length > 0);
      return {
        sidebar: getComputedStyle(document.querySelector('.sidebar')!).backgroundColor,
        sidebarText: getComputedStyle(document.querySelector('.sidebar')!).color,
        brand: rect('.brand-row'),
        logo: rect('.brand-logo-full--light'),
        projectAction: rect('.sidebar-project-add'),
        topbar: rect('.topbar'),
        searchWidth: rect('.search-form').width,
        headerButtons: buttons.map((button) => {
          const box = button.getBoundingClientRect();
          return { width: box.width, height: box.height, radius: getComputedStyle(button).borderRadius };
        }),
        documentClientHeight: document.documentElement.clientHeight,
        documentScrollHeight: document.documentElement.scrollHeight,
        bodyClientHeight: document.body.clientHeight,
        bodyScrollHeight: document.body.scrollHeight,
        contentOverflowY: getComputedStyle(document.querySelector('#content-region')!).overflowY,
        scrollbarWidth: getComputedStyle(nav).getPropertyValue('scrollbar-width'),
        webkitScrollbarWidth: getComputedStyle(nav, '::-webkit-scrollbar').width,
        toggleIcon: document.querySelector('.sidebar-collapse-toggle .material-symbols-outlined')?.textContent,
        sidebarCollapse: rect('.sidebar-collapse-toggle'),
        sidebarCollapseRadius: getComputedStyle(document.querySelector('.sidebar-collapse-toggle')!).borderRadius,
      };
    });

    assert.ok(expanded.documentScrollHeight <= expanded.documentClientHeight + 1, 'the outer document must not create a redundant vertical scrollbar');
    assert.ok(expanded.bodyScrollHeight <= expanded.bodyClientHeight + 1, 'the desktop body must remain viewport-locked');
    assert.equal(expanded.contentOverflowY, 'auto', 'the content pane owns vertical scrolling');
    assert.equal(expanded.sidebar, 'rgb(244, 244, 244)');
    assert.equal(expanded.sidebarText, 'rgb(40, 42, 48)');
    assert.equal(expanded.brand.height, 70);
    assert.equal(expanded.topbar.height, 70);
    assert.equal(expanded.brand.y, expanded.topbar.y);
    assert.ok(expanded.logo.height > 0 && expanded.logo.height <= 54);
    assert.equal(expanded.projectAction.width, 28);
    assert.equal(expanded.projectAction.height, 28);
    assert.ok(expanded.searchWidth <= 520, 'global search remains compact on wide screens');
    assert.ok(expanded.headerButtons.length >= 3);
    assert.ok(expanded.headerButtons.every((button) =>
      button.width === 44 && button.height === 44 && button.radius === '999px',
    ), 'topbar icon actions share one 44px circular shape');
    assert.equal(expanded.scrollbarWidth, 'thin');
    assert.equal(expanded.webkitScrollbarWidth, '3px', 'idle scrollbar is only 3px wide');
    assert.equal(expanded.toggleIcon, 'left_panel_close');
    assert.equal(expanded.sidebarCollapse.width, 36);
    assert.equal(expanded.sidebarCollapse.height, 36);
    assert.equal(expanded.sidebarCollapseRadius, '999px');
    assert.ok(expanded.sidebarCollapse.x > expanded.logo.x + expanded.logo.width - 1,
      'desktop collapse control sits after the full wordmark in the sidebar brand row');

    await page.mouse.move(1000, 120);
    const idleThumb = await page.locator('.sidebar-nav').evaluate((element) =>
      getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor,
    );
    await page.locator('.sidebar').hover();
    const hoveredScrollbarWidth = await page.locator('.sidebar-nav').evaluate((element) =>
      getComputedStyle(element, '::-webkit-scrollbar').width,
    );
    const hoveredThumb = await page.locator('.sidebar-nav').evaluate((element) =>
      getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor,
    );
    assert.equal(hoveredScrollbarWidth, '6px', 'scrollbar widens only while the sidebar is hovered');
    assert.notEqual(hoveredThumb, idleThumb, 'scrollbar thumb appears on hover');

    await page.evaluate(() => {
      const nav = document.querySelector('.sidebar-nav')!;
      const fixture = document.createElement('div');
      fixture.className = 'sidebar-collapse-fixture';
      fixture.innerHTML = `
        <div class="sidebar-project-row">
          <a class="sidebar-project-link" href="#">
            <span class="material-symbols-outlined sidebar-project-icon">folder</span>
            <span class="sidebar-project-name">Fixture project</span>
          </a>
        </div>
        <details class="sidebar-archived-projects">
          <summary>
            <span class="material-symbols-outlined">archive</span>
            <span class="sidebar-archived-label">Archived projects</span>
            <span class="material-symbols-outlined sidebar-archived-chevron">chevron_right</span>
          </summary>
        </details>`;
      nav.append(fixture);
    });

    await page.locator('.sidebar-collapse-toggle').click();
    await page.waitForFunction(() =>
      getComputedStyle(document.querySelector('.app-shell')!).gridTemplateColumns.startsWith('86px'),
      { timeout: 3000 },
    );
    const collapsed = await page.evaluate(() => {
      const metrics = (selector: string) => {
        const element = document.querySelector(selector)!;
        const box = element.getBoundingClientRect();
        return { x: box.x, right: box.right, width: box.width, height: box.height, radius: getComputedStyle(element).borderRadius };
      };
      const iconLeft = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().left;
      return {
        sidebar: metrics('.sidebar'),
        rootCollapsed: document.documentElement.dataset.sidebarCollapsed,
        viewportWidth: window.innerWidth,
        desktopMediaMatches: matchMedia('(min-width: 761px)').matches,
        shellSidebarWidth: getComputedStyle(document.querySelector('.app-shell')!).getPropertyValue('--sidebar-width').trim(),
        shellGridColumns: getComputedStyle(document.querySelector('.app-shell')!).gridTemplateColumns,
        brandMark: metrics('.brand-logo-mark'),
        collapseButton: metrics('.sidebar-collapse-toggle'),
        expanded: document.querySelector('.sidebar-collapse-toggle')?.getAttribute('aria-expanded'),
        icon: document.querySelector('.sidebar-collapse-toggle .material-symbols-outlined')?.textContent,
        category: metrics('.category-link'),
        project: metrics('.sidebar-project-link'),
        archived: metrics('.sidebar-archived-projects > summary'),
        iconLefts: [
          iconLeft('.category-link .category-icon'),
          iconLeft('.sidebar-project-link .sidebar-project-icon'),
          iconLeft('.sidebar-archived-projects > summary > .material-symbols-outlined'),
        ],
        archiveChevron: getComputedStyle(document.querySelector('.sidebar-archived-chevron')!).display,
      };
    });
    assert.equal(collapsed.expanded, 'false');
    assert.equal(collapsed.icon, 'left_panel_open');
    assert.equal(collapsed.sidebar.width, 86, 'the collapsed sidebar retains its 86px track: ' + JSON.stringify(collapsed));
    assert.equal(collapsed.brandMark.width, 38);
    assert.equal(collapsed.collapseButton.width, 36);
    assert.equal(collapsed.collapseButton.height, 36);
    assert.equal(collapsed.collapseButton.radius, '999px');
    assert.ok(collapsed.collapseButton.x >= collapsed.brandMark.right,
      'the collapse control does not overlap the compact Folio symbol');
    assert.ok(collapsed.collapseButton.right <= collapsed.sidebar.right,
      'the collapse control stays within the 86px sidebar');
    for (const control of [collapsed.category, collapsed.project, collapsed.archived]) {
      assert.equal(control.width, 40);
      assert.equal(control.height, 40);
      assert.equal(control.radius, '10px');
    }
    assert.ok(collapsed.iconLefts.every((value) => value === collapsed.iconLefts[0]),
      'category, project and archived icons share one fixed left-aligned rail');
    assert.equal(collapsed.archiveChevron, 'none', 'archived chevron does not distort the collapsed tile');

    await page.locator('.sidebar-collapse-toggle').click();
    await page.waitForFunction(() => document.querySelector('.sidebar-collapse-toggle')?.getAttribute('aria-expanded') === 'true');
    assert.equal(await page.locator('.sidebar-collapse-toggle .material-symbols-outlined').textContent(), 'left_panel_close');

    const touchPage = await browser.newPage({
      viewport: { width: 1024, height: 768 },
      hasTouch: true,
      isMobile: true,
    });
    await touchPage.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    assert.equal(await touchPage.evaluate(() => matchMedia('(pointer: coarse)').matches), true,
      'the separate tablet browser context must exercise coarse-pointer controls');
    await touchPage.locator('.sidebar-collapse-toggle').click();
    await touchPage.waitForFunction(() =>
      getComputedStyle(document.querySelector('.app-shell')!).gridTemplateColumns.startsWith('92px'),
      { timeout: 3000 },
    );
    const coarseCollapsed = await touchPage.evaluate(() => {
      const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect();
      const logo = document.querySelector('.brand-logo-mark')!.getBoundingClientRect();
      const toggle = document.querySelector('.sidebar-collapse-toggle')!.getBoundingClientRect();
      return {
        sidebarWidth: sidebar.width,
        logoWidth: logo.width,
        toggleWidth: toggle.width,
        toggleHeight: toggle.height,
        toggleRight: toggle.right,
        sidebarRight: sidebar.right,
      };
    });
    assert.equal(coarseCollapsed.sidebarWidth, 92,
      'coarse-pointer desktop uses the measured 92px compact rail needed by the 44px control');
    assert.equal(coarseCollapsed.logoWidth, 38);
    assert.equal(coarseCollapsed.toggleWidth, 44);
    assert.equal(coarseCollapsed.toggleHeight, 44);
    assert.ok(coarseCollapsed.toggleRight <= coarseCollapsed.sidebarRight,
      'the 44px touch target remains wholly inside the collapsed sidebar');
    await touchPage.close();
  } finally {
    await browser.close();
  }
}

async function verifyDensityControlInteractions(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const densityButtons = page.locator('.gallery-density .density-button');
    await densityButtons.first().waitFor({ state: 'visible' });
    assert.equal(await densityButtons.count(), 3, 'the gallery exposes all three density choices');

    const selectedBeforeKeyboard = await page.locator('.gallery-density .density-button[aria-pressed="true"]').getAttribute('aria-label');
    await densityButtons.first().focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(
      await densityButtons.nth(1).evaluate((button) => button === document.activeElement),
      true,
      'ArrowRight moves focus to the next density without changing selection',
    );
    await page.keyboard.press('ArrowLeft');
    assert.equal(
      await densityButtons.first().evaluate((button) => button === document.activeElement),
      true,
      'ArrowLeft returns focus to the previous density without changing selection',
    );
    await page.keyboard.press('ArrowRight');
    assert.equal(
      await page.locator('.gallery-density .density-button[aria-pressed="true"]').getAttribute('aria-label'),
      selectedBeforeKeyboard,
      'keyboard focus movement does not change the saved density',
    );

    const nativeFocusGroup = await page.evaluate(() => 'focusGroup' in HTMLElement.prototype);
    if (!nativeFocusGroup) {
      await page.keyboard.press('End');
      assert.equal(
        await densityButtons.nth(2).evaluate((button) => button === document.activeElement),
        true,
        'the fallback Home/End support moves focus to the last density',
      );
      await page.keyboard.press('Home');
      assert.equal(
        await densityButtons.first().evaluate((button) => button === document.activeElement),
        true,
        'the fallback Home/End support returns focus to the first density',
      );
    }

    const expected = [
      { value: 'roomy' },
      { value: 'comfortable' },
      { value: 'compact' },
    ];
    for (let index = 0; index < expected.length; index += 1) {
      const button = densityButtons.nth(index);
      await button.click();
      await page.waitForFunction((value) =>
        document.documentElement.dataset.galleryDensity === value,
      expected[index].value);
      assert.equal(await button.getAttribute('aria-pressed'), 'true',
        `${expected[index].value} density is announced as selected`);
      assert.equal(await page.locator('.gallery-density .density-button[aria-pressed="true"]').count(), 1,
        'exactly one density choice is selected');
    }

    const persistence = await page.evaluate(() => ({
      density: document.documentElement.dataset.galleryDensity,
      stored: localStorage.getItem('local-design-library-density'),
    }));
    assert.equal(persistence.density, 'compact');
    assert.equal(persistence.stored, 'compact', 'a selection is retained for the current browser');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.galleryDensity === 'compact');
    assert.equal(await page.locator('.gallery-density .density-button[aria-pressed="true"]').count(), 1,
      'the selected density remains represented after a full page load');
    assert.equal(await page.locator('.gallery-density .density-button[aria-pressed="true"]').getAttribute('aria-label'), 'Compact: Show more images',
      'the persisted choice remains accessible by its action label');
    const mobilePage = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await mobilePage.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    const mobileDensityLabels = mobilePage.locator('.gallery-density .density-label');
    await mobileDensityLabels.first().waitFor({ state: 'visible' });
    assert.deepEqual(await mobileDensityLabels.allTextContents(), ['Roomy', 'Balanced', 'Compact'],
      'all density choices keep their labels on narrow touch screens');
    for (let index = 0; index < await mobileDensityLabels.count(); index += 1) {
      assert.equal(await mobileDensityLabels.nth(index).isVisible(), true,
        'each density label remains visible on mobile');
    }
    await mobilePage.close();
  } finally {
    await browser.close();
  }
}

async function verifyGalleryFilterSubmission(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    // Make the shared 440ms motion contract deterministic on CI hosts.
    // Reduced-motion rendering is verified in its dedicated coverage below.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(
      `${baseUrl}/?q=runtime-smoke-image&category=Unsorted&sort=size`,
      { waitUntil: 'domcontentloaded' },
    );

    const form = page.locator('form.gallery-filter-state-form');
    await form.waitFor({ state: 'visible' });
    assert.equal(await form.count(), 1, 'the gallery exposes one shared filter form');
    assert.equal(await form.locator('form').count(), 0, 'filter controls do not create nested forms');

    const filterNames = [
      'orientation', 'file_type', 'color', 'color_match', 'color_tolerance',
      'ratio_preset', 'ratio_min', 'ratio_max', 'min_width', 'max_width',
      'min_height', 'max_height', 'format', 'min_size_mb', 'max_size_mb',
      'modified_from', 'modified_to', 'source_id',
    ];
    for (const name of filterNames.filter((name) => name !== 'color')) {
      assert.ok(await form.locator(`[name="${name}"]`).count() > 0,
        `the shared form exposes the ${name} filter`);
    }

    const submit = form.locator('button[type="submit"]');
    assert.equal(await submit.count(), 1, 'the filter panel exposes one Apply action');
    assert.equal(await submit.evaluate((button) => (button as HTMLButtonElement).formNoValidate), true,
      'Apply bypasses unrelated custom HEX editor validation');
    assert.equal(await form.locator('input[name="q"]').inputValue(), 'runtime-smoke-image');
    assert.equal(await form.locator('input[name="category"]').inputValue(), 'Unsorted');
    assert.equal(await form.locator('input[name="sort"]').inputValue(), 'size');

    const filterPanel = page.locator('.gallery-filter-form--panel');
    await filterPanel.evaluate((panel) => {
      const element = panel as HTMLElement & { filterMotionAuditObserver?: MutationObserver };
      element.dataset.filterMotionMeasurementCount = '0';
      element.dataset.filterMotionInitializationCount = '0';
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.oldValue !== null) continue;
          if (record.attributeName === 'data-popover-origin-measuring') {
            element.dataset.filterMotionMeasurementCount = String(
              Number(element.dataset.filterMotionMeasurementCount) + 1,
            );
          }
          if (record.attributeName === 'data-popover-origin-initializing'
            || record.attributeName === 'data-gallery-filter-reopening') {
            element.dataset.filterMotionInitializationCount = String(
              Number(element.dataset.filterMotionInitializationCount) + 1,
            );
          }
        }
      });
      observer.observe(element, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['data-popover-origin-measuring', 'data-popover-origin-initializing', 'data-gallery-filter-reopening'],
      });
      element.filterMotionAuditObserver = observer;

      element.dataset.filterMotionAuditEvents = '[]';
      element.dataset.filterMotionAuditPhase = 'first-open';
      const listeners: Array<{ type: string; listener: EventListener }> = [];
      for (const type of ['transitionrun', 'transitionend', 'transitioncancel'] as const) {
        const listener: EventListener = (event) => {
          if (!(event instanceof TransitionEvent) || event.target !== element ||
              (event.propertyName !== 'opacity' && event.propertyName !== 'transform')) return;
          const events = JSON.parse(element.dataset.filterMotionAuditEvents || '[]') as GalleryFilterMotionAuditEvent[];
          const style = getComputedStyle(element);
          const disclosure = element.closest<HTMLDetailsElement>('details.gallery-filter-disclosure--panel');
          events.push({
            phase: element.dataset.filterMotionAuditPhase || 'unassigned',
            type,
            propertyName: event.propertyName,
            elapsedTimeMs: event.elapsedTime * 1000,
            timeStamp: event.timeStamp,
            reopeningMarker: element.hasAttribute('data-gallery-filter-reopening'),
            initializingMarker: element.hasAttribute('data-popover-origin-initializing'),
            computedOpacity: style.opacity,
            computedTransform: style.transform,
            transitionProperty: style.transitionProperty,
            transitionDuration: style.transitionDuration,
            display: style.display,
            disclosureOpen: disclosure?.open ?? false,
          });
          element.dataset.filterMotionAuditEvents = JSON.stringify(events);
        };
        element.addEventListener(type, listener);
        listeners.push({ type, listener });
      }
      (element as HTMLElement & {
        filterMotionAuditListeners?: Array<{ type: string; listener: EventListener }>;
      }).filterMotionAuditListeners = listeners;
    });

    await armGalleryFilterTransformEnd(page);
    await page.locator('.gallery-filter-trigger').click();
    await page.waitForFunction(() =>
      document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === true &&
      Boolean(document.querySelector('.gallery-filter-form--panel')?.getAttribute('data-popover-origin-x')),
    );
    await waitForGalleryFilterTransformEnd(page);
    await waitForGalleryFilterMotionPhaseEnd(page, 'first-open');
    const firstOpenMotionEvents = await filterPanel.evaluate((panel) =>
      JSON.parse((panel as HTMLElement).dataset.filterMotionAuditEvents || '[]') as GalleryFilterMotionAuditEvent[],
    );
    assertGalleryFilterMotionDuration(firstOpenMotionEvents, 'first-open', 'the first Filters opening');

    const firstFilterChoice = form.locator('.gallery-filter-check').first();
    await firstFilterChoice.hover();
    await page.waitForFunction(() => {
      const choice = document.querySelector<HTMLElement>('.gallery-filter-check');
      return Boolean(choice && getComputedStyle(choice).backgroundColor !== 'rgba(0, 0, 0, 0)');
    });
    const filterChoiceHover = await firstFilterChoice.evaluate((element) => {
      const style = getComputedStyle(element);
      return { borderColor: style.borderTopColor, backgroundColor: style.backgroundColor };
    });
    assert.equal(filterChoiceHover.borderColor, 'rgba(0, 0, 0, 0)',
      'Filter choice hover uses the same borderless edge as Sort By menu items');
    assert.notEqual(filterChoiceHover.backgroundColor, 'rgba(0, 0, 0, 0)',
      'Filter choice hover uses the shared neutral accent-wash surface');
    await page.mouse.move(0, 0);

    const initialFilterMotionAudit = await filterPanel.evaluate((panel) => {
      const element = panel as HTMLElement;
      return {
        measurements: Number(element.dataset.filterMotionMeasurementCount),
        initializations: Number(element.dataset.filterMotionInitializationCount),
      };
    });
    assert.deepEqual(
      {
        measurements: initialFilterMotionAudit.measurements,
        initializations: initialFilterMotionAudit.initializations,
      },
      { measurements: 1, initializations: 1 },
      'the first Filters opening measures and primes the panel origin exactly once',
    );
    for (let reopen = 0; reopen < 2; reopen += 1) {
      const reopenPhase = 'settled-reopen-' + (reopen + 1);
      // The open panel overlays its summary; close through its dedicated close action.
      await filterPanel.evaluate((panel) => {
        (panel as HTMLElement).dataset.filterMotionAuditPhase = 'settled-close';
      });
      await page.locator('.gallery-filter-panel-close').click();
      await page.waitForFunction(() =>
        document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel')?.open === false,
      );
      // The native details state changes immediately; give its 440ms discrete
      // display/opacity exit time to finish before starting the next reveal.
      await page.waitForTimeout(500);
      await filterPanel.evaluate((panel, phase) => {
        (panel as HTMLElement).dataset.filterMotionAuditPhase = phase as string;
      }, reopenPhase);
      await armGalleryFilterTransformEnd(page);
      await page.locator('.gallery-filter-trigger').click();
      await page.waitForFunction(() =>
        document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel')?.open === true,
      );
      await waitForGalleryFilterTransformEnd(page);
      await waitForGalleryFilterMotionPhaseEnd(page, reopenPhase);
      const settledReopenEvents = await filterPanel.evaluate((panel) =>
        JSON.parse((panel as HTMLElement).dataset.filterMotionAuditEvents || '[]') as GalleryFilterMotionAuditEvent[],
      );
      assertGalleryFilterMotionDuration(settledReopenEvents, reopenPhase, 'reopen ' + (reopen + 1) + ' after a completed close', true);

      const repeatedOpenAudit = await filterPanel.evaluate((panel) => {
        const element = panel as HTMLElement;
        return {
          measurements: Number(element.dataset.filterMotionMeasurementCount),
          initializations: Number(element.dataset.filterMotionInitializationCount),
          opacity: Number(getComputedStyle(element).opacity),
          isAtFullScale: (() => {
            const transform = getComputedStyle(element).transform;
            const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
            return Math.abs(matrix.a - 1) < 0.0001 && Math.abs(matrix.d - 1) < 0.0001;
          })(),
        };
      });
      assert.deepEqual(
        { measurements: repeatedOpenAudit.measurements, initializations: repeatedOpenAudit.initializations },
        { measurements: 1, initializations: reopen + 2 },
        'reopening Filters primes the shared reveal frame without remeasuring its anchor',
      );
      assert.ok(repeatedOpenAudit.opacity > 0.99,
        'reopened Filters finishes fully visible after its reveal');
      assert.equal(repeatedOpenAudit.isAtFullScale, true,
        'reopened Filters finishes at its full unscaled size');
    }

    await page.evaluate(() => new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    ));
    assert.equal(
      await page.locator("[data-gallery-color-hex]").evaluate((input) => input === document.activeElement),
      false,
      "opening Filters does not steal focus into the Colour HEX editor",
    );
    await assertPopoverOriginMatchesAnchor(page, ".gallery-filter-form--panel", ".gallery-filter-trigger");
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.gallery-filter-panel-close').click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel')?.open === false,
    );
    await page.locator('.gallery-filter-trigger').click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel')?.open === true,
    );
    await page.waitForFunction(() => {
      const panel = document.querySelector<HTMLElement>(".gallery-filter-form--panel");
      return Boolean(panel && Number(getComputedStyle(panel).opacity) > 0.99);
    });
    const reducedFilterReveal = await filterPanel.evaluate((panel) => ({
      opacity: Number(getComputedStyle(panel).opacity),
      transform: getComputedStyle(panel).transform,
    }));
    assert.ok(reducedFilterReveal.opacity > 0.99,
      'reopening Filters under reduced motion stays fully visible');
    assert.equal(reducedFilterReveal.transform, 'none',
      'reopening Filters under reduced motion never scales the panel');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await filterPanel.evaluate((panel) => {
      const element = panel as HTMLElement & {
        filterMotionAuditObserver?: MutationObserver;
        filterMotionAuditListeners?: Array<{ type: string; listener: EventListener }>;
      };
      element.filterMotionAuditObserver?.disconnect();
      delete element.filterMotionAuditObserver;
      element.filterMotionAuditListeners?.forEach(({ type, listener }) => element.removeEventListener(type, listener));
      delete element.filterMotionAuditListeners;
    });
    const desktopFilterMotion = await page.locator(".gallery-filter-form--panel").evaluate((panel) => {
      const style = getComputedStyle(panel);
      return { transitionProperty: style.transitionProperty, transitionDuration: style.transitionDuration };
    });
    assert.match(desktopFilterMotion.transitionProperty, /transform/);
    assert.ok(desktopFilterMotion.transitionDuration.split(",").some((duration) => Number.parseFloat(duration) >= 0.44),
      "desktop Filters uses the shared 440ms scale/fade reveal");
    await page.locator(".gallery-filter-panel-close").click();
    await page.waitForFunction(() => document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === false);
    assert.equal(await page.locator(".gallery-filter-trigger").evaluate((trigger) => trigger === document.activeElement), true,
      "closing Filters restores focus to its summary trigger");
    await armGalleryFilterTransformEnd(page);
    await page.locator(".gallery-filter-trigger").click();
    await page.waitForFunction(() =>
      document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === true &&
      Boolean(document.querySelector('.gallery-filter-form--panel')?.getAttribute('data-popover-origin-x')),
    );
    await waitForGalleryFilterTransformEnd(page);
    await assertPopoverOriginMatchesAnchor(page, ".gallery-filter-form--panel", ".gallery-filter-trigger");

    const anyOrientation = form.locator('input[name="orientation"][value=""]');
    const landscapeOrientation = form.locator('input[name="orientation"][value="landscape"]');
    assert.equal(await anyOrientation.isChecked(), true,
      'the server-rendered Any orientation radio starts selected');
    await landscapeOrientation.check();
    await page.waitForFunction(() => {
      const radio = document.querySelector<HTMLInputElement>('input[name="orientation"][value="landscape"]');
      const option = radio?.closest<HTMLElement>('.gallery-orientation-option');
      return Boolean(radio?.checked && option &&
        Number(getComputedStyle(option, '::before').opacity) >= 0.99 &&
        Number(getComputedStyle(radio, '::after').opacity) >= 0.99);
    });
    const orientationMotion = await landscapeOrientation.evaluate((radio) => {
      const option = radio.closest<HTMLElement>('.gallery-orientation-option');
      return {
        surfaceDuration: option ? getComputedStyle(option, '::before').transitionDuration : '',
        dotDuration: getComputedStyle(radio, '::after').transitionDuration,
      };
    });
    assert.ok(Number.parseFloat(orientationMotion.surfaceDuration) >= 0.3,
      'the standard radio surface keeps the 300ms selection reveal');
    assert.ok(Number.parseFloat(orientationMotion.dotDuration) >= 0.2,
      'the standard radio dot keeps the 220ms centred indicator response');
    await landscapeOrientation.focus();
    await landscapeOrientation.press('ArrowLeft');
    await page.waitForFunction(() =>
      document.querySelector<HTMLInputElement>('input[name="orientation"]:checked')?.value !== 'landscape',
    );
    await landscapeOrientation.check();
    await form.locator('input[name="ratio_min"]').fill('1.2');

    const rasterCheckbox = form.locator('input[name="file_type"][value="raster"]');
    const rasterRow = form.locator('label.gallery-filter-check:has(input[name="file_type"][value="raster"])');
    assert.equal(await rasterCheckbox.isChecked(), false,
      'the server-rendered file-type choice begins unchecked');
    const rasterRowBounds = await rasterRow.boundingBox();
    assert.ok(rasterRowBounds && rasterRowBounds.height >= 40,
      'the desktop checkbox row retains its 40px hit target');
    const rasterControl = rasterRow.locator('.gallery-filter-check-control');
    const checkboxBox = await rasterControl.boundingBox();
    assert.ok(checkboxBox && checkboxBox.width === 16 && checkboxBox.height === 16,
      'the animated visual remains a compact 16px control inside the full row target');

    await rasterRow.click();
    await page.waitForFunction(() => {
      const input = document.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]');
      const fill = input?.parentElement?.querySelector<HTMLElement>('.gallery-filter-check-fill');
      const tick = input?.parentElement?.querySelector('.gallery-filter-check-tick');
      return Boolean(input?.checked && fill && tick &&
        Number(getComputedStyle(fill).opacity) >= 0.99 &&
        Number(getComputedStyle(tick).opacity) >= 0.99 &&
        Number.parseFloat(getComputedStyle(tick).strokeDashoffset) <= 0.001);
    });
    const checkboxAppearance = await rasterCheckbox.evaluate((input) => {
      const fill = input.parentElement?.querySelector<HTMLElement>('.gallery-filter-check-fill');
      const tick = input.parentElement?.querySelector('.gallery-filter-check-tick');
      return {
        fillColor: fill ? getComputedStyle(fill).backgroundColor : '',
        tickColor: tick ? getComputedStyle(tick).stroke : '',
        tickOffset: tick ? getComputedStyle(tick).strokeDashoffset : '',
      };
    });
    assert.notEqual(checkboxAppearance.fillColor, 'rgba(0, 0, 0, 0)',
      'checked checkbox draws the Folio accent fill');
    assert.notEqual(checkboxAppearance.tickColor, 'none',
      'checked checkbox draws its own contrasting tick');
    assert.ok(Number.parseFloat(checkboxAppearance.tickOffset) <= 0.001,
      'the checked tick finishes its short draw transition');

    await rasterRow.click();
    await rasterRow.click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]')?.checked === true,
    );
    await rasterCheckbox.focus();
    await rasterCheckbox.press('Space');
    await page.waitForFunction(() =>
      document.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]')?.checked === false,
    );
    await rasterCheckbox.press('Space');
    await page.waitForFunction(() =>
      document.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]')?.checked === true,
    );

    await rasterCheckbox.evaluate((element) => { (element as HTMLInputElement).indeterminate = true; });
    await page.waitForFunction(() => {
      const input = document.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]');
      const dash = input?.parentElement?.querySelector('.gallery-filter-check-dash');
      const tick = input?.parentElement?.querySelector('.gallery-filter-check-tick');
      return Boolean(input?.indeterminate && dash && tick &&
        Number(getComputedStyle(dash).opacity) >= 0.99 &&
        Number(getComputedStyle(tick).opacity) <= 0.01);
    });
    await rasterCheckbox.evaluate((element) => { (element as HTMLInputElement).indeterminate = false; });

    const previousTheme = await page.locator('html').getAttribute('data-theme');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    const darkCheckboxColors = await rasterControl.evaluate((control) => ({
      fill: getComputedStyle(control.querySelector('.gallery-filter-check-fill')!).backgroundColor,
      tick: getComputedStyle(control.querySelector('.gallery-filter-check-tick')!).stroke,
    }));
    await page.evaluate((theme) => {
      if (theme === null) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = theme;
    }, previousTheme);
    assert.notEqual(darkCheckboxColors.fill, '', 'checkbox fill resolves in dark appearance');
    assert.notEqual(darkCheckboxColors.tick, 'none', 'checkbox tick remains theme-aware');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reducedCheckboxMotion = await rasterControl.evaluate((control) => {
      const fill = control.querySelector<HTMLElement>('.gallery-filter-check-fill')!;
      const tick = control.querySelector('.gallery-filter-check-tick')!;
      return {
        fillTransform: getComputedStyle(fill).transform,
        fillTransition: getComputedStyle(fill).transitionProperty,
        tickOffset: getComputedStyle(tick).strokeDashoffset,
        tickTransition: getComputedStyle(tick).transitionProperty,
      };
    });
    const fillMatrix = reducedCheckboxMotion.fillTransform.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    assert.ok(
      reducedCheckboxMotion.fillTransform === 'none' ||
        (fillMatrix.length === 6 &&
          Math.abs(fillMatrix[0] - 1) < 0.001 &&
          Math.abs(fillMatrix[1]) < 0.001 &&
          Math.abs(fillMatrix[2]) < 0.001 &&
          Math.abs(fillMatrix[3] - 1) < 0.001 &&
          Math.abs(fillMatrix[4]) < 0.001 &&
          Math.abs(fillMatrix[5]) < 0.001),
      'reduced motion removes the fill scale and leaves only an identity transform',
    );
    assert.ok(!reducedCheckboxMotion.fillTransition.includes('transform'),
      'reduced motion keeps only the short fill opacity cue');
    assert.ok(Number.parseFloat(reducedCheckboxMotion.tickOffset) <= 0.001,
      'reduced motion removes tick stroke travel');
    assert.ok(!reducedCheckboxMotion.tickTransition.includes('stroke-dashoffset'),
      'reduced motion preserves only a short tick opacity cue');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await form.locator('input[name="format"][value="PNG"]').check();
    await form.locator('input[name="ratio_max"]').fill('1.5');
    await form.locator('input[name="min_width"]').fill('16');
    await form.locator('input[name="max_width"]').fill('64');
    await form.locator('input[name="min_height"]').fill('12');
    await form.locator('input[name="max_height"]').fill('48');
    await form.locator('input[name="file_type"][value="raster"]').check();
    await form.locator('input[name="format"][value="PNG"]').check();
    await form.locator('input[name="min_size_mb"]').fill('0');
    await form.locator('input[name="max_size_mb"]').fill('1');
    await form.locator('input[name="modified_from"]').fill('2000-01-01');
    await form.locator('input[name="modified_to"]').fill('2099-12-31');

    const source = form.locator('input[name="source_id"]').first();
    assert.ok(await form.locator('input[name="source_id"]').count() > 0,
      'the runtime fixture exposes an available source folder');
    await source.check();
    const sourceId = await source.inputValue();

    const paletteSwatch = form.locator('[data-gallery-color-swatch="#111827"]');
    assert.equal(await paletteSwatch.getAttribute('aria-pressed'), 'false',
      'server-rendered palette swatches begin unselected when the filter has no colours');
    await paletteSwatch.click();
    await page.waitForFunction(() => {
      const swatch = document.querySelector('[data-gallery-color-swatch="#111827"]');
      const value = document.querySelector<HTMLInputElement>('[data-gallery-color-selection] input[name="color"]');
      const count = document.querySelector('.gallery-color-selection-count');
      return swatch?.getAttribute('aria-pressed') === 'true' &&
        value?.value === '#111827' &&
        count?.textContent?.trim() === '1 of 5 selected';
    });
    assert.equal(await form.locator('input[name="color"]').count(), 1,
      'selecting a palette swatch adds its value to the submitted form');
    const selectedAppearance = await paletteSwatch.evaluate((button) => {
      const fill = button.querySelector('.gallery-color-swatch-fill');
      const check = button.querySelector<HTMLElement>('.gallery-color-swatch-check');
      const buttonBox = button.getBoundingClientRect();
      return {
        buttonWidth: buttonBox.width,
        buttonHeight: buttonBox.height,
        fillRadius: fill ? getComputedStyle(fill).borderRadius : '',
        selectionRing: fill ? getComputedStyle(fill).boxShadow : 'none',
        checkOpacity: check ? getComputedStyle(check).opacity : '0',
      };
    });
    assert.equal(selectedAppearance.buttonWidth, 40, 'desktop swatches keep a 40px interaction target');
    assert.equal(selectedAppearance.buttonHeight, 40, 'desktop swatches keep a 40px interaction target');
    assert.equal(selectedAppearance.fillRadius, '50%', 'the visible colour sample is circular');
    assert.notEqual(selectedAppearance.selectionRing, 'none', 'selected colour has an outer accent ring');
    await page.waitForFunction(() => {
      const check = document.querySelector<HTMLElement>('[data-gallery-color-swatch="#111827"] .gallery-color-swatch-check');
      return Boolean(check && Number(getComputedStyle(check).opacity) >= 0.99);
    });
    assert.ok(
      Number(await paletteSwatch.locator('.gallery-color-swatch-check').evaluate((check) => getComputedStyle(check).opacity)) >= 0.99,
      'selected colour shows its inline check badge after its short opacity transition',
    );

    await paletteSwatch.click();
    await page.waitForFunction(() => {
      const swatch = document.querySelector('[data-gallery-color-swatch="#111827"]');
      const count = document.querySelector('.gallery-color-selection-count');
      return swatch?.getAttribute('aria-pressed') === 'false' &&
        !document.querySelector<HTMLInputElement>('[data-gallery-color-selection] input[name="color"]') &&
        count?.textContent?.trim() === '0 of 5 selected';
    });
    assert.equal(await form.locator('input[name="color"]').count(), 0,
      'activating the selected swatch again deselects it and removes the submitted value');

    await paletteSwatch.focus();
    await paletteSwatch.press('Space');
    await page.waitForFunction(() =>
      document.querySelector('[data-gallery-color-swatch="#111827"]')?.getAttribute('aria-pressed') === 'true' &&
      document.querySelector<HTMLInputElement>('[data-gallery-color-selection] input[name="color"]')?.value === '#111827',
    );
    assert.equal(await form.locator('.gallery-color-selection-count').innerText(), '1 of 5 selected',
      'keyboard activation updates the same selected swatch and count');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reducedSwatchMotion = await paletteSwatch.evaluate((button) => {
      const fill = button.querySelector('.gallery-color-swatch-fill');
      const check = button.querySelector('.gallery-color-swatch-check');
      return {
        fillTransition: fill ? getComputedStyle(fill).transitionDuration : '',
        checkTransition: check ? getComputedStyle(check).transitionDuration : '',
      };
    });
    assert.ok(Number.parseFloat(reducedSwatchMotion.fillTransition) <= 0.001,
      'reduced motion removes perceptible swatch ring transitions');
    assert.ok(Number.parseFloat(reducedSwatchMotion.checkTransition) <= 0.001,
      'reduced motion removes perceptible check-badge transitions');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await form.locator('select[name="color_match"]').selectOption('all');
    await form.locator('input[name="color_tolerance"]').evaluate((element) => {
      const input = element as HTMLInputElement;
      input.value = '9.5';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const hexEditor = form.locator('[data-gallery-color-hex]');
    await hexEditor.fill('not-a-hex-colour');
    assert.equal(await hexEditor.getAttribute('aria-invalid'), 'true',
      'an unfinished invalid HEX draft is represented as invalid without blocking Apply');

    const matchesGalleryRequest = (request: { method(): string; url(): string; headers(): Record<string, string> }) => {
      const url = new URL(request.url());
      return request.method() === 'GET' &&
        url.pathname === '/gallery' &&
        url.searchParams.get('q') === 'runtime-smoke-image' &&
        url.searchParams.get('orientation') === 'landscape' &&
        request.headers()['hx-request']?.toLowerCase() === 'true';
    };
    const requestPromise = page.waitForRequest(matchesGalleryRequest);
    const responsePromise = page.waitForResponse((response) =>
      matchesGalleryRequest(response.request()),
    );
    await submit.click();
    const [request, response] = await Promise.all([requestPromise, responsePromise]);
    assert.equal(response.status(), 200, 'the live gallery route accepts the complete filter submission');

    const params = new URL(request.url()).searchParams;
    const expectedEntries: Record<string, string[]> = {
      q: ['runtime-smoke-image'],
      category: ['Unsorted'],
      sort: ['size'],
      orientation: ['landscape'],
      ratio_preset: [''],
      ratio_min: ['1.2'],
      ratio_max: ['1.5'],
      min_width: ['16'],
      max_width: ['64'],
      min_height: ['12'],
      max_height: ['48'],
      file_type: ['raster'],
      format: ['PNG'],
      min_size_mb: ['0'],
      max_size_mb: ['1'],
      modified_from: ['2000-01-01'],
      modified_to: ['2099-12-31'],
      source_id: [sourceId],
      color: ['#111827'],
      color_match: ['all'],
      color_tolerance: ['9.5'],
    };
    for (const [name, values] of Object.entries(expectedEntries)) {
      assert.deepEqual(
        params.getAll(name),
        values,
        `the submitted request includes each expected ${name} value exactly once`,
      );
    }
    assert.deepEqual(
      [...new Set(params.keys())].sort(),
      Object.keys(expectedEntries).sort(),
      'the submitted request contains no extra or mirrored filter fields',
    );

    await page.waitForFunction((expectedSourceId: string) => {
      const updated = document.querySelector<HTMLFormElement>('form.gallery-filter-state-form');
      return Boolean(
        updated &&
        updated.querySelector<HTMLInputElement>('input[name="orientation"][value="landscape"]')?.checked &&
        updated.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]')?.checked &&
        updated.querySelector<HTMLInputElement>('input[name="format"][value="PNG"]')?.checked &&
        updated.querySelector<HTMLInputElement>('input[name="source_id"]')?.checked &&
        updated.querySelector<HTMLInputElement>('input[name="source_id"]')?.value === expectedSourceId &&
        updated.querySelector<HTMLInputElement>('input[name="color"]')?.value === '#111827',
      );
    }, sourceId);
    const restored = page.locator('form.gallery-filter-state-form');
    assert.equal(await restored.locator('input[name="q"]').inputValue(), 'runtime-smoke-image');
    assert.equal(await restored.locator('input[name="category"]').inputValue(), 'Unsorted');
    assert.equal(await restored.locator('input[name="sort"]').inputValue(), 'size');
    assert.equal(await restored.locator('input[name="ratio_min"]').inputValue(), '1.2');
    assert.equal(await restored.locator('input[name="ratio_max"]').inputValue(), '1.5');
    assert.equal(await restored.locator('input[name="min_width"]').inputValue(), '16');
    assert.equal(await restored.locator('input[name="max_width"]').inputValue(), '64');
    assert.equal(await restored.locator('input[name="min_height"]').inputValue(), '12');
    assert.equal(await restored.locator('input[name="max_height"]').inputValue(), '48');
    assert.equal(await restored.locator('input[name="min_size_mb"]').inputValue(), '0');
    assert.equal(await restored.locator('input[name="max_size_mb"]').inputValue(), '1');
    assert.equal(await restored.locator('input[name="modified_from"]').inputValue(), '2000-01-01');
    assert.equal(await restored.locator('input[name="modified_to"]').inputValue(), '2099-12-31');
    assert.equal(await restored.locator('select[name="color_match"]').inputValue(), 'all');
    assert.equal(await restored.locator('input[name="color_tolerance"]').inputValue(), '9.5');

    await armGalleryFilterTransformEnd(page);
    await page.locator('.gallery-filter-trigger').click();
    await page.waitForFunction(() =>
      document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === true,
    );
    await waitForGalleryFilterTransformEnd(page);
    const reset = page.locator('a.gallery-filter-reset');
    assert.equal(await reset.count(), 1, 'the applied filter panel exposes one Reset action');

    const matchesFilterResetRequest = (request: { method(): string; url(): string; headers(): Record<string, string> }) => {
      const url = new URL(request.url());
      const params = url.searchParams;
      return request.method() === 'GET' &&
        url.pathname === '/gallery' &&
        params.size === 3 &&
        params.get('q') === 'runtime-smoke-image' &&
        params.get('category') === 'Unsorted' &&
        params.get('sort') === 'size' &&
        request.headers()['hx-request']?.toLowerCase() === 'true';
    };
    const resetRequestPromise = page.waitForRequest(matchesFilterResetRequest);
    const resetResponsePromise = page.waitForResponse((response) =>
      matchesFilterResetRequest(response.request()),
    );
    await reset.click();
    const [resetRequest, resetResponse] = await Promise.all([
      resetRequestPromise,
      resetResponsePromise,
    ]);
    assert.equal(resetResponse.status(), 200, 'Reset returns the live gallery fragment');

    const resetParams = new URL(resetRequest.url()).searchParams;
    assert.deepEqual([...resetParams.entries()], [
      ['q', 'runtime-smoke-image'],
      ['category', 'Unsorted'],
      ['sort', 'size'],
    ], 'Reset removes every filter group while preserving search, category and sorting');

    await page.waitForFunction(() => {
      const updated = document.querySelector<HTMLFormElement>('form.gallery-filter-state-form');
      return Boolean(
        updated &&
        updated.querySelector<HTMLInputElement>('input[name="q"]')?.value === 'runtime-smoke-image' &&
        updated.querySelector<HTMLInputElement>('input[name="category"]')?.value === 'Unsorted' &&
        updated.querySelector<HTMLInputElement>('input[name="sort"]')?.value === 'size' &&
        updated.querySelector<HTMLInputElement>('input[name="orientation"][value=""]')?.checked &&
        !updated.querySelector<HTMLInputElement>('input[name="orientation"][value="landscape"]')?.checked &&
        !updated.querySelector<HTMLInputElement>('input[name="file_type"][value="raster"]')?.checked &&
        !updated.querySelector<HTMLInputElement>('input[name="format"][value="PNG"]')?.checked &&
        !updated.querySelector<HTMLInputElement>('input[name="source_id"]:checked') &&
        updated.querySelector('[data-gallery-selected-color]') === null &&
        document.querySelector('.gallery-filter-count') === null,
      );
    });
    const resetForm = page.locator('form.gallery-filter-state-form');
    assert.equal(await resetForm.locator('input[name="ratio_min"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="ratio_max"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="min_width"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="max_width"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="min_height"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="max_height"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="min_size_mb"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="max_size_mb"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="modified_from"]').inputValue(), '');
    assert.equal(await resetForm.locator('input[name="modified_to"]').inputValue(), '');
    assert.equal(await page.locator('input[data-gallery-sort][name="sort"]').inputValue(), 'size');
    assert.equal(await page.locator('.active-filters [aria-label="Remove search filter: runtime-smoke-image"]').count(), 1);
    assert.equal(await page.locator('.active-filters [aria-label="Remove category filter: Unsorted"]').count(), 1);
    assert.equal(
      await page.locator('.gallery-filter-disclosure--panel').evaluate((element) => (element as HTMLDetailsElement).open),
      false,
      'Reset returns the gallery to its collapsed Filters state',
    );

    const mobilePage = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await mobilePage.goto(`${baseUrl}/?q=runtime-smoke-image&category=Unsorted&sort=size`, { waitUntil: "domcontentloaded" });
    await armGalleryFilterTransformEnd(mobilePage);
    await mobilePage.locator(".gallery-filter-trigger").click();
    await mobilePage.waitForFunction(() =>
      document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === true &&
      Boolean(document.querySelector('.gallery-filter-form--panel')?.getAttribute('data-popover-origin-x')),
    );
    await waitForGalleryFilterTransformEnd(mobilePage);
    await mobilePage.evaluate(() => new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    ));
    assert.equal(
      await mobilePage.locator("[data-gallery-color-hex]").evaluate((input) => input === document.activeElement),
      false,
      "opening the mobile Filters sheet does not autofocus the HEX editor or summon the keyboard",
    );
    const mobileTriggerHeight = await mobilePage.locator(".gallery-filter-trigger").evaluate((trigger) =>
      trigger.getBoundingClientRect().height,
    );
    assert.ok(mobileTriggerHeight >= 44, "the mobile Filters trigger meets the 44px touch target");
    await assertPopoverOriginMatchesAnchor(mobilePage, ".gallery-filter-form--panel", ".gallery-filter-trigger");
    await mobilePage.waitForFunction(() => {
      const panel = document.querySelector<HTMLElement>(".gallery-filter-form--panel");
      if (!panel) return false;
      const rect = panel.getBoundingClientRect();
      return Math.abs(rect.left) <= 1 && Math.abs(rect.top) <= 1 &&
        Math.abs(rect.width - window.innerWidth) <= 1 &&
        Math.abs(rect.height - window.innerHeight) <= 1;
    });
    const mobilePanel = await mobilePage.locator(".gallery-filter-form--panel").boundingBox();
    assert.ok(
      mobilePanel &&
        Math.abs(mobilePanel.x) <= 1 &&
        Math.abs(mobilePanel.y) <= 1 &&
        Math.abs(mobilePanel.width - 390) <= 1 &&
        Math.abs(mobilePanel.height - 844) <= 1,
      "the mobile Filters sheet preserves its full-screen layout while originating from the trigger",
    );
    await mobilePage.locator(".gallery-filter-panel-close").click();
    await mobilePage.waitForFunction(() => document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === false);
    await mobilePage.close();
  } finally {
    await browser.close();
  }
}

async function verifyInspectorSharedElementTransition(baseUrl: string, imageId: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
    const csrf = await page.locator('input[name="_csrf"]').inputValue();
    const login = await context.request.post(`${baseUrl}/login`, {
      form: { _csrf: csrf, password: "folio-runtime-smoke-password" },
    });
    assert.equal(login.status(), 200, await login.text());
    await page.goto(`${baseUrl}/?q=runtime-smoke-image`, { waitUntil: "domcontentloaded" });

    const card = page.locator(`.image-tile[data-image-id="${imageId}"]`).first();
    await card.waitFor({ state: "visible" });
    const thumbnail = card.locator(".image-frame img");
    await thumbnail.evaluate(async (node) => {
      const image = node as HTMLImageElement;
      if (!image.complete) await new Promise<void>((resolve) => {
        image.addEventListener("load", () => resolve(), { once: true });
        image.addEventListener("error", () => resolve(), { once: true });
      });
      if (image.naturalWidth > 0) await image.decode().catch(() => undefined);
    });
    assert.ok(await thumbnail.evaluate((node) => (node as HTMLImageElement).naturalWidth > 0),
      "the clicked thumbnail must be decoded before opening the inspector");

    await page.evaluate(() => {
      const root = document.documentElement;
      const originalTransition = document.startViewTransition.bind(document);
      const instrumented: typeof document.startViewTransition = (callback) => {
        root.dataset.inspectorTransitionCount = String(Number(root.dataset.inspectorTransitionCount || "0") + 1);
        const transition = originalTransition(callback);
        void transition.ready.then(() => {
          const group = getComputedStyle(root, "::view-transition-group(inspector-shared-image)");
          root.dataset.inspectorTransitionReady = "true";
          root.dataset.inspectorTransitionAnimationName = group.animationName;
          root.dataset.inspectorTransitionAnimationDuration = group.animationDuration;
        }).catch(() => {
          root.dataset.inspectorTransitionReady = "rejected";
        });
        return transition;
      };
      document.startViewTransition = instrumented;

      const originalDecode = HTMLImageElement.prototype.decode;
      let holdFirstPreviewDecode = true;
      let releasePreviewDecode: (() => void) | null = null;
      HTMLImageElement.prototype.decode = function () {
        if (!this.matches("[data-inspector-image]") || !holdFirstPreviewDecode) {
          return originalDecode.call(this);
        }
        // Hold only the initial open. History navigation must use native decode.
        holdFirstPreviewDecode = false;
        root.dataset.inspectorPreviewDecodePending = "true";
        return new Promise<void>((resolve, reject) => {
          releasePreviewDecode = () => {
            releasePreviewDecode = null;
            originalDecode.call(this).then(resolve, reject);
          };
        });
      };
      Object.assign(window, {
        releaseInspectorPreviewDecode: () => releasePreviewDecode?.(),
      });
    });

    const dialog = page.locator("#inspector");
    await card.locator(".image-link").click();
    await page.waitForFunction(() => document.documentElement.dataset.inspectorPreviewDecodePending === "true");
    assert.equal(await dialog.evaluate((node) => (node as HTMLDialogElement).open), false,
      "the inspector must wait for its preview to decode before starting the shared transition");
    await page.evaluate(() => {
      (window as Window & { releaseInspectorPreviewDecode?: () => void }).releaseInspectorPreviewDecode?.();
    });
    await dialog.waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    const openState = await page.evaluate((expectedId) => ({
      dialogOpen: (document.querySelector("#inspector") as HTMLDialogElement | null)?.open === true,
      sourceName: getComputedStyle(document.querySelector(`.image-tile[data-image-id="${expectedId}"] .image-frame img`)!).viewTransitionName,
      targetName: getComputedStyle(document.querySelector("[data-inspector-image]")!).viewTransitionName,
      sourceNameCleared: !document.querySelector(`.image-tile[data-image-id="${expectedId}"] .image-frame img`)?.classList.contains("inspector-shared-image-origin"),
      targetNameCleared: !document.querySelector("[data-inspector-image]")?.classList.contains("inspector-shared-image-target"),
      transitionCount: document.documentElement.dataset.inspectorTransitionCount,
      transitionReady: document.documentElement.dataset.inspectorTransitionReady,
      transitionAnimationName: document.documentElement.dataset.inspectorTransitionAnimationName,
      transitionAnimationDuration: document.documentElement.dataset.inspectorTransitionAnimationDuration,
    }), imageId);
    assert.equal(openState.dialogOpen, true);
    assert.equal(openState.sourceName, "none", "the source name is cleared after the open transition");
    assert.equal(openState.targetName, "none", "the inspector name is cleared after the open transition");
    assert.equal(openState.sourceNameCleared, true);
    assert.equal(openState.targetNameCleared, true);
    assert.equal(openState.transitionCount, "1", "opening a gallery card runs one shared transition");
    assert.equal(openState.transitionReady, "true", "Chromium creates the named shared-element transition group");
    assert.notEqual(openState.transitionAnimationName, "none", "the shared-element group has a live CSS animation");
    const transitionDurationMs = openState.transitionAnimationDuration?.endsWith("ms")
      ? Number.parseFloat(openState.transitionAnimationDuration)
      : Number.parseFloat(openState.transitionAnimationDuration || "") * 1000;
    assert.equal(transitionDurationMs, 420, "the image morph uses the authored 420ms motion");

    // The inspector close action follows its paired history entry back to the gallery.
    await page.locator("[data-close-inspector]").click();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    assert.equal(await card.isVisible(), true, "closing preserves the original gallery card");
    assert.equal(await page.evaluate(() => location.pathname), "/", "closing returns to the gallery URL");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "2",
      "closing runs the reverse shared transition");

    // Browser Forward restores the same viewer; Back then reverses it again.
    await page.goForward();
    await dialog.waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "3",
      "browser Forward reuses the same gallery image identity");
    await page.goBack();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    assert.equal(await card.isVisible(), true, "browser Back preserves the originating card in the gallery");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "4",
      "browser Back reverses the shared transition");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await card.locator(".image-link").click();
    await dialog.waitFor({ state: "visible" });
    assert.equal(await page.locator("html").getAttribute("class").then((value) =>
      value?.includes("is-inspector-image-transitioning") ?? false), false,
    "reduced motion opens the existing inspector without a shared spatial transition");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "4",
      "reduced motion bypasses the View Transition API");
    await page.locator("[data-close-inspector]").click();
    await dialog.waitFor({ state: "hidden" });
    await context.close();
  } finally {
    await browser.close();
  }
}

async function verifyResponsiveLayoutMatrix(baseUrl: string, imageId: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  const profiles = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'laptop', width: 1280, height: 800 },
    { name: 'tablet portrait', width: 768, height: 1024 },
    { name: 'small tablet portrait', width: 700, height: 900 },
    { name: 'mobile portrait', width: 390, height: 844 },
    { name: 'mobile landscape', width: 844, height: 390 },
    { name: 'narrow mobile / 400% reflow width', width: 320, height: 568 },
  ];
  const routes = [
    { name: 'gallery', path: '/', selector: '.gallery-filter-trigger' },
    { name: 'Settings Libraries', path: '/settings', selector: '.settings-layout' },
    { name: 'image inspector', path: `/images/${imageId}`, selector: '.inspector-dialog' },
  ];

  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    for (const profile of profiles) {
      await page.setViewportSize({ width: profile.width, height: profile.height });
      for (const route of routes) {
        await page.goto(baseUrl + route.path, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector(route.selector);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        if (route.name === 'image inspector') {
          await page.locator('.inspector-dialog').evaluate(async (dialog) => {
            await Promise.all(dialog.getAnimations().map((animation) =>
              animation.finished.catch(() => undefined),
            ));
          });
        }

        const layout = await page.evaluate(() => {
          const bounds = (selector: string) => {
            const element = document.querySelector<HTMLElement>(selector);
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return {
              left: rect.left,
              right: rect.right,
              top: rect.top,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
              clientWidth: element.clientWidth,
              scrollWidth: element.scrollWidth,
            };
          };
          return {
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            scrollX: window.scrollX,
            scrollY: window.scrollY,
            devicePixelRatio: window.devicePixelRatio,
            visualViewport: window.visualViewport ? {
              width: window.visualViewport.width,
              height: window.visualViewport.height,
              offsetLeft: window.visualViewport.offsetLeft,
              offsetTop: window.visualViewport.offsetTop,
              scale: window.visualViewport.scale,
            } : null,
            responsiveMedia: {
              max760: window.matchMedia('(max-width: 760px)').matches,
              max520: window.matchMedia('(max-width: 520px)').matches,
              min761: window.matchMedia('(min-width: 761px)').matches,
            },
            documentWidth: document.documentElement.scrollWidth,
            bodyWidth: document.body.scrollWidth,
            shellStyles: (() => {
              const describe = (selector: string) => {
                const element = document.querySelector<HTMLElement>(selector);
                if (!element) return null;
                const style = getComputedStyle(element);
                const rect = element.getBoundingClientRect();
                return {
                  left: rect.left,
                  right: rect.right,
                  width: rect.width,
                  display: style.display,
                  position: style.position,
                  gridTemplateColumns: style.gridTemplateColumns,
                  widthStyle: style.width,
                  minWidth: style.minWidth,
                  transform: style.transform,
                  filter: style.filter,
                  contain: style.contain,
                  overflow: style.overflow,
                };
              };
              return {
                appShell: describe('#app-shell'),
                sidebar: describe('#library-sidebar'),
                mainColumn: describe('.main-column'),
                contentRegion: describe('#content-region'),
              };
            })(),
            filterOverlay: (() => {
              const details = document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel');
              const panel = document.querySelector<HTMLElement>('.gallery-filter-form--panel');
              const backdrop = document.querySelector<HTMLElement>('.gallery-filter-backdrop');
              const ancestors: Array<Record<string, unknown>> = [];
              let current: HTMLElement | null = backdrop ?? panel;
              while (current) {
                const style = getComputedStyle(current);
                const rect = current.getBoundingClientRect();
                ancestors.push({
                  element: current.tagName.toLowerCase() +
                    (current.id ? `#${current.id}` : '') +
                    Array.from(current.classList).map((name) => `.${name}`).join(''),
                  left: rect.left,
                  right: rect.right,
                  top: rect.top,
                  width: rect.width,
                  height: rect.height,
                  position: style.position,
                  display: style.display,
                  transform: style.transform,
                  filter: style.filter,
                  backdropFilter: style.backdropFilter,
                  perspective: style.perspective,
                  contain: style.contain,
                  willChange: style.willChange,
                  overflow: style.overflow,
                  zoom: style.zoom,
                });
                current = current.parentElement;
              }
              return {
                detailsOpen: details?.open ?? null,
                panel: bounds('.gallery-filter-form--panel'),
                backdrop: bounds('.gallery-filter-backdrop'),
                scrollRegion: bounds('.gallery-filter-scroll--panel'),
                ancestors: ancestors.slice(0, 10),
              };
            })(),
            overflowCandidates: Array.from(document.querySelectorAll<HTMLElement>('body *'))
              .map((element) => {
                const rect = element.getBoundingClientRect();
                const style = getComputedStyle(element);
                return {
                  selector: element.tagName.toLowerCase() +
                    (element.id ? `#${element.id}` : '') +
                    Array.from(element.classList).map((name) => `.${name}`).join(''),
                  left: Math.round(rect.left),
                  right: Math.round(rect.right),
                  width: Math.round(rect.width),
                  scrollWidth: element.scrollWidth,
                  clientWidth: element.clientWidth,
                  display: style.display,
                  position: style.position,
                  minWidth: style.minWidth,
                  whiteSpace: style.whiteSpace,
                };
              })
              .filter((element) => element.width > 0 &&
                (element.right > window.innerWidth + 1 || element.scrollWidth > element.clientWidth + 1))
              .sort((left, right) => Math.max(right.right - window.innerWidth, right.scrollWidth - right.clientWidth) -
                Math.max(left.right - window.innerWidth, left.scrollWidth - left.clientWidth))
              .slice(0, 16),
            appShell: bounds('#app-shell'),
            mainColumn: bounds('.main-column'),
            contentRegion: bounds('#content-region'),
            settingsLayout: bounds('.settings-layout'),
            settingsGridColumns: (() => {
              const element = document.querySelector<HTMLElement>('.settings-layout');
              return element ? getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length : 0;
            })(),
            inspector: bounds('.inspector-dialog'),
            inspectorWrapper: bounds('#inspector-content'),
            inspectorWrapperIsDirectChild: document.querySelector('#inspector-content')?.parentElement?.matches('dialog.inspector-dialog') ?? false,
            inspectorHeader: bounds('.inspector-header'),
            inspectorContent: bounds('.inspector-content'),
            inspectorWrapperStyle: (() => {
              const element = document.querySelector<HTMLElement>('#inspector-content');
              if (!element) return null;
              const style = getComputedStyle(element);
              return {
                display: style.display,
                flexGrow: style.flexGrow,
                minHeight: style.minHeight,
                overflow: style.overflow,
              };
            })(),
            inspectorGridStyle: (() => {
              const element = document.querySelector<HTMLElement>('.inspector-content');
              if (!element) return null;
              const style = getComputedStyle(element);
              return { display: style.display, overflow: style.overflow };
            })(),
            inspectorStyle: (() => {
              const element = document.querySelector<HTMLElement>('.inspector-dialog');
              if (!element) return null;
              const style = getComputedStyle(element);
              return {
                position: style.position,
                inset: style.inset,
                top: style.top,
                right: style.right,
                bottom: style.bottom,
                left: style.left,
                width: style.width,
                height: style.height,
                minWidth: style.minWidth,
                maxWidth: style.maxWidth,
                minHeight: style.minHeight,
                maxHeight: style.maxHeight,
                margin: style.margin,
                boxSizing: style.boxSizing,
              };
            })(),
            inspectorContentStyle: (() => {
              const element = document.querySelector<HTMLElement>('.inspector-content');
              if (!element) return null;
              const style = getComputedStyle(element);
              return { display: style.display, flexDirection: style.flexDirection };
            })(),
            inspectorDetailsOverflowY: (() => {
              const element = document.querySelector<HTMLElement>('.inspector-details');
              return element ? getComputedStyle(element).overflowY : null;
            })(),
            inspectorDetails: bounds('.inspector-details'),
            inspectorPreview: bounds('.inspector-preview-shell'),
          };
        });

        const context = `${route.name} at ${profile.name} (${profile.width}×${profile.height})`;
        assert.ok(layout.documentWidth <= profile.width + 1,
          `${context}: document created horizontal overflow (${layout.documentWidth}px); diagnostics: ${JSON.stringify({
            viewport: {
              width: layout.viewportWidth,
              height: layout.viewportHeight,
              scrollX: layout.scrollX,
              scrollY: layout.scrollY,
              devicePixelRatio: layout.devicePixelRatio,
              visualViewport: layout.visualViewport,
              responsiveMedia: layout.responsiveMedia,
            },
            shell: layout.shellStyles,
            filters: layout.filterOverlay,
            candidates: layout.overflowCandidates,
          })}`);
        assert.ok(layout.bodyWidth <= profile.width + 1,
          `${context}: body created horizontal overflow (${layout.bodyWidth}px)`);

        for (const [name, region] of [
          ['app shell', layout.appShell],
          ['main column', layout.mainColumn],
          ['content region', layout.contentRegion],
        ] as const) {
          assert.ok(region, `${context}: ${name} is missing`);
          assert.ok(region.left >= -1 && region.right <= profile.width + 1,
            `${context}: ${name} escapes the viewport (${region.left}–${region.right}px)`);
          assert.ok(region.scrollWidth <= region.clientWidth + 1,
            `${context}: ${name} has horizontal content overflow (${region.scrollWidth} > ${region.clientWidth}px)`);
        }

        if (profile.width <= 760) {
          const sidebar = await page.locator('#library-sidebar').boundingBox();
          assert.ok(sidebar, `${context}: mobile navigation drawer is present`);
          assert.ok(
            sidebar.width <= Math.min(profile.width * 0.84, 310) + 1,
            `${context}: mobile navigation drawer exceeds its width cap (${sidebar.width}px)`,
          );
        }

        if (route.name === 'gallery' && profile.width <= 760) {
          const filterDisclosure = page.locator('.gallery-filter-disclosure--panel');
          const filterBackdrop = page.locator('.gallery-filter-backdrop');
          const filterPanel = page.locator('.gallery-filter-form--panel');
          assert.equal(await filterDisclosure.evaluate((element) => (element as HTMLDetailsElement).open), false,
            `${context}: Filters starts closed`);
          assert.equal(await filterBackdrop.evaluate((element) => getComputedStyle(element).display), 'none',
            `${context}: closed Filters must not render its fixed backdrop`);
          const closedPanelStyle = await filterPanel.evaluate((element) => {
            const style = getComputedStyle(element);
            return { display: style.display, position: style.position };
          });
          assert.equal(closedPanelStyle.display, 'none',
            `${context}: closed Filters panel content must not remain in layout (${JSON.stringify(closedPanelStyle)})`);
          assert.notEqual(closedPanelStyle.position, 'fixed',
            `${context}: closed Filters panel must not escape the collapsed disclosure as a fixed overlay (${closedPanelStyle.position})`);

          await armGalleryFilterTransformEnd(page);
    await page.locator('.gallery-filter-trigger').click();
          await page.waitForFunction(() =>
            document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel')?.open === true,
          );
          await waitForGalleryFilterTransformEnd(page);
          await page.waitForFunction(() => {
            const panel = document.querySelector<HTMLElement>('.gallery-filter-form--panel');
            if (!panel) return false;
            const rect = panel.getBoundingClientRect();
            return Math.abs(rect.left) <= 1 && Math.abs(rect.top) <= 1 &&
              Math.abs(rect.width - window.innerWidth) <= 1 &&
              Math.abs(rect.height - window.innerHeight) <= 1;
          });
          const [panelBounds, backdropBounds, expandedDocumentWidth] = await Promise.all([
            page.locator('.gallery-filter-form--panel').boundingBox(),
            filterBackdrop.boundingBox(),
            page.evaluate(() => document.documentElement.scrollWidth),
          ]);
          assert.ok(panelBounds && backdropBounds, `${context}: opened Filters sheet and backdrop are rendered`);
          assert.ok(
            panelBounds.x >= -1 && panelBounds.x <= 1 &&
            panelBounds.y >= -1 && panelBounds.y <= 1 &&
            panelBounds.width >= profile.width - 2 &&
            panelBounds.height >= profile.height - 2,
            `${context}: opened Filters sheet should cover the viewport (${JSON.stringify(panelBounds)})`,
          );
          assert.ok(
            backdropBounds.x >= -1 && backdropBounds.x <= 1 &&
            backdropBounds.y >= -1 && backdropBounds.y <= 1 &&
            backdropBounds.width >= profile.width - 2 &&
            backdropBounds.height >= profile.height - 2,
            `${context}: opened Filters backdrop should cover the viewport (${JSON.stringify(backdropBounds)})`,
          );
          assert.ok(
            expandedDocumentWidth <= profile.width + 1,
            `${context}: opening Filters created horizontal document overflow (${expandedDocumentWidth}px)`,
          );
          await filterDisclosure.evaluate((element) => { (element as HTMLDetailsElement).open = false; });
        }

        if (route.name === 'gallery') {
          assert.equal(await page.locator('.gallery-filter-count').count(), 0,
            `${context}: the Filters trigger must not show a count when no filter groups are active`);
          await page.evaluate(() => {
            const list = document.querySelector<HTMLElement>('.sidebar-project-list');
            if (list) {
              const row = document.createElement('li');
              row.className = 'sidebar-project-row';
              const link = document.createElement('a');
              link.className = 'sidebar-project-link';
              link.href = '#responsive-fixture';
              const icon = document.createElement('span');
              icon.className = 'material-symbols-outlined sidebar-project-icon';
              icon.textContent = 'folder';
              const name = document.createElement('span');
              name.className = 'sidebar-project-name';
              name.textContent = 'Long project name for responsive layout coverage '.repeat(8);
              link.append(icon, name);
              row.append(link);
              list.append(row);
            }

            const stack = document.querySelector<HTMLElement>('#notification-toast-stack');
            if (stack) {
              stack.dataset.open = 'true';
              const toast = document.createElement('article');
              toast.className = 'notification-toast notification--warning';
              const icon = document.createElement('span');
              icon.className = 'notification-icon';
              icon.setAttribute('aria-hidden', 'true');
              icon.textContent = 'info';
              const copy = document.createElement('div');
              copy.className = 'notification-copy';
              const message = document.createElement('p');
              message.className = 'notification-message';
              message.textContent = 'A deliberately long notification message for responsive layout testing. '.repeat(12);
              copy.append(message);
              const close = document.createElement('button');
              close.className = 'notification-close';
              close.type = 'button';
              close.setAttribute('aria-label', 'Dismiss test notification');
              close.textContent = '×';
              toast.append(icon, copy, close);
              stack.append(toast);
            }
          });

          const overlayBounds = await page.evaluate(() => {
            const bounds = (selector: string) => {
              const element = document.querySelector<HTMLElement>(selector);
              if (!element) return null;
              const rect = element.getBoundingClientRect();
              return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
            };
            return {
              toastStack: bounds('#notification-toast-stack'),
              toast: bounds('#notification-toast-stack .notification-toast'),
            };
          });
          assert.ok(overlayBounds.toastStack, `${context}: notification stack is missing`);
          assert.ok(overlayBounds.toastStack.left >= -1 && overlayBounds.toastStack.right <= profile.width + 1,
            `${context}: long notification stack escapes the viewport`);
          assert.ok(overlayBounds.toast, `${context}: long notification fixture is missing`);
          assert.ok(overlayBounds.toast.left >= -1 && overlayBounds.toast.right <= profile.width + 1,
            `${context}: long notification escapes the viewport`);
          await page.locator('#notification-toast-stack').evaluate((stack) => {
            (stack as HTMLElement).dataset.open = 'false';
            stack.replaceChildren();
          });

          await armGalleryFilterTransformEnd(page);
    await page.locator('.gallery-filter-trigger').click();
          await page.waitForFunction(() =>
            document.querySelector('.gallery-filter-disclosure--panel')?.matches(':open') === true,
          );
          await waitForGalleryFilterTransformEnd(page);
          if (profile.width <= 760) {
            await page.waitForFunction(() => {
              const panel = document.querySelector<HTMLElement>('.gallery-filter-form--panel');
              if (!panel) return false;
              const rect = panel.getBoundingClientRect();
              return Math.abs(rect.left) <= 1 && Math.abs(rect.top) <= 1 &&
                Math.abs(rect.width - window.innerWidth) <= 1 &&
                Math.abs(rect.height - window.innerHeight) <= 1;
            });
          } else {
            await page.waitForFunction(() => {
              const panel = document.querySelector<HTMLElement>('.gallery-filter-form--panel');
              if (!panel) return false;
              const rect = panel.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0 &&
                rect.right > 0 && rect.bottom > 0 &&
                rect.left < window.innerWidth && rect.top < window.innerHeight;
            });
          }
          const shapeGroup = page.locator('.gallery-filter-form--panel fieldset.gallery-filter-section')
            .filter({ hasText: 'Shape and dimensions' });
          assert.equal(await shapeGroup.count(), 1,
            `${context}: orientation controls must remain in the Shape and dimensions group`);
          const orientationIcon = shapeGroup.locator('.gallery-filter-field-label--icon .material-symbols-outlined');
          assert.equal((await orientationIcon.textContent())?.trim(), 'screen_rotation_alt',
            `${context}: orientation must use the combined portrait-and-landscape icon`);
          const orientationOptions = shapeGroup.locator('[role="radiogroup"][aria-label="Image orientation"]');
          assert.equal(await orientationOptions.count(), 1,
            `${context}: orientation choices must remain grouped and accessible`);
          assert.ok(await orientationOptions.locator('input[name="orientation"]').count() > 0,
            `${context}: the orientation group must expose its radio inputs`);
          const filterPanel = await page.locator('.gallery-filter-form--panel').boundingBox();
          assert.ok(filterPanel, `${context}: Filters panel is not rendered`);
          assert.ok(filterPanel.x >= -1 && filterPanel.x + filterPanel.width <= profile.width + 1,
            `${context}: Filters panel escapes the viewport horizontally`);
          assert.ok(filterPanel.y >= -1 && filterPanel.y + filterPanel.height <= profile.height + 1,
            `${context}: Filters panel escapes the viewport vertically (${filterPanel.y}–${filterPanel.y + filterPanel.height}px)`);

          const filterSurface = await page.evaluate(() => {
            const backdrop = document.querySelector<HTMLElement>('.gallery-filter-backdrop');
            const panel = document.querySelector<HTMLElement>('.gallery-filter-form--panel');
            if (!backdrop || !panel) return null;
            const bounds = (element: HTMLElement) => {
              const rect = element.getBoundingClientRect();
              return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
            };
            const backdropStyle = getComputedStyle(backdrop);
            const panelStyle = getComputedStyle(panel);
            return {
              backdrop: { ...bounds(backdrop), display: backdropStyle.display, position: backdropStyle.position },
              panel: { ...bounds(panel), display: panelStyle.display, position: panelStyle.position },
              viewport: { width: window.innerWidth, height: window.innerHeight },
            };
          });
          assert.ok(filterSurface, `${context}: Filters sheet and backdrop must be rendered`);
          if (profile.width <= 760) {
            assert.equal(filterSurface.backdrop.display, 'block',
              `${context}: mobile Filters must show its backdrop`);
            assert.equal(filterSurface.backdrop.position, 'fixed',
              `${context}: mobile Filters backdrop must remain fixed to the viewport`);
            assert.equal(filterSurface.panel.position, 'fixed',
              `${context}: mobile Filters sheet must be fixed to the viewport`);
            for (const [name, surface] of [
              ['backdrop', filterSurface.backdrop],
              ['sheet', filterSurface.panel],
            ] as const) {
              assert.ok(Math.abs(surface.left) <= 1 && Math.abs(surface.top) <= 1 &&
                Math.abs(surface.width - filterSurface.viewport.width) <= 1 &&
                Math.abs(surface.height - filterSurface.viewport.height) <= 1,
              `${context}: mobile Filters ${name} must cover the viewport; bounds=${JSON.stringify(surface)}, viewport=${JSON.stringify(filterSurface.viewport)}`);
            }
          } else {
            assert.equal(filterSurface.backdrop.display, 'none',
              `${context}: desktop Filters must not render the mobile backdrop`);
          }

          await page.locator('.gallery-filter-panel-close').click();
          await page.waitForFunction(() => {
            const disclosure = document.querySelector('details.gallery-filter-disclosure--panel');
            const trigger = disclosure?.querySelector(':scope > summary');
            return disclosure?.matches(':open') === false && document.activeElement === trigger;
          });
          if (profile.width === 1440) {
            await page.setExtraHTTPHeaders({ 'HX-Request': 'true' });
            await page.goto(
              `${baseUrl}/?orientation=landscape&format=PNG&min_width=800&min_height=600`,
              { waitUntil: 'domcontentloaded' },
            );
            await page.setExtraHTTPHeaders({});
            const activeFilterCount = page.locator('.gallery-filter-count');
            await activeFilterCount.waitFor({ state: 'visible' });
            assert.equal((await activeFilterCount.textContent())?.trim(), '3',
              'the Filters trigger must show one count for each active filter group');
          }
        }

        if (route.name === 'Settings Libraries') {
          const pathInput = page.locator('.source-path-control input').first();
          if (await pathInput.count()) {
            await pathInput.fill(`/library/${'very-long-folder-name/'.repeat(24)}design-references`);
          }

          const settingsBounds = await page.locator('.settings-layout').boundingBox();
          assert.ok(settingsBounds, `${context}: Settings layout is not rendered`);
          assert.ok(settingsBounds.x >= -1 && settingsBounds.x + settingsBounds.width <= profile.width + 1,
            `${context}: Settings layout escapes the viewport horizontally`);
          assert.equal(layout.settingsGridColumns, 1,
            `${context}: Settings must remain a single-column layout`);

          await page.locator('[data-open-add-folder]').click();
          await page.waitForFunction(() =>
            document.querySelector<HTMLDialogElement>('#add-folder-dialog')?.open === true,
          );
          const addDialog = await page.locator('#add-folder-dialog').boundingBox();
          assert.ok(addDialog, `${context}: Add folder dialog is not rendered`);
          assert.ok(addDialog.x >= -1 && addDialog.x + addDialog.width <= profile.width + 1,
            `${context}: Add folder dialog escapes the viewport horizontally`);
          assert.ok(addDialog.y >= -1 && addDialog.y + addDialog.height <= profile.height + 1,
            `${context}: Add folder dialog escapes the viewport vertically`);
          await page.locator('[data-close-add-folder]').first().click();
          await page.waitForFunction(() =>
            document.querySelector<HTMLDialogElement>('#add-folder-dialog')?.open === false,
          );
        }

        if (route.name === 'image inspector') {
          await page.evaluate(() => {
            for (const path of document.querySelectorAll<HTMLElement>('.inspector-details .detail-path')) {
              path.textContent = 'D:\\' + 'long-reference-folder-name\\'.repeat(24) + 'final-image-reference.png';
            }
          });
          const inspector = layout.inspector;
          const details = layout.inspectorDetails;
          const preview = layout.inspectorPreview;
          assert.ok(inspector && inspector.width > 0 && inspector.height > 0,
            `${context}: inspector dialog is not visible`);
          assert.ok(inspector.left >= -1 && inspector.right <= profile.width + 1 &&
            inspector.top >= -1 && inspector.bottom <= profile.height + 1,
          `${context}: inspector dialog escapes the viewport; bounds=${JSON.stringify({ inspector, style: layout.inspectorStyle })}`);
          assert.ok(details && details.width > 0 && details.height > 0,
            `${context}: inspector details rail is not visible`);
          assert.ok(preview && preview.width > 0 && preview.height > 0,
            `${context}: inspector preview stage is not visible`);
          if (profile.width <= 760) {
            assert.equal(layout.inspectorContentStyle?.display, 'flex',
              `${context}: mobile inspector content must use a flex layout`);
            assert.equal(layout.inspectorContentStyle?.flexDirection, 'column',
              `${context}: mobile inspector preview and details must be stacked vertically`);
            assert.equal(layout.inspectorDetailsOverflowY, 'auto',
              `${context}: mobile inspector details must remain independently scrollable`);
            assert.ok(preview.bottom <= details.top + 1,
              `${context}: inspector details must follow the preview stage`);
            assert.ok(inspector.width >= profile.width - 14 && inspector.width <= profile.width + 1,
              `${context}: tablet/mobile inspector dialog must remain within the viewport bounds`);
            assert.ok(inspector.height >= profile.height - 14 && inspector.height <= profile.height + 1,
              `${context}: tablet/mobile inspector dialog must remain within the viewport bounds vertically`);
          }
          if (profile.width <= 420) {
            assert.ok(Math.abs(inspector.width - profile.width) <= 1,
              `${context}: narrow mobile inspector must use the full viewport width`);
            assert.ok(Math.abs(inspector.height - profile.height) <= 1,
              `${context}: narrow mobile inspector must use the full viewport height`);
          }
          if (profile.width >= 761 && profile.height > 540) {
            const wrapper = layout.inspectorWrapper;
            const header = layout.inspectorHeader;
            const content = layout.inspectorContent;
            assert.ok(wrapper && header && content,
              `${context}: desktop inspector wrapper/header/content regions are required`);
            assert.equal(layout.inspectorWrapperIsDirectChild, true,
              `${context}: the inspector content wrapper must be a direct child of the dialog`);
            assert.equal(layout.inspectorWrapperStyle?.display, 'flex',
              `${context}: inspector wrapper must use a flex layout`);
            assert.equal(layout.inspectorWrapperStyle?.flexGrow, '1',
              `${context}: inspector wrapper must fill the dialog's remaining height`);
            assert.equal(layout.inspectorWrapperStyle?.minHeight, '0px',
              `${context}: inspector wrapper must allow its content to shrink`);
            assert.equal(layout.inspectorWrapperStyle?.overflow, 'hidden',
              `${context}: inspector wrapper must contain its content`);
            assert.equal(layout.inspectorGridStyle?.display, 'grid',
              `${context}: desktop inspector preview/details must use a grid row`);
            assert.equal(layout.inspectorGridStyle?.overflow, 'hidden',
              `${context}: inspector grid row must clip content to its bounds`);
            assert.ok(Math.abs(header.top - wrapper.top) <= 1,
              `${context}: fixed inspector header must start at the wrapper top`);
            assert.ok(Math.abs(content.top - header.bottom) <= 1,
              `${context}: inspector content must start below the fixed header`);
            assert.ok(Math.abs(content.bottom - wrapper.bottom) <= 1,
              `${context}: inspector content must fill the wrapper below its header`);
            assert.ok(Math.abs(preview.top - content.top) <= 1 &&
              Math.abs(preview.bottom - content.bottom) <= 1,
            `${context}: inspector preview must fill the content row vertically`);
            assert.ok(Math.abs(details.top - content.top) <= 1 &&
              Math.abs(details.bottom - content.bottom) <= 1,
            `${context}: inspector details rail must fill the content row vertically`);
            assert.ok(preview.right <= details.left + 1,
              `${context}: desktop inspector preview and details must occupy separate horizontal columns`);
            const expectedHeight = Math.min(profile.height * 0.9, 900);
            assert.ok(Math.abs(inspector.height - expectedHeight) <= 1,
              `${context}: inspector dialog height should follow its desktop viewport cap (${expectedHeight}px)`);
          }
          const detailOverflow = await page.locator('.inspector-details').evaluate((element) => ({
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
          }));
          assert.ok(detailOverflow.scrollWidth <= detailOverflow.clientWidth + 1,
            `${context}: long inspector paths create horizontal details overflow (${detailOverflow.scrollWidth} > ${detailOverflow.clientWidth}px)`);
          const postFixtureWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          assert.ok(postFixtureWidth <= profile.width + 1,
            `${context}: long inspector paths expand the document horizontally`);
        }
      }
    }
  } finally {
    await browser.close();
  }
}


async function verifyInspectorProjectPickerInteractions(
  baseUrl: string,
  imageId: string,
  projectName: string,
): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const tabletPage = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await tabletPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    const [tabletSidebarBounds, tabletDensityBounds] = await Promise.all([
      tabletPage.locator('#library-sidebar').boundingBox(),
      tabletPage.locator('.gallery-density').boundingBox(),
    ]);
    assert.ok(tabletSidebarBounds && tabletDensityBounds, 'the tablet gallery and sidebar are rendered');
    assert.ok(
      tabletDensityBounds.x >= tabletSidebarBounds.x + tabletSidebarBounds.width - 1,
      `gallery toolbar should begin after the sidebar at 900px: ${JSON.stringify({ tabletSidebarBounds, tabletDensityBounds })}`,
    );
    await tabletPage.close();

    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });

    const card = page.locator(`.image-tile[data-image-id="${imageId}"]`);
    await card.waitFor({ state: 'visible' });
    const originalAction = card.locator('[data-gallery-open-original]');
    assert.equal(await originalAction.getAttribute('href'), `/media/${imageId}`);
    assert.equal(await originalAction.getAttribute('target'), '_blank');
    assert.match(await originalAction.getAttribute('rel') ?? '', /noreferrer/);

    const categoryRail = page.locator('.gallery-category-rail');
    assert.ok(await categoryRail.locator('.gallery-category-chip').count() > 0,
      'the gallery exposes current categories as quick browse chips');
    const filterTrigger = page.locator('.gallery-filter-trigger');
    const filterStyle = await filterTrigger.evaluate((element) => ({
      borderRadius: getComputedStyle(element).borderRadius,
      minHeight: getComputedStyle(element).minHeight,
    }));
    assert.equal(filterStyle.borderRadius, '999px', 'Filters uses the compact pill treatment');
    assert.equal(filterStyle.minHeight, '40px', 'Filters remains a comfortable pointer and touch target');

    const quickAdd = page.locator('.image-tile[data-image-id="' + imageId + '"] [data-gallery-add-to-project]');
    await quickAdd.waitFor({ state: 'visible' });
    await card.hover();
    const galleryUrlBeforeAdd = page.url();
    const inspectorRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/images/' + imageId) inspectorRequests.push(request.url());
    });
    const galleryPickerResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/projects/images/' + imageId + '/project-picker' &&
      response.request().method() === 'GET',
    );
    await quickAdd.click();
    const galleryPickerResponse = await galleryPickerResponsePromise;
    assert.equal(galleryPickerResponse.status(), 200, 'card Add lazy-loads the shared picker choices');
    await page.waitForFunction((expectedImageId) => {
      const picker = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      return picker?.dataset.imageId === expectedImageId && picker.matches(':popover-open');
    }, imageId);
    assert.equal(page.url(), galleryUrlBeforeAdd, 'card Add must not navigate or change the current gallery URL');
    assert.deepEqual(inspectorRequests, [], 'card Add must not issue the image-inspector request');
    assert.equal(await page.locator('[data-inspector-project-picker]').count(), 1, 'the app renders one shared project picker');
    assert.equal(await quickAdd.getAttribute('aria-controls'), 'project-membership-picker');
    assert.equal(await quickAdd.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('[data-inspector-project-picker]').evaluate((picker) => picker.closest('#inspector') !== null),
      false, 'gallery picker remains outside the closed inspector dialog');
    await page.waitForFunction(() => {
      const searchInput = document.querySelector<HTMLElement>('[data-inspector-project-search]');
      return searchInput !== null && document.activeElement === searchInput;
    });


    // The shared picker lives in the document top layer, outside the card.
    // Moving the pointer into it must not hide the originating card actions.
    const galleryPicker = page.locator('[data-inspector-project-picker]');
    await galleryPicker.hover();
    await page.waitForTimeout(180);
    const actionStateWhilePickerHovered = await page.locator(
      '.image-tile[data-image-id="' + imageId + '"] .gallery-card-actions',
    ).evaluate((element) => {
      const style = getComputedStyle(element);
      const card = element.closest<HTMLElement>('.image-tile');
      const thumbnail = card?.querySelector<HTMLElement>('.image-frame img');
      const picker = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      return {
        opacity: style.opacity,
        pointerEvents: style.pointerEvents,
        cardTransform: card ? getComputedStyle(card).transform : 'none',
        thumbnailTransform: thumbnail ? getComputedStyle(thumbnail).transform : 'none',
        pickerHovered: Boolean(picker?.matches(':hover') || picker?.querySelector(':hover')),
      };
    });
    assert.equal(actionStateWhilePickerHovered.pickerHovered, true,
      'the pointer must actually be over the open shared picker');
    assert.equal(actionStateWhilePickerHovered.opacity, '1',
      'the originating card actions stay visible while its project picker is hovered');
    assert.equal(actionStateWhilePickerHovered.pointerEvents, 'auto',
      'the originating card actions remain operable while its project picker is hovered');
    assert.notEqual(actionStateWhilePickerHovered.cardTransform, 'none',
      'the originating card keeps its raised hover treatment while its project picker is hovered');
    assert.notEqual(actionStateWhilePickerHovered.thumbnailTransform, 'none',
      'the originating thumbnail keeps its hover zoom while its project picker is hovered');

    // Exercise membership actions from a gallery card, not only from the inspector.
    const galleryRow = page.locator('[data-inspector-project-option]').filter({ hasText: projectName });
    const galleryAddAction = galleryRow.locator('[data-inspector-project-picker-action]');
    assert.equal(await galleryAddAction.getAttribute('data-project-action'), 'add');

    // A 2xx response with an error fragment is not a successful membership mutation.
    await page.route('**/projects/add-image', (route) => route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<div id="inspector-project-picker-results"><p class="inspector-project-picker-message inspector-project-picker-message--error" role="alert">The project could not be updated.</p></div>',
    }));
    await galleryAddAction.click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('#inspector-project-picker-results .inspector-project-picker-message--error')?.textContent?.includes('could not be updated') === true,
    );
    assert.equal(await galleryAddAction.getAttribute('data-project-action'), 'add');
    assert.equal(await galleryAddAction.evaluate((button) =>
      button.classList.contains("is-confirmation-pulsing") ||
      getComputedStyle(button, "::after").animationName !== "none",
    ), false, "an HTTP 200 error fragment must not trigger a success pulse");
    await page.unroute('**/projects/add-image');

    await galleryAddAction.click();
    await assertConfirmationPulse(
      page,
      '[data-inspector-project-option][data-project-name="' + projectName.toLocaleLowerCase() + '"] [data-inspector-project-picker-action]',
    );
    await page.waitForFunction((expectedName) => {
      const row = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-option]'))
        .find((candidate) => candidate.dataset.projectName === expectedName.toLocaleLowerCase());
      return row?.querySelector<HTMLElement>('[data-inspector-project-picker-action]')?.dataset.projectAction === 'remove';
    }, projectName);
    const galleryRemoveAction = galleryRow.locator('[data-inspector-project-picker-action]');
    assert.equal(await galleryRemoveAction.getAttribute('data-project-action'), 'remove');
    await galleryRemoveAction.click();
    await assertConfirmationPulse(
      page,
      '[data-inspector-project-option][data-project-name="' + projectName.toLocaleLowerCase() + '"] [data-inspector-project-picker-action]',
    );
    await page.waitForFunction((expectedName) => {
      const row = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-option]'))
        .find((candidate) => candidate.dataset.projectName === expectedName.toLocaleLowerCase());
      return row?.querySelector<HTMLElement>('[data-inspector-project-picker-action]')?.dataset.projectAction === 'add';
    }, projectName);

    // Duplicate-name validation stays visible in the project editor; successful
    // creation then adds this same image and reopens the same anchored picker.
    const createProjectName = 'Folio gallery picker created project';
    await page.locator('[data-project-picker-create]').click();
    const projectEditor = page.locator('#project-editor-dialog');
    await projectEditor.waitFor({ state: 'visible' });

    // The project editor is a native single-choice radio group. The checked
    // sample carries its own circular check badge; no separate selected list
    // or accent-filled label is used.
    const projectNone = projectEditor.locator('label.project-color-option').filter({ hasText: 'None' });
    const projectNoneRadio = projectEditor.locator('input[name="color"][value="none"]');
    const projectNoneBadge = projectNone.locator('.project-color-selection-check');
    assert.equal(await projectNoneRadio.isChecked(), true, 'new projects begin with the native None radio selected');
    await page.waitForFunction(() => {
      const radio = document.querySelector<HTMLInputElement>('#project-editor-dialog input[name="color"][value="none"]');
      const badge = radio?.parentElement?.querySelector<HTMLElement>('.project-color-selection-check');
      return Boolean(radio?.checked && badge && Number(getComputedStyle(badge).opacity) >= 0.99);
    });
    assert.ok(
      Number(await projectNoneBadge.evaluate((badge) => getComputedStyle(badge).opacity)) >= 0.99,
      'None displays its selected check badge',
    );
    const noneAppearance = await projectNone.evaluate((label) => {
      const sample = label.querySelector<HTMLElement>('.project-color-swatch');
      const target = label.querySelector<HTMLElement>('.project-color-swatch-wrap');
      return {
        sampleRadius: sample ? getComputedStyle(sample).borderRadius : '',
        nonePattern: sample ? getComputedStyle(sample).backgroundImage : '',
        targetWidth: target?.getBoundingClientRect().width ?? 0,
        targetHeight: target?.getBoundingClientRect().height ?? 0,
      };
    });
    assert.equal(noneAppearance.sampleRadius, '50%', 'None uses a circular no-colour sample');
    assert.match(noneAppearance.nonePattern, /repeating-linear-gradient/);
    assert.equal(noneAppearance.targetWidth, 40, 'project swatches use the shared 40px desktop target');
    assert.equal(noneAppearance.targetHeight, 40, 'project swatches use the shared 40px desktop target');

    const violetChoice = projectEditor.locator('label.project-color-option').filter({ hasText: 'Violet' });
    const violetRadio = projectEditor.locator('input[name="color"][value="#a855f7"]');
    const roseRadio = projectEditor.locator('input[name="color"][value="#ec4899"]');
    const violetBadge = violetChoice.locator('.project-color-selection-check');
    await violetChoice.click();
    await page.waitForFunction(() => {
      const radio = document.querySelector<HTMLInputElement>('#project-editor-dialog input[name="color"][value="#a855f7"]');
      const badge = radio?.parentElement?.querySelector<HTMLElement>('.project-color-selection-check');
      return Boolean(radio?.checked && badge && Number(getComputedStyle(badge).opacity) >= 0.99);
    });
    assert.equal(await violetRadio.isChecked(), true, 'choosing Violet selects exactly its native radio');
    const lightBadge = await violetBadge.evaluate((badge) => ({
      background: getComputedStyle(badge).backgroundColor,
      tick: getComputedStyle(badge, '::after').borderRightColor,
    }));
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    const darkBadge = await violetBadge.evaluate((badge) => ({
      background: getComputedStyle(badge).backgroundColor,
      tick: getComputedStyle(badge, '::after').borderRightColor,
    }));
    assert.notEqual(darkBadge.background, lightBadge.background, 'the selection badge uses the dark-theme accent token');
    assert.notEqual(darkBadge.tick, lightBadge.tick, 'the badge checkmark uses the dark-theme contrast token');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

    await violetRadio.focus();
    await violetRadio.press('ArrowRight');
    await page.waitForFunction(() => {
      const radio = document.querySelector<HTMLInputElement>('#project-editor-dialog input[name="color"][value="#ec4899"]');
      const badge = radio?.parentElement?.querySelector<HTMLElement>('.project-color-selection-check');
      return Boolean(radio?.checked && badge && Number(getComputedStyle(badge).opacity) >= 0.99);
    });
    assert.equal(await roseRadio.isChecked(), true, 'native radio arrow-key navigation selects the next colour');
    await projectNone.click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLInputElement>('#project-editor-dialog input[name="color"][value="none"]')?.checked === true,
    );

    assert.equal(await projectEditor.locator('[data-project-editor-image-id]').inputValue(), imageId);
    assert.equal(await projectEditor.locator('[data-project-editor-from-picker]').inputValue(), 'true');
    const projectNameField = projectEditor.locator('#project-editor-name');
    await projectNameField.fill(projectName);
    const duplicateResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/projects' && response.request().method() === 'POST',
    );
    await projectEditor.locator('[data-project-editor-submit]').click();
    const duplicateResponse = await duplicateResponsePromise;
    assert.equal(duplicateResponse.status(), 200);
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('[data-project-editor-feedback]')?.textContent?.includes('A project with that name already exists.') === true,
    );
    await projectNameField.fill(createProjectName);
    const createResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/projects' && response.request().method() === 'POST',
    );
    await projectEditor.locator('[data-project-editor-submit]').click();
    const createResponse = await createResponsePromise;
    assert.equal(createResponse.status(), 200);
    await projectEditor.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => {
      const picker = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      return picker?.matches(':popover-open') === true &&
        picker.dataset.imageId !== '' &&
        document.activeElement?.matches('[data-inspector-project-search]') === true;
    });
    const createdRow = page.locator('[data-inspector-project-option]').filter({ hasText: createProjectName });
    assert.equal(await createdRow.locator('[data-inspector-project-picker-action]').getAttribute('data-project-action'), 'remove',
      'creating a project from the gallery picker also adds the selected image');

    await page.keyboard.press('Escape');
    await page.waitForFunction(() =>
      !document.querySelector<HTMLElement>('[data-inspector-project-picker]')?.matches(':popover-open') &&
      document.activeElement?.matches('[data-gallery-add-to-project]'),
    );
    await page.goto(`${baseUrl}/images/${imageId}`, { waitUntil: 'domcontentloaded' });

    const toggle = page.locator('[data-inspector-project-picker-toggle]');
    const search = page.locator('[data-inspector-project-search]');
    const row = page.locator('[data-inspector-project-option][data-project-name="' + projectName.toLocaleLowerCase() + '"]');
    await toggle.waitFor({ state: 'visible' });
    const inspectorPickerResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/projects/images/' + imageId + '/project-picker' &&
      response.request().method() === 'GET',
    );
    await toggle.click();
    const inspectorPickerResponse = await inspectorPickerResponsePromise;
    assert.equal(inspectorPickerResponse.status(), 200, 'inspector Add uses the same lazy project-picker route');
    await page.waitForFunction((expectedImageId) => {
      const picker = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      return picker?.dataset.imageId === expectedImageId && picker.matches(':popover-open');
    }, imageId);
    assert.equal(await page.locator('[data-inspector-project-picker]').evaluate((picker) => picker.closest('#inspector') !== null),
      true, 'the shared picker must be inside the active modal inspector to remain interactive');
    await page.waitForFunction(() => document.querySelector('[data-inspector-project-option]') !== null);
    await page.waitForFunction(() =>
      document.activeElement?.matches('[data-inspector-project-search]') === true,
    );
    assert.equal(await page.locator('[data-inspector-project-picker]').count(), 1);
    assert.equal(await row.count(), 1, 'the lazy inspector picker renders the active database project');
    const projectId = await row.getAttribute('data-project-id');
    assert.ok(projectId, 'the rendered project option exposes its database ID');

    const pickerPin = row.locator('[data-project-picker-pin-toggle]');
    const pinLabelBefore = await pickerPin.getAttribute('aria-label');
    const pickerPinResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/projects/' + projectId + '/pin' &&
      response.request().method() === 'POST',
    );
    await pickerPin.click();
    const pickerPinResponse = await pickerPinResponsePromise;
    assert.equal(pickerPinResponse.status(), 200, 'the shared picker pin action receives a server response');
    await assertConfirmationPulse(
      page,
      '[data-inspector-project-option][data-project-id="' + projectId + '"] [data-project-picker-pin-toggle]',
    );
    await page.waitForFunction(({ expectedProjectId, previousLabel }) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('[data-project-picker-pin-toggle]'))
        .find((candidate) => candidate.dataset.projectId === expectedProjectId);
      return button?.getAttribute('aria-label') !== previousLabel;
    }, { expectedProjectId: projectId, previousLabel: pinLabelBefore });
    assert.equal(
      await page.locator('#project-sidebar-list .sidebar-project-row[data-project-id="' + projectId + '"] .sidebar-project-pin')
        .evaluate((button) => button.classList.contains("is-confirmation-pulsing")),
      false,
      "a picker pin action confirms on its invoking control, not the synchronized sidebar copy",
    );

    const rowMetadata = await row.evaluate((element) => {
      const color = element.querySelector<HTMLElement>('.inspector-project-picker-color');
      const label = element.querySelector<HTMLElement>('.inspector-project-picker-name');
      return {
        id: element.dataset.projectId,
        colorId: color?.dataset.projectId || null,
        labelId: label?.dataset.projectId || null,
        labelText: label?.textContent?.trim() || '',
        markup: element.outerHTML,
      };
    });
    assert.equal(rowMetadata.id, projectId);
    assert.equal(rowMetadata.colorId, projectId, rowMetadata.markup);
    assert.equal(rowMetadata.labelId, projectId, rowMetadata.markup);
    assert.equal(rowMetadata.labelText, projectName, rowMetadata.markup);
    await page.waitForFunction((expectedName) => {
      const row = document.querySelector<HTMLElement>('[data-inspector-project-option][data-project-name="' + expectedName + '"]');
      const dot = row?.querySelector<HTMLElement>('.inspector-project-picker-color');
      const label = row?.querySelector<HTMLElement>('.inspector-project-picker-name');
      return Boolean(dot && label &&
        getComputedStyle(dot).backgroundColor === 'rgb(255, 0, 170)' &&
        getComputedStyle(label).color === 'rgb(255, 0, 170)');
    }, projectName.toLocaleLowerCase());

    const placement = await page.evaluate(() => {
      const trigger = document.querySelector<HTMLElement>('[data-inspector-project-picker-toggle]')!.getBoundingClientRect();
      const panel = document.querySelector<HTMLElement>('[data-inspector-project-picker]')!.getBoundingClientRect();
      return {
        triggerBottom: trigger.bottom,
        panelTop: panel.top,
        panelLeft: panel.left,
        panelRight: panel.right,
        viewportWidth: window.innerWidth,
      };
    });
    assert.ok(placement.panelTop >= placement.triggerBottom - 1,
      `the project picker opens below Add: ${JSON.stringify(placement)}`);
    assert.ok(placement.panelLeft >= -1 && placement.panelRight <= placement.viewportWidth + 1,
      `the project picker stays within the viewport near the right edge: ${JSON.stringify(placement)}`);

    await search.fill('no matching project');
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('[data-inspector-project-option]')?.hidden === true &&
      document.querySelector<HTMLElement>('[data-inspector-project-picker-no-results]')?.hidden === false,
    );
    await search.fill(projectName);
    await page.waitForFunction((expectedName) => {
      const matchingRow = document.querySelector<HTMLElement>(
        '[data-inspector-project-option][data-project-name="' + expectedName + '"]',
      );
      return matchingRow?.hidden === false;
    }, projectName.toLocaleLowerCase());

    const addAction = row.locator('[data-inspector-project-picker-action]');
    assert.equal(await addAction.getAttribute('data-project-action'), 'add');
    assert.equal(await addAction.getAttribute('aria-label'), `Add image to ${projectName}`);
    const inspectorAddBounds = await addAction.boundingBox();
    await addAction.click();
    await page.waitForFunction((expectedProjectId) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-picker-action]'))
        .find((candidate) => candidate.dataset.projectId === expectedProjectId);
      return button?.dataset.projectAction === 'remove';
    }, projectId);
    const removeAction = row.locator('[data-inspector-project-picker-action]');
    assert.equal(await removeAction.getAttribute('aria-label'), `Remove image from ${projectName}`);
    await assertConfirmationPulse(
      page,
      '[data-inspector-project-option][data-project-id="' + projectId + '"] [data-inspector-project-picker-action]',
    );
    const inspectorAddAfterBounds = await removeAction.boundingBox();
    assert.ok(inspectorAddBounds && inspectorAddAfterBounds &&
      Math.abs(inspectorAddBounds.width - inspectorAddAfterBounds.width) < 0.5 &&
      Math.abs(inspectorAddBounds.height - inspectorAddAfterBounds.height) < 0.5,
      'the membership confirmation ring does not change the button hitbox');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await removeAction.click();
    await page.waitForFunction((expectedProjectId) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-picker-action]'))
        .find((candidate) => candidate.dataset.projectId === expectedProjectId);
      return button?.dataset.projectAction === 'add';
    }, projectId);
    await assertConfirmationPulse(
      page,
      '[data-inspector-project-option][data-project-id="' + projectId + '"] [data-inspector-project-picker-action]',
      'folio-confirmation-pulse-reduced',
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => {
      const panel = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      const trigger = document.querySelector<HTMLElement>('[data-inspector-project-picker-toggle]');
      return panel?.matches(':popover-open') === false &&
        trigger?.getAttribute('aria-expanded') === 'false' &&
        document.activeElement === trigger;
    });

    const touchPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await touchPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    const touchMode = await touchPage.evaluate(() => ({
      coarse: window.matchMedia('(pointer: coarse)').matches,
      noHover: window.matchMedia('(hover: none)').matches,
    }));
    assert.ok(touchMode.coarse || touchMode.noHover,
      `the touch browser context activates coarse-pointer styles: ${JSON.stringify(touchMode)}`);
    const touchCard = touchPage.locator(`.image-tile[data-image-id="${imageId}"]`);
    await touchCard.waitFor({ state: 'visible' });
    const touchActionGroup = touchCard.locator('.gallery-card-actions');
    const touchActionState = await touchActionGroup.evaluate((element) => {
      const style = getComputedStyle(element);
      return { opacity: style.opacity, pointerEvents: style.pointerEvents };
    });
    assert.equal(touchActionState.opacity, '1', 'card quick actions remain visible without hover');
    assert.equal(touchActionState.pointerEvents, 'auto', 'card quick actions remain operable without hover');
    const touchActions = touchCard.locator('.gallery-card-action');
    assert.equal(await touchActions.count(), 2, 'both Add to project and Open original remain available on touch');
    for (const action of await touchActions.all()) {
      const bounds = await action.boundingBox();
      assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44,
        `gallery card actions meet the 44px touch target: ${JSON.stringify(bounds)}`);
    }
    await touchPage.close();
  } finally {
    await browser.close();
  }
}

async function verifyInspectorPreviewFailureAndZoomRecovery(baseUrl: string, imageId: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const thumbnailPattern = `**/thumbnails/${imageId}*`;
    await page.route(thumbnailPattern, async (route) => {
      // Keep the request pending long enough for the real image error handler to bind.
      await delay(500);
      await route.abort();
    });
    await page.goto(`${baseUrl}/images/${imageId}`, { waitUntil: 'domcontentloaded' });

    const viewport = page.locator('[data-inspector-viewport]');
    const unavailable = page.locator('.inspector-preview-unavailable[role="status"]');
    await unavailable.waitFor({ state: 'visible' });
    assert.equal(await unavailable.locator('strong').textContent(), 'Preview unavailable');
    assert.match(await unavailable.locator('p').textContent() || '', /thumbnail could not be loaded/i);
    assert.equal(await viewport.getAttribute('aria-label'), 'Image preview unavailable.');
    assert.equal(await page.locator('[data-inspector-image]').count(), 0);

    const zoomIn = page.locator('[data-inspector-zoom="in"]');
    const zoomOut = page.locator('[data-inspector-zoom="out"]');
    const fit = page.locator('[data-inspector-zoom="reset"]');
    const level = page.locator('[data-inspector-zoom-level]');
    assert.equal(await zoomIn.isDisabled(), true);
    assert.equal(await zoomOut.isDisabled(), true);
    assert.equal(await fit.isDisabled(), true);
    assert.equal(await level.textContent(), '100%');

    await page.unroute(thumbnailPattern);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const image = document.querySelector<HTMLImageElement>('[data-inspector-image]');
      return Boolean(image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0);
    });
    await page.waitForFunction(() =>
      document.querySelector<HTMLButtonElement>('[data-inspector-zoom="in"]')?.disabled === false,
    );

    assert.equal(await zoomIn.isDisabled(), false);
    assert.equal(await zoomOut.isDisabled(), true);
    assert.equal(await fit.isDisabled(), true);
    await zoomIn.click();
    await page.waitForFunction(() => document.querySelector('[data-inspector-zoom-level]')?.textContent === '125%');
    assert.equal(await zoomOut.isDisabled(), false);
    assert.equal(await fit.isDisabled(), false);

    await zoomOut.click();
    await page.waitForFunction(() => document.querySelector('[data-inspector-zoom-level]')?.textContent === '100%');
    await zoomIn.click();
    await page.waitForFunction(() => document.querySelector('[data-inspector-zoom-level]')?.textContent === '125%');
    await fit.click();
    await page.waitForFunction(() => document.querySelector('[data-inspector-zoom-level]')?.textContent === '100%');
    assert.equal(await zoomOut.isDisabled(), true);
    assert.equal(await fit.isDisabled(), true);

    const alreadyFailedPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    let thumbnailFailedBeforeController = false;
    let releaseAppScript: () => void = () => undefined;
    const thumbnailFailureObserved = new Promise<void>((resolve) => {
      releaseAppScript = resolve;
    });
    await alreadyFailedPage.route(thumbnailPattern, async (route) => {
      try {
        await route.fulfill({ status: 404, contentType: 'image/png', body: '' });
        await alreadyFailedPage.waitForFunction(() => {
          const image = document.querySelector<HTMLImageElement>('[data-inspector-image]');
          return Boolean(image?.complete && image.naturalWidth === 0 && image.naturalHeight === 0);
        });
        thumbnailFailedBeforeController = true;
      } finally {
        releaseAppScript();
      }
    });
    await alreadyFailedPage.route('**/static/js/app.js*', async (route) => {
      await thumbnailFailureObserved;
      await route.continue();
    });
    await alreadyFailedPage.goto(`${baseUrl}/images/${imageId}`, { waitUntil: 'domcontentloaded' });
    assert.equal(thumbnailFailedBeforeController, true,
      'the real thumbnail request has completed unsuccessfully before the app controller initializes');

    const alreadyUnavailable = alreadyFailedPage.locator('.inspector-preview-unavailable[role="status"]');
    await alreadyUnavailable.waitFor({ state: 'visible' });
    assert.equal(await alreadyUnavailable.locator('strong').textContent(), 'Preview unavailable');
    assert.match(await alreadyUnavailable.locator('p').textContent() || '', /thumbnail could not be loaded/i);
    assert.equal(await alreadyFailedPage.locator('[data-inspector-viewport]').getAttribute('aria-label'),
      'Image preview unavailable.');
    assert.equal(await alreadyFailedPage.locator('[data-inspector-image]').count(), 0);
    assert.equal(await alreadyFailedPage.locator('[data-inspector-zoom="in"]').isDisabled(), true);
    assert.equal(await alreadyFailedPage.locator('[data-inspector-zoom="out"]').isDisabled(), true);
    assert.equal(await alreadyFailedPage.locator('[data-inspector-zoom="reset"]').isDisabled(), true);
  } finally {
    await browser.close();
  }
}



async function verifyProjectPinLayoutAnimation(baseUrl: string, routeProjectId: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const browserLifecycle: string[] = [];
    page.on("close", () => browserLifecycle.push("page closed"));
    page.on("crash", () => browserLifecycle.push("page crashed"));
    page.on("pageerror", (error) => browserLifecycle.push("page error: " + error.message));
    page.on("requestfailed", (request) => browserLifecycle.push(
      "request failed: " + request.method() + " " + request.url() + " (" + (request.failure()?.errorText || "unknown") + ")",
    ));
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) browserLifecycle.push("main frame navigated: " + frame.url());
    });
    await page.addInitScript(() => {
      type ProjectListMotion = { projectId: string; isConnected: boolean; from: string; to: string };
      const browserWindow = window as Window & { __folioProjectListMotion?: ProjectListMotion[] };
      browserWindow.__folioProjectListMotion = [];
      const nativeAnimate = Element.prototype.animate;
      Element.prototype.animate = function (keyframes, options) {
        if (this instanceof HTMLElement && this.matches("[data-project-list-item]")) {
          const frames = Array.isArray(keyframes) ? keyframes as Keyframe[] : [];
          browserWindow.__folioProjectListMotion?.push({
            projectId: this.dataset.projectId || "",
            isConnected: this.isConnected,
            from: String(frames[0]?.transform || ""),
            to: String(frames[frames.length - 1]?.transform || ""),
          });
        }
        return nativeAnimate.call(this, keyframes, options);
      };
    });

    await page.goto(baseUrl + "/projects/" + routeProjectId, { waitUntil: "load" });
    await page.mouse.move(1200, 850);
    const startingRows = await page.locator("#project-sidebar-list .sidebar-project-row").evaluateAll((rows) =>
      rows.map((row) => ({
        id: (row as HTMLElement).dataset.projectId || "",
        pinned: (row as HTMLElement).dataset.projectPinned === "true",
      })),
    );
    assert.ok(startingRows.length >= 2, "the sidebar needs a target and at least one other active project");
    const startingUnpinned = startingRows.filter((row) => !row.pinned);
    assert.ok(startingUnpinned.length >= 2, "the sidebar needs two unpinned projects to verify FLIP displacement");
    const target = startingUnpinned[1];
    const pinProjectId = target.id;
    assert.ok(pinProjectId, "the target project must be present in the active sidebar");
    assert.equal(target.pinned, false, "the target project must begin unpinned");
    const displacedProjectId = startingUnpinned[0].id;
    const firstUnpinnedIndex = startingRows.findIndex((row) => !row.pinned);
    assert.ok(firstUnpinnedIndex >= 0, "the continuous sidebar list needs at least one unpinned project");
    assert.ok(startingRows.slice(0, firstUnpinnedIndex).every((row) => row.pinned),
      "pinned projects appear first in the continuous sidebar list");
    assert.ok(startingRows.slice(firstUnpinnedIndex).every((row) => !row.pinned),
      "unpinned projects follow pinned projects in the same list");
    assert.equal(await page.locator("#project-sidebar-list [data-project-list-heading]").count(), 0,
      "the Projects list has no Pinned or Unpinned section labels");
    assert.equal(await page.locator("#sidebar-project-filter").count(), 0,
      "the Projects header should not expose an All/Pinned/Unpinned filter");

    const menuRow = page.locator("#project-sidebar-list .sidebar-project-row").first();
    const menuTrigger = menuRow.locator("[data-project-action-trigger]");
    await menuRow.hover();
    const menuId = await menuTrigger.getAttribute("aria-controls");
    assert.ok(menuId, "the Projects More trigger identifies its controlled popover");
    const menuAccessibleName = await menuTrigger.getAttribute("aria-label");
    assert.match(menuAccessibleName || '', /^More options for .+$/,
      'the Nunjucks More-options trigger exposes its project-specific accessible name');
    assert.equal(await menuTrigger.getAttribute('type'), 'button',
      'the More-options trigger is an explicit non-submit action');
    assert.equal(await page.getByRole('button', { name: menuAccessibleName || '', exact: true }).count(), 1,
      'the Nunjucks renderer exposes the More-options trigger as one named button');

    await menuTrigger.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => document.getElementById(id)?.matches(':popover-open') === true, menuId);
    assert.equal(await menuTrigger.getAttribute('aria-expanded'), 'true',
      'keyboard activation opens the project action popover and announces the expanded state');
    await page.keyboard.press('Escape');
    await page.waitForFunction((id) => {
      const popover = document.getElementById(id);
      const trigger = popover?.parentElement?.querySelector<HTMLElement>("[data-project-action-trigger]");
      return popover?.matches(':popover-open') !== true && trigger?.getAttribute('aria-expanded') === 'false';
    }, menuId);
    assert.equal(await menuTrigger.getAttribute('aria-expanded'), 'false',
      'Escape closes the native project action popover and resets the expanded state');
    assert.equal(await menuTrigger.evaluate((element) => element === document.activeElement), true,
      'keyboard dismissal leaves focus on the More-options trigger');

    await menuTrigger.click();
    await page.waitForFunction((id) => document.getElementById(id)?.matches(":popover-open") === true, menuId);
    assert.equal(await menuTrigger.getAttribute("aria-expanded"), "true",
      "Projects More reports its open state after the click");
    await assertPopoverOriginMatchesAnchor(
      page,
      "#" + menuId,
      '#project-sidebar-list .sidebar-project-row[data-project-id="' + (await menuTrigger.getAttribute("data-project-id")) + '"] [data-project-action-trigger]',
    );
    await menuTrigger.click();
    await page.waitForFunction((id) => document.getElementById(id)?.matches(":popover-open") !== true, menuId);
    assert.equal(await menuTrigger.getAttribute("aria-expanded"), "false",
      "a second Projects More click closes its native auto popover");

    const pinButton = page.locator('.sidebar-project-row[data-project-id="' + pinProjectId + '"] .sidebar-project-pin-form [data-project-pin-toggle]');
    const pinResponseStatuses: number[] = [];
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname === "/projects/" + pinProjectId + "/pin" && response.request().method() === "POST") {
        pinResponseStatuses.push(response.status());
      }
    });
    await page.locator('.sidebar-project-row[data-project-id="' + pinProjectId + '"]').hover();
    await pinButton.hover();
    const pinButtonState = await pinButton.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        connected: element.isConnected,
        disabled: (element as HTMLButtonElement).disabled,
        display: style.display,
        visibility: style.visibility,
        pointerEvents: style.pointerEvents,
        width: rect.width,
        height: rect.height,
        formAction: (element as HTMLButtonElement).form?.action || null,
      };
    });
    assert.ok(pinButtonState.connected && !pinButtonState.disabled && pinButtonState.pointerEvents === "auto" && pinButtonState.width > 0 && pinButtonState.height > 0,
      "the selected project pin control should be available: " + JSON.stringify(pinButtonState));
    try {
      await pinButton.click({ timeout: 5000 });
    } catch (error) {
      throw new Error(
        "Pin button click failed. Button: " + JSON.stringify(pinButtonState) +
        ". Browser lifecycle: " + browserLifecycle.join(" | ") +
        ". Original error: " + (error instanceof Error ? error.message : String(error)),
      );
    }
    await assertConfirmationPulse(
      page,
      '#project-sidebar-list .sidebar-project-row[data-project-id="' + pinProjectId + '"] .sidebar-project-pin-form [data-project-pin-toggle]',
    );
    await page.waitForFunction((id) => {
      const root = document.querySelector<HTMLElement>("#project-sidebar-list");
      const rows = Array.from(root?.querySelectorAll<HTMLElement>(".sidebar-project-row") || []);
      const pinnedRows = rows.filter((row) => row.dataset.projectPinned === "true");
      const targetRow = rows.find((row) => row.dataset.projectId === id);
      return targetRow?.dataset.projectPinned === "true" && pinnedRows.at(-1)?.dataset.projectId === id;
    }, pinProjectId, { timeout: 5000 });
    assert.ok(pinResponseStatuses.includes(200),
      "the server must confirm pinning before the list moves; received statuses: " + pinResponseStatuses.join(", "));

    const refreshedProjectRow = page.locator('.sidebar-project-row[data-project-id="' + pinProjectId + '"]');
    const refreshedMenuTrigger = refreshedProjectRow.locator('[data-project-action-trigger]');
    await refreshedProjectRow.hover();
    const refreshedMenuName = await refreshedMenuTrigger.getAttribute('aria-label');
    assert.match(refreshedMenuName || '', /^More options for .+$/,
      'the HTMX-replaced sidebar retains the accessible More-options button');
    assert.equal(await refreshedMenuTrigger.getAttribute('type'), 'button');
    const refreshedMenuId = await refreshedMenuTrigger.getAttribute('aria-controls');
    assert.ok(refreshedMenuId, 'the HTMX-inserted trigger retains its controlled popover reference');
    assert.equal(await page.locator('#' + refreshedMenuId).getAttribute('popover'), 'auto',
      'the HTMX-inserted action panel retains native auto-popover behavior');
    assert.equal(await refreshedProjectRow.getByRole('button', { name: refreshedMenuName || '', exact: true }).count(), 1,
      'the replacement project row exposes one named More-options action button');

    await refreshedMenuTrigger.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => document.getElementById(id)?.matches(':popover-open') === true, refreshedMenuId);
    assert.equal(await refreshedMenuTrigger.getAttribute('aria-expanded'), 'true',
      'the HTMX-inserted More-options button remains keyboard operable');
    await page.keyboard.press('Escape');
    await page.waitForFunction((id) => {
      const popover = document.getElementById(id);
      const trigger = popover?.parentElement?.querySelector<HTMLElement>("[data-project-action-trigger]");
      return popover?.matches(':popover-open') !== true && trigger?.getAttribute('aria-expanded') === 'false';
    }, refreshedMenuId);
    assert.equal(await refreshedMenuTrigger.getAttribute('aria-expanded'), 'false');

    const finalOrder = await page.locator("#project-sidebar-list .sidebar-project-row").evaluateAll((rows) =>
      rows.map((row) => (row as HTMLElement).dataset.projectId || ""),
    );
    const finalPinnedOrder = await page.locator("#project-sidebar-list .sidebar-project-row[data-project-pinned='true']").evaluateAll((rows) =>
      rows.map((row) => (row as HTMLElement).dataset.projectId || ""),
    );
    assert.equal(finalPinnedOrder.at(-1), pinProjectId,
      "a newly pinned project should be appended after every existing pinned project");
    assert.ok(finalOrder.indexOf(displacedProjectId) > finalOrder.indexOf(pinProjectId),
      "the next unpinned row should follow the newly pinned row in the same list");

    const animations = await page.evaluate(() => {
      type ProjectListMotion = { projectId: string; isConnected: boolean; from: string; to: string };
      const browserWindow = window as Window & { __folioProjectListMotion?: ProjectListMotion[] };
      return browserWindow.__folioProjectListMotion || [];
    });
    const liveMoves = animations.filter((animation) =>
      animation.isConnected && animation.to === "translate3d(0, 0, 0)" && animation.from !== animation.to,
    );
    assert.ok(liveMoves.some((animation) => animation.projectId === pinProjectId),
      "the newly pinned row should animate while connected to the visible sidebar");
    assert.ok(liveMoves.some((animation) => animation.projectId === displacedProjectId),
      "the displaced row should animate while connected to the visible sidebar");

    await page.evaluate(() => {
      type ProjectListMotion = { projectId: string; isConnected: boolean; from: string; to: string };
      const browserWindow = window as Window & { __folioProjectListMotion?: ProjectListMotion[] };
      browserWindow.__folioProjectListMotion = [];
    });
    const unpinButton = page.locator('.sidebar-project-row[data-project-id="' + pinProjectId + '"] .sidebar-project-pin-form [data-project-pin-toggle]');
    await page.locator('.sidebar-project-row[data-project-id="' + pinProjectId + '"]').hover();
    await unpinButton.click();
    await assertConfirmationPulse(
      page,
      '#project-sidebar-list .sidebar-project-row[data-project-id="' + pinProjectId + '"] .sidebar-project-pin-form [data-project-pin-toggle]',
    );
    await page.waitForFunction((id) =>
      document.querySelector<HTMLElement>('.sidebar-project-row[data-project-id="' + id + '"]')?.dataset.projectPinned === "false",
    pinProjectId);
    const afterUnpinRows = await page.locator("#project-sidebar-list .sidebar-project-row").evaluateAll((rows) =>
      rows.map((row) => ({
        id: (row as HTMLElement).dataset.projectId || "",
        pinned: (row as HTMLElement).dataset.projectPinned === "true",
      })),
    );
    const firstRemainingUnpinned = afterUnpinRows.findIndex((row) => !row.pinned);
    assert.ok(firstRemainingUnpinned >= 0);
    assert.ok(afterUnpinRows.slice(0, firstRemainingUnpinned).every((row) => row.pinned),
      "all pinned projects remain before every unpinned project after an unpin");
    assert.ok(afterUnpinRows.slice(firstRemainingUnpinned).every((row) => !row.pinned),
      "unpinned projects remain contiguous after an unpin");
    assert.equal(pinResponseStatuses.filter((status) => status === 200).length, 2,
      "both pin and unpin operations must be confirmed by the server");
    const unpinAnimations = await page.evaluate(() => {
      type ProjectListMotion = { projectId: string; isConnected: boolean; from: string; to: string };
      const browserWindow = window as Window & { __folioProjectListMotion?: ProjectListMotion[] };
      return browserWindow.__folioProjectListMotion || [];
    });
    const liveUnpinMoves = unpinAnimations.filter((animation) =>
      animation.isConnected && animation.to === "translate3d(0, 0, 0)" && animation.from !== animation.to,
    );
    assert.ok(liveUnpinMoves.some((animation) => animation.projectId === pinProjectId),
      "the unpinned row should animate into its new group position");
    assert.ok(liveUnpinMoves.some((animation) => animation.projectId === displacedProjectId),
      "the displaced unpinned row should animate as the row leaves the Pinned group");
  } finally {
    await browser.close();
  }
}


async function verifyProjectRowIdentity(baseUrl: string, projectId: string, projectName: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(baseUrl + '/projects/' + projectId, { waitUntil: 'load' });
    await page.mouse.move(1200, 850);

    const row = page.locator('.sidebar-project-row[data-project-sidebar-row][data-project-id="' + projectId + '"]');
    await row.waitFor({ state: 'visible' });
    await page.waitForFunction((id) => {
      const activeRow = document.querySelector<HTMLElement>('.sidebar-project-row[data-project-id="' + id + '"]');
      return activeRow?.classList.contains('is-active') &&
        activeRow.querySelector('[data-project-sidebar-link][aria-current="page"]') !== null;
    }, projectId);
    await page.waitForFunction((id) => {
      const activeRow = document.querySelector<HTMLElement>('.sidebar-project-row[data-project-id="' + id + '"]');
      return activeRow && getComputedStyle(activeRow).backgroundColor === 'rgb(237, 238, 255)';
    }, projectId);
    await page.waitForFunction((id) => {
      const marker = document.querySelector<HTMLElement>('.project-color-marker--detail[data-project-id="' + id + '"]');
      return Boolean(marker && getComputedStyle(marker).backgroundColor === 'rgb(255, 0, 170)');
    }, projectId);

    const marker = page.locator('.project-color-marker--detail[data-project-id="' + projectId + '"]');
    const initialMotion = await marker.evaluate((element) => {
      const style = getComputedStyle(element);
      const durations = style.transitionDuration.split(',').map((value) => {
        const duration = Number.parseFloat(value);
        return value.trim().endsWith('ms') ? duration : duration * 1000;
      });
      return {
        properties: style.transitionProperty.split(',').map((value) => value.trim()),
        durations,
        runningAnimations: element.getAnimations().filter((animation) => animation.playState === 'running').length,
      };
    });
    assert.ok(initialMotion.properties.includes('background-color'), JSON.stringify(initialMotion));
    assert.ok(initialMotion.properties.includes('border-color'), JSON.stringify(initialMotion));
    assert.ok(initialMotion.durations.every((duration) => Math.abs(duration - 120) < 1), JSON.stringify(initialMotion));
    assert.equal(initialMotion.runningAnimations, 0, 'the project marker must not animate on first page load');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction((id) => {
      const marker = document.querySelector<HTMLElement>('.project-color-marker--detail[data-project-id="' + id + '"]');
      if (!marker) return false;
      return getComputedStyle(marker).transitionDuration.split(',').every((value) => {
        const duration = Number.parseFloat(value);
        return (value.trim().endsWith('ms') ? duration : duration * 1000) === 0;
      });
    }, projectId);
    const reducedMotionAnimations = await marker.evaluate((element) =>
      element.getAnimations().filter((animation) => animation.playState === 'running').length,
    );
    assert.equal(reducedMotionAnimations, 0, 'reduced motion must neutralize marker transitions');

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForFunction((id) => {
      const marker = document.querySelector<HTMLElement>('.project-color-marker--detail[data-project-id="' + id + '"]');
      return Boolean(marker && getComputedStyle(marker).transitionDuration.split(',').some((value) => {
        const duration = Number.parseFloat(value);
        return (value.trim().endsWith('ms') ? duration : duration * 1000) > 0;
      }));
    }, projectId);

    const light = await row.evaluate((element) => {
      const rect = (node: Element | null) => {
        const bounds = node?.getBoundingClientRect();
        return bounds ? { left: bounds.left, right: bounds.right, width: bounds.width } : null;
      };
      const link = element.querySelector<HTMLElement>('[data-project-sidebar-link]');
      const pin = element.querySelector<HTMLElement>('[data-project-pin-toggle]');
      const menu = element.querySelector<HTMLElement>('[data-project-action-trigger]');
      const sidebar = document.querySelector<HTMLElement>('.sidebar-nav');
      const title = document.querySelector<HTMLElement>('.project-title-name');
      const marker = document.querySelector<HTMLElement>('.project-color-marker--detail');
      return {
        row: rect(element), link: rect(link), pin: rect(pin), menu: rect(menu), sidebar: rect(sidebar),
        selected: link?.getAttribute('aria-current') || null,
        rowBackground: getComputedStyle(element).backgroundColor,
        linkBackground: link ? getComputedStyle(link).backgroundColor : '',
        pinBackground: pin ? getComputedStyle(pin).backgroundColor : '',
        menuBackground: menu ? getComputedStyle(menu).backgroundColor : '',
        titleColor: title ? getComputedStyle(title).color : '',
        markerColor: marker ? getComputedStyle(marker).backgroundColor : '',
        titleText: title?.textContent?.trim() || '',
      };
    });
    assert.equal(light.selected, 'page');
    assert.equal(light.rowBackground, 'rgb(237, 238, 255)', JSON.stringify(light));
    assert.equal(light.linkBackground, 'rgba(0, 0, 0, 0)', JSON.stringify(light));
    assert.equal(light.pinBackground, 'rgba(0, 0, 0, 0)', JSON.stringify(light));
    assert.equal(light.menuBackground, 'rgba(0, 0, 0, 0)', JSON.stringify(light));
    assert.equal(light.titleColor, 'rgb(40, 42, 48)', JSON.stringify(light));
    assert.equal(light.markerColor, 'rgb(255, 0, 170)', JSON.stringify(light));
    assert.equal(light.titleText, projectName);
    assert.ok(light.row && light.sidebar && light.link && light.pin && light.menu);
    assert.ok(light.row.left >= light.sidebar.left - 1 && light.row.right <= light.sidebar.right + 1,
      'selected background stays within the sidebar row surface: ' + JSON.stringify(light));
    assert.ok(light.row.right >= Math.max(light.link.right, light.pin.right, light.menu.right) - 1,
      'row surface extends behind link, pin and More options: ' + JSON.stringify(light));

    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.waitForFunction(() => {
      const activeRow = document.querySelector<HTMLElement>('.sidebar-project-row.is-active');
      const title = document.querySelector<HTMLElement>('.project-title-name');
      return activeRow && getComputedStyle(activeRow).backgroundColor === 'rgb(24, 24, 47)' &&
        title && getComputedStyle(title).color === 'rgb(247, 248, 248)';
    });
    const dark = await row.evaluate(() => ({
      rowBackground: getComputedStyle(document.querySelector('.sidebar-project-row.is-active')!).backgroundColor,
      titleColor: getComputedStyle(document.querySelector('.project-title-name')!).color,
      markerColor: getComputedStyle(document.querySelector('.project-color-marker--detail')!).backgroundColor,
    }));
    assert.equal(dark.rowBackground, 'rgb(24, 24, 47)', JSON.stringify(dark));
    assert.equal(dark.titleColor, 'rgb(247, 248, 248)', JSON.stringify(dark));
    assert.equal(dark.markerColor, 'rgb(255, 0, 170)', JSON.stringify(dark));

    await page.setViewportSize({ width: 320, height: 568 });
    const mobileTitle = await page.locator('.project-detail-title').evaluate((element) => ({
      clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, height: element.getBoundingClientRect().height,
    }));
    assert.ok(mobileTitle.clientWidth > 0 && mobileTitle.scrollWidth <= mobileTitle.clientWidth + 1,
      'long project title wraps without horizontal overflow at 320px: ' + JSON.stringify(mobileTitle));

    await page.locator('.sidebar-mobile-toggle').click();
    await row.waitFor({ state: 'visible' });
    const mobileRow = await row.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      sidebarWidth: document.querySelector<HTMLElement>('.sidebar')!.getBoundingClientRect().width,
    }));
    assert.ok(mobileRow.width <= mobileRow.sidebarWidth + 1,
      'full-row selection stays within mobile drawer: ' + JSON.stringify(mobileRow));

    await page.setViewportSize({ width: 1280, height: 900 });
    // Re-navigate into the desktop shell so the mobile drawer's fixed-width
    // presentation cannot carry over into the desktop collapsed-rail check.
    await page.goto(baseUrl + '/projects/' + projectId, { waitUntil: 'domcontentloaded' });
    await row.waitFor({ state: 'visible' });
    await page.locator('.sidebar-collapse-toggle').click();
    await page.waitForFunction(() =>
      document.documentElement.dataset.sidebarCollapsed === 'true' &&
      getComputedStyle(document.querySelector('.app-shell')!).gridTemplateColumns.startsWith('86px'),
    );
    const collapsed = await row.evaluate((element) => ({
      rowWidth: element.getBoundingClientRect().width,
      sidebarWidth: document.querySelector<HTMLElement>('.sidebar')!.getBoundingClientRect().width,
      markerDisplay: getComputedStyle(element.querySelector('.project-color-marker--sidebar')!).display,
    }));
    assert.equal(collapsed.sidebarWidth, 86, JSON.stringify(collapsed));
    assert.equal(collapsed.rowWidth, 40, JSON.stringify(collapsed));
    assert.equal(collapsed.markerDisplay, 'none', JSON.stringify(collapsed));
  } finally {
    await browser.close();
  }
}

async function verifyInspectorThemeColors(baseUrl: string, imageId: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${baseUrl}/images/${imageId}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.inspector-details');
    assert.equal(await page.locator('[data-open-file-location]').count(), 0,
      'the image inspector no longer exposes a Windows Explorer action');

    const light = await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
      return {
        dialog: getComputedStyle(document.querySelector('.inspector-dialog')!).backgroundColor,
        header: getComputedStyle(document.querySelector('.inspector-header')!).backgroundColor,
        heading: getComputedStyle(document.querySelector('.inspector-header h2')!).color,
        details: getComputedStyle(document.querySelector('.inspector-details')!).backgroundColor,
        detailText: getComputedStyle(document.querySelector('.inspector-details .detail-list dd')!).color,
        projectActions: getComputedStyle(document.querySelector('.inspector-project-actions')!).backgroundColor,
        category: getComputedStyle(document.querySelector('.detail-category')!).backgroundColor,
        sidebar: getComputedStyle(document.querySelector('.sidebar')!).backgroundColor,
        sidebarText: getComputedStyle(document.querySelector('.sidebar')!).color,
        previewShell: getComputedStyle(document.querySelector('.inspector-preview-shell')!).backgroundColor,
        preview: getComputedStyle(document.querySelector('.inspector-preview')!).backgroundColor,
        previewGrid: (() => {
          const styles = getComputedStyle(document.querySelector('.inspector-preview')!);
          return {
            backgroundSize: styles.backgroundSize,
            gradientLayerCount: (styles.backgroundImage.match(/linear-gradient\(/g) || []).length,
          };
        })(),
        previewControls: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).backgroundColor,
        previewControlText: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).color,
      };
    });
    assert.deepEqual(light, {
      dialog: 'rgb(255, 255, 255)',
      header: 'rgb(255, 255, 255)',
      heading: 'rgb(40, 42, 48)',
      details: 'rgb(255, 255, 255)',
      detailText: 'rgb(60, 65, 73)',
      projectActions: 'rgb(255, 255, 255)',
      category: 'rgb(241, 241, 255)',
      sidebar: 'rgb(244, 244, 244)',
      sidebarText: 'rgb(40, 42, 48)',
      previewShell: 'rgb(240, 241, 243)',
      preview: 'rgb(240, 241, 243)',
      previewGrid: { backgroundSize: '28px 28px', gradientLayerCount: 2 },
      previewControls: 'rgb(255, 255, 255)',
      previewControlText: 'rgb(40, 42, 48)',
    });

    const dark = await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
      return {
        dialog: getComputedStyle(document.querySelector('.inspector-dialog')!).backgroundColor,
        header: getComputedStyle(document.querySelector('.inspector-header')!).backgroundColor,
        heading: getComputedStyle(document.querySelector('.inspector-header h2')!).color,
        details: getComputedStyle(document.querySelector('.inspector-details')!).backgroundColor,
        detailText: getComputedStyle(document.querySelector('.inspector-details .detail-list dd')!).color,
        projectActions: getComputedStyle(document.querySelector('.inspector-project-actions')!).backgroundColor,
        category: getComputedStyle(document.querySelector('.detail-category')!).backgroundColor,
        sidebar: getComputedStyle(document.querySelector('.sidebar')!).backgroundColor,
        sidebarText: getComputedStyle(document.querySelector('.sidebar')!).color,
        previewShell: getComputedStyle(document.querySelector('.inspector-preview-shell')!).backgroundColor,
        preview: getComputedStyle(document.querySelector('.inspector-preview')!).backgroundColor,
        previewGrid: (() => {
          const styles = getComputedStyle(document.querySelector('.inspector-preview')!);
          return {
            backgroundSize: styles.backgroundSize,
            gradientLayerCount: (styles.backgroundImage.match(/linear-gradient\(/g) || []).length,
          };
        })(),
        previewControls: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).backgroundColor,
        previewControlText: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).color,
      };
    });
    assert.deepEqual(dark, {
      dialog: 'rgb(15, 16, 17)',
      header: 'rgb(15, 16, 17)',
      heading: 'rgb(247, 248, 248)',
      details: 'rgb(15, 16, 17)',
      detailText: 'rgb(208, 214, 224)',
      projectActions: 'rgb(24, 25, 26)',
      category: 'rgb(24, 24, 47)',
      sidebar: 'rgb(8, 9, 10)',
      sidebarText: 'rgb(247, 248, 248)',
      previewShell: 'rgb(8, 9, 10)',
      preview: 'rgb(8, 9, 10)',
      previewGrid: { backgroundSize: '28px 28px', gradientLayerCount: 2 },
      previewControls: 'rgb(24, 25, 26)',
      previewControlText: 'rgb(247, 248, 248)',
    });
  } finally {
    await browser.close();
  }
}




async function verifyThumbnailRevealLifecycle(baseUrl: string, imageId: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const route = `${baseUrl}/?q=runtime-smoke-image`;
    const selector = `img[data-image-reveal-id="${imageId}"]`;

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const thumbnailRequests: string[] = [];
    page.on("request", (request) => thumbnailRequests.push(request.url()));
    let releaseController!: () => void;
    let notifyControllerRequested!: () => void;
    const controllerGate = new Promise<void>((resolve) => { releaseController = resolve; });
    const controllerRequested = new Promise<void>((resolve) => { notifyControllerRequested = resolve; });
    await page.route("**/static/js/app.js*", async (route) => {
      notifyControllerRequested();
      await controllerGate;
      await route.continue();
    });
    await page.addInitScript(() => {
      type ThumbnailRevealStart = {
        name: string;
        duration: string;
        delay: string;
        filter: string;
        transform: string;
      };
      const browserWindow = window as Window & {
        __folioThumbnailRevealStart?: ThumbnailRevealStart | null;
      };
      browserWindow.__folioThumbnailRevealStart = null;
      document.addEventListener("animationstart", (event) => {
        if (event.animationName !== "thumbnail-image-reveal" || !(event.target instanceof HTMLImageElement)) return;
        const style = getComputedStyle(event.target);
        browserWindow.__folioThumbnailRevealStart = {
          name: event.animationName,
          duration: style.animationDuration,
          delay: style.animationDelay,
          filter: style.filter,
          transform: style.transform,
        };
      }, true);
    });
    const navigation = page.goto(route, { waitUntil: "commit" });
    try {
      await navigation;
      await controllerRequested;
      const image = page.locator(selector).first();
      await image.waitFor({ state: "attached" });
      await image.scrollIntoViewIfNeeded();
      await page.waitForFunction((id) => {
        const image = document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`);
        const stylesheetReady = Array.from(document.styleSheets).some((sheet) => {
          if (!sheet.href?.includes("/static/css/app.css")) return false;
          try { return sheet.cssRules.length > 0; } catch { return false; }
        });
        return stylesheetReady && image?.complete === true && image.naturalWidth > 0;
      }, imageId);
      const beforeController = await image.evaluate((element) => {
        const image = element as HTMLImageElement;
        const style = getComputedStyle(image);
        return {
          pageState: document.documentElement.dataset.thumbnailReveal,
          imageState: image.dataset.imageRevealState,
          opacity: style.opacity,
          animation: style.animationName,
          currentSrc: image.currentSrc,
        };
      });
      assert.equal(beforeController.pageState, "pending",
        "the pre-paint bootstrap arms reveal before the deferred app module runs");
      assert.equal(beforeController.imageState, "pending",
        "the server-rendered image already carries its reveal state");
      assert.equal(beforeController.opacity, "0",
        "the decoded thumbnail never paints normally before its one reveal animation");
      assert.equal(beforeController.animation, "none");
      assert.equal(thumbnailRequests.filter((url) => url === beforeController.currentSrc).length, 1,
        "the thumbnail has been requested once before decode/reveal starts");
    } finally {
      releaseController();
    }
    await page.waitForLoadState("load");
    const image = page.locator(selector).first();
    await image.waitFor({ state: "visible" });
    await image.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const browserWindow = window as Window & {
        __folioThumbnailRevealStart?: { name: string } | null;
      };
      return browserWindow.__folioThumbnailRevealStart?.name === "thumbnail-image-reveal";
    }, { timeout: 8000 });
    const revealFrame = await page.evaluate(() => {
      const browserWindow = window as Window & {
        __folioThumbnailRevealStart?: {
          name: string; duration: string; delay: string; filter: string; transform: string;
        } | null;
      };
      return browserWindow.__folioThumbnailRevealStart ?? null;
    });
    assert.ok(revealFrame, "the browser emitted the thumbnail reveal animationstart event");
    assert.equal(revealFrame.name, "thumbnail-image-reveal");
    const toMilliseconds = (value: string): number => {
      const numeric = Number.parseFloat(value);
      return value.trim().endsWith("ms") ? numeric : numeric * 1000;
    };
    assert.ok(toMilliseconds(revealFrame.duration) >= 300,
      `thumbnail reveal uses the measured 320ms image-ready transition (actual: ${revealFrame.duration})`);
    assert.ok(toMilliseconds(revealFrame.delay) >= 0 && toMilliseconds(revealFrame.delay) <= 120,
      `thumbnail stagger is bounded to 120ms per visual row (actual: ${revealFrame.delay})`);
    const blurAmount = Number.parseFloat(revealFrame.filter.slice("blur(".length));
    assert.ok(
      revealFrame.filter.startsWith("blur(") && revealFrame.filter.endsWith("px)") &&
        blurAmount > 0 && blurAmount <= 4,
      `thumbnail reveal applies its bounded 4px-to-0px blur (actual: ${revealFrame.filter})`,
    );
    assert.notEqual(revealFrame.transform, "none");
    await page.waitForFunction((id) =>
      document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`)?.dataset.imageRevealState === "shown",
    imageId);
    const revealedSource = await image.evaluate((element) => (element as HTMLImageElement).currentSrc);
    assert.equal(thumbnailRequests.filter((url) => url === revealedSource).length, 1,
      "calling decode and running Blur Fade never issues a second thumbnail request");
    await page.locator("form.gallery-filter-state-form").evaluate((form) => {
      (form as HTMLFormElement).requestSubmit();
    });
    await page.waitForFunction((id) =>
      document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`)?.dataset.imageRevealState === "shown",
    imageId);
    const afterSwap = await page.locator(selector).first().evaluate((element) => ({
      state: (element as HTMLImageElement).dataset.imageRevealState,
      animation: getComputedStyle(element).animationName,
      opacity: getComputedStyle(element).opacity,
    }));
    assert.equal(afterSwap.state, "shown", "HTMX replacement does not replay a previously revealed image identity");
    assert.equal(afterSwap.animation, "none");
    assert.equal(afterSwap.opacity, "1");

    const reducedPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await reducedPage.emulateMedia({ reducedMotion: "reduce" });
    await reducedPage.goto(route, { waitUntil: "load" });
    const reducedImage = reducedPage.locator(selector).first();
    await reducedImage.waitFor({ state: "visible" });
    await reducedImage.scrollIntoViewIfNeeded();
    await reducedImage.evaluate((element) => (element as HTMLImageElement).decode().catch(() => undefined));
    const reduced = await reducedImage.evaluate((element) => {
      const image = element as HTMLImageElement;
      const style = getComputedStyle(image);
      return { state: image.dataset.imageRevealState, opacity: style.opacity, filter: style.filter, animation: style.animationName };
    });
    assert.notEqual(reduced.state, "pending");
    assert.notEqual(reduced.state, "revealing");
    assert.equal(reduced.opacity, "1");
    assert.equal(reduced.filter, "none");
    assert.equal(reduced.animation, "none");

    const unsupportedPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await unsupportedPage.addInitScript(() => {
      Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: undefined });
    });
    await unsupportedPage.goto(route, { waitUntil: "load" });
    const unsupportedImage = unsupportedPage.locator(selector).first();
    await unsupportedImage.waitFor({ state: "visible" });
    await unsupportedImage.scrollIntoViewIfNeeded();
    await unsupportedImage.evaluate((element) => (element as HTMLImageElement).decode().catch(() => undefined));
    const unsupported = await unsupportedImage.evaluate((element) => {
      const image = element as HTMLImageElement;
      const style = getComputedStyle(image);
      return { state: image.dataset.imageRevealState, opacity: style.opacity, filter: style.filter };
    });
    assert.equal(unsupported.state, "fallback", "unsupported observers settle server-pending thumbnails to visible fallback");
    assert.equal(await unsupportedPage.locator("html").getAttribute("data-thumbnail-reveal"), null);
    assert.equal(unsupported.opacity, "1");
    assert.equal(unsupported.filter, "none");

    const decodeFailurePage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await decodeFailurePage.addInitScript(() => {
      HTMLImageElement.prototype.decode = () => Promise.reject(new Error("synthetic decode rejection"));
    });
    await decodeFailurePage.goto(route, { waitUntil: "load" });
    const failedImage = decodeFailurePage.locator(selector).first();
    await failedImage.waitFor({ state: "visible" });
    await failedImage.scrollIntoViewIfNeeded();
    await decodeFailurePage.waitForFunction((id) =>
      document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`)?.dataset.imageRevealState === "fallback",
    imageId);
    const failed = await failedImage.evaluate((element) => {
      const style = getComputedStyle(element);
      return { opacity: style.opacity, filter: style.filter, animation: style.animationName };
    });
    assert.equal(failed.opacity, "1", "decode rejection always leaves the thumbnail visible");
    assert.equal(failed.filter, "none");
    assert.equal(failed.animation, "none");

    const failedControllerPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await failedControllerPage.route("**/static/js/app.js*", (request) => request.abort());
    await failedControllerPage.goto(route, { waitUntil: "load" });
    const fallbackImage = failedControllerPage.locator(selector).first();
    await fallbackImage.waitFor({ state: "visible" });
    await failedControllerPage.waitForFunction((id) => {
      const image = document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`);
      return document.documentElement.dataset.thumbnailReveal === undefined &&
        image?.dataset.imageRevealState === "fallback";
    }, imageId);
    const controllerFallback = await fallbackImage.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        opacity: style.opacity,
        filter: style.filter,
        animation: style.animationName,
        pageState: document.documentElement.dataset.thumbnailReveal,
        imageState: (element as HTMLImageElement).dataset.imageRevealState,
      };
    });
    assert.equal(controllerFallback.pageState, undefined,
      "the DOM-ready rescue removes the global hidden-state opt-in");
    assert.equal(controllerFallback.imageState, "fallback");
    assert.equal(controllerFallback.opacity, "1", "a failed deferred controller restores pending images at DOM ready");
    assert.equal(controllerFallback.filter, "none");
    assert.equal(controllerFallback.animation, "none");
    await failedControllerPage.close();

    const noJsContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto(route, { waitUntil: "load" });
    const noJsImage = noJsPage.locator(selector).first();
    await noJsImage.waitFor({ state: "visible" });
    await noJsImage.scrollIntoViewIfNeeded();
    const noJs = await noJsImage.evaluate((element) => {
      const image = element as HTMLImageElement;
      const style = getComputedStyle(image);
      return { state: image.dataset.imageRevealState, opacity: style.opacity, filter: style.filter };
    });
    assert.equal(noJs.state, "pending", "server-rendered pending state is inert without the bootstrap script");
    assert.equal(noJs.opacity, "1", "no-JavaScript thumbnails remain visible by default");
    assert.equal(noJs.filter, "none");
    await noJsContext.close();
  } finally {
    await browser.close();
  }
}

async function captureCrossSurfaceVisualEvidence(
  baseUrl: string,
  galleryImageId: string,
  projectId: string,
  suggestionImageId: string,
  evidenceDirectory: string,
): Promise<void> {
  await fs.mkdir(evidenceDirectory, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const screenshots: string[] = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    for (const theme of ['light', 'dark'] as const) {
      const surfaces = [
        {
          name: 'gallery',
          route: '/',
          selector: '.image-tile[data-image-id="' + galleryImageId + '"]',
        },
        {
          name: 'project-collection',
          route: '/projects/' + projectId,
          selector: '.project-image-card[data-image-id="' + galleryImageId + '"]',
        },
        {
          name: 'project-suggestions',
          route: '/projects/' + projectId,
          selector: '.project-suggestion-card[data-image-id="' + suggestionImageId + '"]',
        },
      ];
      for (const surface of surfaces) {
        await page.goto(baseUrl + surface.route, { waitUntil: 'load' });
        await page.evaluate(async (selectedTheme) => {
          document.documentElement.dataset.theme = selectedTheme;
          await document.fonts.ready;
        }, theme);
        const card = page.locator(surface.selector);
        await card.waitFor({ state: 'visible' });
        await card.scrollIntoViewIfNeeded();
        const image = card.locator('img').first();
        await image.evaluate(async (element) => {
          const target = element as HTMLImageElement;
          if (!target.complete) {
            await new Promise<void>((resolve) => {
              target.addEventListener('load', () => resolve(), { once: true });
              target.addEventListener('error', () => resolve(), { once: true });
            });
          }
          if (target.complete && target.naturalWidth > 0) await target.decode().catch(() => undefined);
        });
        const imageDimensions = await image.evaluate((element) => {
          const target = element as HTMLImageElement;
          return { width: target.naturalWidth, height: target.naturalHeight };
        });
        assert.ok(imageDimensions.width > 0 && imageDimensions.height > 0,
          surface.name + ' ' + theme + ' evidence image failed to load: ' + surface.selector);
        try {
          await page.waitForFunction((selector) => {
            const card = document.querySelector<HTMLElement>(selector);
            const target = card?.querySelector<HTMLImageElement>('img');
            return target?.dataset.imageRevealState === 'shown' || target?.dataset.imageRevealState === 'fallback';
          }, surface.selector, { timeout: 8000 });
        } catch (error) {
          const diagnostic = await image.evaluate((element) => {
            const target = element as HTMLImageElement;
            const style = getComputedStyle(target);
            const bounds = target.getBoundingClientRect();
            return {
              state: target.dataset.imageRevealState ?? null,
              imageId: target.dataset.imageRevealId ?? null,
              complete: target.complete,
              naturalWidth: target.naturalWidth,
              naturalHeight: target.naturalHeight,
              currentSrc: target.currentSrc,
              loading: target.loading,
              fetchPriority: target.fetchPriority,
              opacity: style.opacity,
              filter: style.filter,
              animationName: style.animationName,
              reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
              observerSupported: typeof IntersectionObserver === 'function',
              top: bounds.top,
              bottom: bounds.bottom,
              viewportHeight: window.innerHeight,
              scrollY: window.scrollY,
            };
          });
          assert.fail(`Visual evidence reveal did not settle for ${surface.name}/${theme}: ${JSON.stringify(diagnostic)}; ${String(error)}`);
        }
        await card.hover();
        await page.waitForFunction((selector) => {
          const target = document.querySelector<HTMLElement>(selector);
          const actions = target?.querySelector<HTMLElement>('.gallery-card-actions');
          return Boolean(actions && Number.parseFloat(getComputedStyle(actions).opacity) >= 0.99);
        }, surface.selector);
        const fileName = surface.name + '-' + theme + '.png';
        await card.screenshot({
          path: path.join(evidenceDirectory, fileName),
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
        });
        screenshots.push(fileName);
      }

      await page.goto(baseUrl + '/', { waitUntil: 'load' });
      await page.evaluate(async (selectedTheme) => {
        document.documentElement.dataset.theme = selectedTheme;
        await document.fonts.ready;
      }, theme);
      const rail = page.locator('.gallery-category-rail');
      await rail.waitFor({ state: 'visible' });
      await rail.evaluate((element) => {
        const track = element.querySelector<HTMLElement>('.gallery-category-track');
        const source = track?.querySelector<HTMLAnchorElement>('.gallery-category-chip');
        if (!track || !source) throw new Error('Category rail needs a source chip for visual evidence');
        for (let index = 0; index < 12; index += 1) {
          const clone = source.cloneNode(true) as HTMLAnchorElement;
          const label = 'Visual evidence category ' + (index + 1);
          clone.classList.remove('is-active');
          clone.removeAttribute('aria-current');
          clone.href = '#visual-evidence-category-' + index;
          clone.title = label;
          clone.setAttribute('aria-label', label);
          const text = clone.querySelector<HTMLElement>('.gallery-category-label');
          if (!text) throw new Error('Category chip needs a visible label element');
          text.textContent = label;
          track.append(clone);
        }
      });
      await page.waitForFunction(() =>
        document.querySelector<HTMLElement>('.gallery-category-rail')?.dataset.canScrollEnd === 'true',
      );
      await rail.hover();
      const railScroll = rail.locator('.gallery-category-scroll');
      const maximumScroll = await railScroll.evaluate((element) => {
        const scroll = element as HTMLElement;
        return scroll.scrollWidth - scroll.clientWidth;
      });
      assert.ok(maximumScroll > 0, 'category rail visual fixture must overflow');
      const railStates = [
        { name: 'start', position: 0, canStart: 'false', canEnd: 'true', leading: false, trailing: true },
        { name: 'middle', position: Math.round(maximumScroll / 2), canStart: 'true', canEnd: 'true', leading: true, trailing: true },
        { name: 'end', position: maximumScroll, canStart: 'true', canEnd: 'false', leading: true, trailing: false },
      ];
      for (const state of railStates) {
        await railScroll.evaluate((element, position) => {
          const scroll = element as HTMLElement;
          scroll.scrollLeft = position as number;
          scroll.dispatchEvent(new Event('scroll'));
        }, state.position);
        await page.waitForFunction((expected) => {
          const element = document.querySelector<HTMLElement>('.gallery-category-rail');
          if (!element) return false;
          const leading = Number.parseFloat(getComputedStyle(element, '::before').opacity);
          const trailing = Number.parseFloat(getComputedStyle(element, '::after').opacity);
          const leftArrow = element.querySelector<HTMLButtonElement>('[data-category-scroll="left"]');
          const rightArrow = element.querySelector<HTMLButtonElement>('[data-category-scroll="right"]');
          const leadingReady = expected.leading ? leading >= 0.99 : leading <= 0.01;
          const trailingReady = expected.trailing ? trailing >= 0.99 : trailing <= 0.01;
          const leftReady = expected.canStart === 'true'
            ? Boolean(leftArrow && !leftArrow.disabled && Number.parseFloat(getComputedStyle(leftArrow).opacity) >= 0.99)
            : Boolean(leftArrow?.disabled);
          const rightReady = expected.canEnd === 'true'
            ? Boolean(rightArrow && !rightArrow.disabled && Number.parseFloat(getComputedStyle(rightArrow).opacity) >= 0.99)
            : Boolean(rightArrow?.disabled);
          return element.dataset.canScrollStart === expected.canStart &&
            element.dataset.canScrollEnd === expected.canEnd &&
            leadingReady && trailingReady && leftReady && rightReady;
        }, state);
        const fileName = 'category-rail-' + state.name + '-' + theme + '.png';
        await rail.screenshot({
          path: path.join(evidenceDirectory, fileName),
          animations: 'disabled',
          caret: 'hide',
          scale: 'css',
        });
        screenshots.push(fileName);
      }
    }
  } finally {
    await browser.close();
  }
  assert.equal(screenshots.length, 12, 'six image-card and six category-rail captures must cover both themes');
  await fs.writeFile(
    path.join(evidenceDirectory, 'README.txt'),
    [
      'Folio gallery and category-rail visual evidence',
      'Desktop viewport: 1440 × 900 CSS pixels; device scale factor: 1',
      'Themes: light and dark',
      'Card surfaces: Gallery, Project Collection, project suggestions; thumbnails are captured after the 320ms blur/fade reveal and layered hover elevation settle.',
      'Reveal is decoded-image gated, near-viewport only, one-time per stable image identity, and staggered left-to-right in bounded visual rows (120ms maximum).',
      'Category rail: start, middle and end overflow states in both themes, with aligned arrow controls and edge veils visible.',
      'Rail captures use a deterministic local-only overflow fixture; cloned categories are not persisted or sent to the server.',
      'Touch arrow size and swipe behavior are verified by the Chromium runtime assertions at 390 × 844; these screenshots are desktop captures.',
      'These CI captures support visual comparison; they do not constitute owner visual, physical-touch, keyboard-only or screen-reader acceptance.',
      '',
      ...screenshots,
    ].join('\n'),
    'utf8',
  );
}
test('MariaDB runtime starts the app, indexes a source image and analyses its palette', {
  skip: !runWithMariaDb,
  timeout: 240_000,
}, async () => {
  const host = process.env.DB_HOST || '127.0.0.1';
  const dbPort = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const admin = await createConnection({ host, port: dbPort, user, password });
  const runtimeDatabase = databaseName('runtime');
  const additionalMigrationDatabases: string[] = [];
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-runtime-smoke-'));
  let server: ReturnType<typeof spawnCaptured> | null = null;
  const pools: Pool[] = [];

  try {
    await admin.query(`CREATE DATABASE \`${runtimeDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const roleDatabase = databaseName('roles');
    additionalMigrationDatabases.push(roleDatabase);
    await admin.query(`CREATE DATABASE \`${roleDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

    const rootSecretFile = path.join(temporaryRoot, 'db_root_password');
    const appSecretFile = path.join(temporaryRoot, 'db_password');
    const workerSecretFile = path.join(temporaryRoot, 'db_worker_password');
    const migratorSecretFile = path.join(temporaryRoot, 'db_migrator_password');
    const appRolePassword = 'folio-runtime-app-password';
    const workerRolePassword = 'folio-runtime-worker-password';
    const migratorRolePassword = 'folio-runtime-migrator-password';
    await fs.writeFile(rootSecretFile, password, { mode: 0o600 });
    await fs.writeFile(appSecretFile, appRolePassword, { mode: 0o600 });
    await fs.writeFile(workerSecretFile, workerRolePassword, { mode: 0o600 });
    await fs.writeFile(migratorSecretFile, migratorRolePassword, { mode: 0o600 });
    const roleUsers = { app: 'folio_app_runtime', worker: 'folio_worker_runtime', migrator: 'folio_migrator_runtime' };
    const provisionEnvironment = childEnvironment(roleDatabase, {
      NODE_ENV: 'production',
      DB_ROOT_PASSWORD_FILE: rootSecretFile,
      DB_PROVISION_PHASE: 'bootstrap',
      DB_APP_USER: roleUsers.app,
      DB_APP_PASSWORD_FILE: appSecretFile,
      DB_WORKER_USER: roleUsers.worker,
      DB_WORKER_PASSWORD_FILE: workerSecretFile,
      DB_MIGRATOR_USER: roleUsers.migrator,
      DB_MIGRATOR_PASSWORD_FILE: migratorSecretFile,
    });
    delete provisionEnvironment.DB_USER;
    delete provisionEnvironment.DB_PASSWORD;

    const rootRoleResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_HOST: '127.0.0.1', DB_PORT: '1', DB_APP_USER: 'root' },
    );
    assert.equal(rootRoleResult.code, 1);
    assert.match(rootRoleResult.stderr + rootRoleResult.stdout, /DB_APP_USER must not be root/);

    const duplicateRoleResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      {
        ...provisionEnvironment,
        DB_HOST: '127.0.0.1',
        DB_PORT: '1',
        DB_APP_USER: 'folio_duplicate_runtime',
        DB_WORKER_USER: 'folio_duplicate_runtime',
      },
    );
    assert.equal(duplicateRoleResult.code, 1);
    assert.match(duplicateRoleResult.stderr + duplicateRoleResult.stdout, /DB_WORKER_USER must be distinct from DB_APP_USER/);

    const provisionResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      provisionEnvironment,
    );
    assert.equal(provisionResult.code, 0, provisionResult.stderr + provisionResult.stdout);

    const migratorEnvironment = childEnvironment(roleDatabase, {
      NODE_ENV: 'production',
      FOLIO_DB_ROLE: 'migrator',
      DB_MIGRATOR_USER: roleUsers.migrator,
      DB_MIGRATOR_PASSWORD_FILE: migratorSecretFile,
    });
    delete migratorEnvironment.DB_USER;
    delete migratorEnvironment.DB_PASSWORD;
    const roleMigration = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migratorEnvironment);
    assert.equal(roleMigration.code, 0, roleMigration.stderr + roleMigration.stdout);

    const appBeforeFinalize = createPool({
      host,
      port: dbPort,
      user: roleUsers.app,
      password: appRolePassword,
      database: roleDatabase,
    });
    await assert.rejects(
      appBeforeFinalize.query('SELECT 1 FROM sources'),
      (error: unknown) => error instanceof Error && /denied|access denied/i.test(error.message),
      'app role must remain unprivileged until the final grant phase',
    );
    await appBeforeFinalize.end();

    const finalizeResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_PROVISION_PHASE: 'finalize' },
    );
    assert.equal(finalizeResult.code, 0, finalizeResult.stderr + finalizeResult.stdout);

    const appRolePool = createPool({
      host,
      port: dbPort,
      user: roleUsers.app,
      password: appRolePassword,
      database: roleDatabase,
    });
    const workerRolePool = createPool({
      host,
      port: dbPort,
      user: roleUsers.worker,
      password: workerRolePassword,
      database: roleDatabase,
    });
    const migratorRolePool = createPool({
      host,
      port: dbPort,
      user: roleUsers.migrator,
      password: migratorRolePassword,
      database: roleDatabase,
    });
    pools.push(appRolePool, workerRolePool, migratorRolePool);

    const roleSourcePath = '/folio-role-boundary-source';
    const roleSourceHash = createHash('sha256').update(roleSourcePath).digest('hex');
    const [roleSource] = await appRolePool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
      [roleSourcePath, roleSourceHash],
    );
    const [roleProject] = await appRolePool.execute<ResultSetHeader>(
      'INSERT INTO projects (name, description, color, sort_order) VALUES (?, ?, ?, ?)',
      ['Role boundary project', '', '#aabbcc', 0],
    );
    await appRolePool.execute(
      'INSERT INTO scan_state (source_id, scan_id, status) VALUES (?, ?, ?)',
      [roleSource.insertId, randomUUID(), 'pending'],
    );
    await workerRolePool.execute(
      "UPDATE scan_state SET status = 'running' WHERE source_id = ?",
      [roleSource.insertId],
    );
    const [roleImage] = await workerRolePool.execute<ResultSetHeader>(
      'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        roleSource.insertId,
        'role-boundary.png',
        createHash('sha256').update('role-boundary.png').digest('hex'),
        'role-boundary.png',
        'role-boundary',
        'png',
        128,
        '1700000000000000000',
        randomUUID(),
      ],
    );
    await appRolePool.execute(
      'INSERT INTO project_images (project_id, image_id) VALUES (?, ?)',
      [roleProject.insertId, roleImage.insertId],
    );
    await workerRolePool.execute(
      'INSERT INTO image_visual_analysis (image_id, source_modified_ns, source_size_bytes, analysis_version, status) VALUES (?, ?, ?, ?, ?)',
      [roleImage.insertId, '1700000000000000000', 128, 1, 'running'],
    );
    await workerRolePool.execute(
      'INSERT INTO image_palette_colors (image_id, color_rank, color_hex, ok_l, ok_a, ok_b, coverage_bp, bucket_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [roleImage.insertId, 0, '#aabbcc', 0.5, 0, 0, 10000, 1],
    );
    const [visibleRows] = await appRolePool.execute<Array<RowDataPacket & { id: number }>>(
      'SELECT id FROM images WHERE id = ?',
      [roleImage.insertId],
    );
    assert.equal(visibleRows.length, 1, 'app role retains gallery reads');

    await assert.rejects(
      appRolePool.query('SELECT * FROM scan_queue'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'app role must not read the worker queue',
    );
    await assert.rejects(
      appRolePool.query('CREATE TABLE app_role_forbidden (id INT)'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'app role must not execute DDL',
    );
    await assert.rejects(
      workerRolePool.query('SELECT * FROM projects'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'worker role must not read project data',
    );
    await assert.rejects(
      workerRolePool.query("INSERT INTO projects (name, color) VALUES ('worker-forbidden', '#aabbcc')"),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'worker role must not create or modify projects',
    );
    await assert.rejects(
      workerRolePool.query('CREATE TABLE worker_role_forbidden (id INT)'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'worker role must not execute DDL',
    );
    await migratorRolePool.query('CREATE TABLE migrator_role_probe (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB');
    await assert.rejects(
      migratorRolePool.query('DROP TABLE migrator_role_probe'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'migrator role must not receive DROP privilege',
    );
    const [appGrants] = await admin.query<Array<RowDataPacket & { Privilege: string }>>(
      "SHOW GRANTS FOR '" + roleUsers.app + "'@'%'",
    );
    const [workerGrants] = await admin.query<Array<RowDataPacket & { Privilege: string }>>(
      "SHOW GRANTS FOR '" + roleUsers.worker + "'@'%'",
    );
    const [migratorGrants] = await admin.query<Array<RowDataPacket & { Privilege: string }>>(
      "SHOW GRANTS FOR '" + roleUsers.migrator + "'@'%'",
    );
    const grantText = [...appGrants, ...workerGrants, ...migratorGrants].map((row) => JSON.stringify(row)).join('\n');
    assert.doesNotMatch(grantText, /WITH GRANT OPTION|ALL PRIVILEGES ON \\*\\.\\*/i);
    await admin.query('DROP TABLE `' + roleDatabase + '`.migrator_role_probe');

    await admin.execute(
      'UPDATE `' + roleDatabase + '`.scan_state SET status = ?, processed = ?, discovered = ?, queue_built = ?, warning = ?, last_error = ? WHERE source_id = ?',
      ['complete', 12, 12, 1, 1, 'legacy role upgrade', roleSource.insertId],
    );
    await admin.query('ALTER TABLE `' + roleDatabase + '`.images DROP COLUMN preview_error');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.images DROP COLUMN preview_status');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.images DROP COLUMN mime_type');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.projects DROP COLUMN is_archived');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.projects DROP COLUMN is_pinned');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.projects DROP COLUMN description');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.project_images DROP INDEX project_images_order');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.project_images DROP COLUMN sort_order');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.scan_state DROP COLUMN queue_built');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.scan_state DROP COLUMN discovered');
    await admin.query('DROP TABLE `' + roleDatabase + '`.image_palette_colors');
    await admin.query('DROP TABLE `' + roleDatabase + '`.image_visual_analysis');
    await admin.query('DROP TABLE `' + roleDatabase + '`.scan_queue');
    await admin.query('DROP TABLE `' + roleDatabase + '`.folio_schema_migrations');

    const legacyBootstrap = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_PROVISION_PHASE: 'bootstrap' },
    );
    assert.equal(legacyBootstrap.code, 0, legacyBootstrap.stderr + legacyBootstrap.stdout);
    await assert.rejects(
      appRolePool.query('SELECT 1 FROM sources'),
      (error: unknown) => error instanceof Error && /denied|access denied/i.test(error.message),
      'runtime roles must lose their grants while the legacy schema is being upgraded',
    );

    const legacyRoleMigration = await runCommand(
      process.execPath,
      ['scripts/migrate-database.ts'],
      migratorEnvironment,
    );
    assert.equal(legacyRoleMigration.code, 0, legacyRoleMigration.stderr + legacyRoleMigration.stdout);

    const legacyFinalize = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_PROVISION_PHASE: 'finalize' },
    );
    assert.equal(legacyFinalize.code, 0, legacyFinalize.stderr + legacyFinalize.stdout);

    const [restoredLegacyState] = await appRolePool.execute<Array<RowDataPacket & {
      status: string;
      processed: number;
      discovered: number;
      queue_built: number;
      warning: number;
      last_error: string;
    }>>(
      'SELECT status, processed, discovered, queue_built, warning, last_error FROM scan_state WHERE source_id = ?',
      [roleSource.insertId],
    );
    assert.deepEqual(
      {
        status: restoredLegacyState[0]?.status,
        processed: Number(restoredLegacyState[0]?.processed),
        discovered: Number(restoredLegacyState[0]?.discovered),
        queueBuilt: Number(restoredLegacyState[0]?.queue_built),
        warning: Number(restoredLegacyState[0]?.warning),
        lastError: restoredLegacyState[0]?.last_error,
      },
      { status: 'pending', processed: 0, discovered: 0, queueBuilt: 0, warning: 0, lastError: '' },
      'migrator role retains only the temporary legacy backfill privileges it needs',
    );
    await assert.rejects(
      migratorRolePool.query('SELECT id FROM sources'),
      (error: unknown) => error instanceof Error && /denied|access denied/i.test(error.message),
      'final migrator role must not retain temporary source/backfill access',
    );


    const migrationEnv = childEnvironment(runtimeDatabase, { NODE_ENV: 'development' });
    const concurrentMigrations = await Promise.all([
      runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv),
      runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv),
    ]);
    for (const result of concurrentMigrations) {
      assert.equal(result.code, 0, result.stderr + result.stdout);
    }

    const migrationPool = createPool({
      host,
      port: dbPort,
      user,
      password,
      database: runtimeDatabase,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });
    pools.push(migrationPool);
    const [initialLedger] = await migrationPool.execute<Array<RowDataPacket & {
      version: string;
      name: string;
      checksum: string;
      state: string;
    }>>(
      'SELECT version, name, checksum, state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(initialLedger.length, 1, 'concurrent starts must apply one schema baseline');
    assert.equal(initialLedger[0].name, 'current-schema-baseline');
    assert.match(initialLedger[0].checksum, /^[a-f0-9]{64}$/);
    assert.equal(initialLedger[0].state, 'applied');

    const adoptionPath = '/folio-migration-adoption-sentinel';
    const adoptionHash = createHash('sha256').update(adoptionPath).digest('hex');
    const [adoptionInsert] = await migrationPool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 0)',
      [adoptionPath, adoptionHash],
    );
    await migrationPool.query('DROP TABLE folio_schema_migrations');
    const adoptionRun = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv);
    assert.equal(adoptionRun.code, 0, adoptionRun.stderr + adoptionRun.stdout);
    const [adoptedSourceRows] = await migrationPool.execute<Array<RowDataPacket & { id: number }>>(
      'SELECT id FROM sources WHERE id = ? AND path_hash = ?',
      [adoptionInsert.insertId, adoptionHash],
    );
    assert.equal(adoptedSourceRows.length, 1, 'schema adoption must preserve existing catalog rows');
    const [adoptedLedger] = await migrationPool.execute<Array<RowDataPacket & { state: string }>>(
      'SELECT state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(adoptedLedger[0]?.state, 'applied');

    await migrationPool.execute('UPDATE folio_schema_migrations SET checksum = ? WHERE version = ?', [
      '0'.repeat(64),
      '0001',
    ]);
    const driftRun = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv);
    assert.notEqual(driftRun.code, 0, 'modified migration checksum must stop startup');
    await migrationPool.execute('UPDATE folio_schema_migrations SET checksum = ? WHERE version = ?', [
      initialLedger[0].checksum,
      '0001',
    ]);

    await migrationPool.execute("UPDATE folio_schema_migrations SET mode = 'fresh', state = 'applying', applied_at = NULL WHERE version = ?", ['0001']);
    const resumedRun = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv);
    assert.equal(resumedRun.code, 0, resumedRun.stderr + resumedRun.stdout);
    const [resumedLedger] = await migrationPool.execute<Array<RowDataPacket & { state: string }>>(
      'SELECT state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(resumedLedger[0]?.state, 'applied', 'an interrupted applying record must resume idempotently');
    await migrationPool.execute('DELETE FROM sources WHERE id = ?', [adoptionInsert.insertId]);

    const partialDatabase = databaseName('partial_schema');
    additionalMigrationDatabases.push(partialDatabase);
    await admin.query(`CREATE DATABASE \`${partialDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await admin.query('CREATE TABLE `' + partialDatabase + '`.sources (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY) ENGINE=InnoDB');
    const partialRun = await runCommand(
      process.execPath,
      ['scripts/migrate-database.ts'],
      childEnvironment(partialDatabase, { NODE_ENV: 'development' }),
    );
    assert.notEqual(partialRun.code, 0, 'partial legacy schemas must fail closed');
    const [partialTables] = await admin.query<Array<RowDataPacket & { TABLE_NAME: string }>>(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ?',
      [partialDatabase, 'BASE TABLE'],
    );
    assert.deepEqual(
      partialTables.map((row) => row.TABLE_NAME).sort(),
      ['folio_schema_migrations', 'sources'],
      'partial schemas must not receive new application tables',
    );


    const legacyDatabase = databaseName('legacy_schema');
    additionalMigrationDatabases.push(legacyDatabase);
    await admin.query(`CREATE DATABASE \`${legacyDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const legacyEnvironment = childEnvironment(legacyDatabase, { NODE_ENV: 'development' });
    const initialLegacyBootstrap = await runCommand(process.execPath, ['scripts/migrate-database.ts'], legacyEnvironment);
    assert.equal(initialLegacyBootstrap.code, 0, initialLegacyBootstrap.stderr + initialLegacyBootstrap.stdout);
    const legacyPool = createPool({
      host,
      port: dbPort,
      user,
      password,
      database: legacyDatabase,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });
    pools.push(legacyPool);
    const legacyPath = '/folio-known-legacy-source';
    const legacyPathHash = createHash('sha256').update(legacyPath).digest('hex');
    const [legacySource] = await legacyPool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
      [legacyPath, legacyPathHash],
    );
    const legacyImageIds: number[] = [];
    for (const fileName of ['older.png', 'newer.png']) {
      const [image] = await legacyPool.execute<ResultSetHeader>(
        'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          legacySource.insertId,
          fileName,
          createHash('sha256').update(fileName).digest('hex'),
          fileName,
          'legacy',
          'png',
          128,
          '1700000000000000000',
          'legacy-scan',
          10,
          10,
        ],
      );
      legacyImageIds.push(Number(image.insertId));
    }
    const [legacyProject] = await legacyPool.execute<ResultSetHeader>(
      'INSERT INTO projects (name, color, sort_order) VALUES (?, ?, ?)',
      ['Legacy project', '#aabbcc', 0],
    );
    await legacyPool.execute(
      'INSERT INTO project_images (project_id, image_id, added_at) VALUES (?, ?, ?), (?, ?, ?)',
      [
        legacyProject.insertId,
        legacyImageIds[0],
        '2026-01-01 00:00:00',
        legacyProject.insertId,
        legacyImageIds[1],
        '2026-01-02 00:00:00',
      ],
    );
    await legacyPool.execute(
      'INSERT INTO scan_state (source_id, scan_id, status, processed, warning, last_error) VALUES (?, ?, ?, ?, ?, ?)',
      [legacySource.insertId, 'legacy-scan', 'complete', 12, 1, 'legacy preview state'],
    );
    await legacyPool.query('ALTER TABLE images DROP COLUMN preview_error');
    await legacyPool.query('ALTER TABLE images DROP COLUMN preview_status');
    await legacyPool.query('ALTER TABLE images DROP COLUMN mime_type');
    await legacyPool.query('ALTER TABLE projects DROP COLUMN is_archived');
    await legacyPool.query('ALTER TABLE projects DROP COLUMN is_pinned');
    await legacyPool.query('ALTER TABLE projects DROP COLUMN description');
    await legacyPool.query('ALTER TABLE project_images DROP INDEX project_images_order');
    await legacyPool.query('ALTER TABLE project_images DROP COLUMN sort_order');
    await legacyPool.query('ALTER TABLE scan_state DROP COLUMN queue_built');
    await legacyPool.query('ALTER TABLE scan_state DROP COLUMN discovered');
    await legacyPool.query('DROP TABLE image_palette_colors');
    await legacyPool.query('DROP TABLE image_visual_analysis');
    await legacyPool.query('DROP TABLE scan_queue');
    await legacyPool.query('DROP TABLE folio_schema_migrations');

    const legacyUpgrade = await runCommand(process.execPath, ['scripts/migrate-database.ts'], legacyEnvironment);
    assert.equal(legacyUpgrade.code, 0, legacyUpgrade.stderr + legacyUpgrade.stdout);
    const [restoredMembership] = await legacyPool.execute<Array<RowDataPacket & { image_id: string; sort_order: number }>>(
      'SELECT image_id, sort_order FROM project_images WHERE project_id = ? ORDER BY sort_order',
      [legacyProject.insertId],
    );
    assert.deepEqual(
      restoredMembership.map((row) => [Number(row.image_id), Number(row.sort_order)]),
      [[legacyImageIds[1], 0], [legacyImageIds[0], 1]],
      'the known legacy project membership order is backfilled without losing rows',
    );
    const [restoredScanState] = await legacyPool.execute<Array<RowDataPacket & {
      status: string;
      processed: number;
      discovered: number;
      queue_built: number;
      warning: number;
      last_error: string;
    }>>(
      'SELECT status, processed, discovered, queue_built, warning, last_error FROM scan_state WHERE source_id = ?',
      [legacySource.insertId],
    );
    assert.deepEqual(
      {
        status: restoredScanState[0]?.status,
        processed: Number(restoredScanState[0]?.processed),
        discovered: Number(restoredScanState[0]?.discovered),
        queueBuilt: Number(restoredScanState[0]?.queue_built),
        warning: Number(restoredScanState[0]?.warning),
        lastError: restoredScanState[0]?.last_error,
      },
      { status: 'pending', processed: 0, discovered: 0, queueBuilt: 0, warning: 0, lastError: '' },
      'legacy image-format metadata upgrades requeue visible sources as before',
    );
    const [legacyLedger] = await legacyPool.execute<Array<RowDataPacket & { state: string }>>(
      'SELECT state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(legacyLedger[0]?.state, 'applied');

    const sourceRoot = path.join(temporaryRoot, 'library');
    const appData = path.join(temporaryRoot, 'app-data');
    const imageName = 'runtime-smoke-image.png';
    await fs.mkdir(sourceRoot, { recursive: true });
    const imagePath = path.join(sourceRoot, imageName);
    await sharp({
      create: {
        width: 32,
        height: 24,
        channels: 3,
        background: { r: 226, g: 75, b: 48 },
      },
    }).png().toFile(imagePath);
    const originalImage = await fs.readFile(imagePath);

    server = spawnCaptured(process.execPath, ['server.ts'], {
      cwd: projectRoot,
      env: childEnvironment(runtimeDatabase, {
        NODE_ENV: 'development',
        PORT: '0',
        LIBRARY_ROOT: sourceRoot,
        APP_DATA_DIR: appData,
        OPEN_BROWSER: 'false',
        AUTH_REQUIRED: 'false',
        SCAN_BATCH_SIZE: '25',
        VISUAL_ANALYSIS_BATCH_SIZE: '5',
      }),
    });
    const httpPort = await waitForListeningPort(server.child, () => server?.output() + server?.errors());
    const baseUrl = `http://127.0.0.1:${httpPort}`;
    await waitForHealth(server.child, `${baseUrl}/health`, () => server?.output() + server?.errors());

    const removedServerSettings = await fetch(`${baseUrl}/settings/server`);
    assert.equal(removedServerSettings.status, 404, "the native/hosted Server settings page is retired");
    const removedBrowseEndpoint = await fetch(`${baseUrl}/sources/browse`, { method: "POST" });
    assert.equal(removedBrowseEndpoint.status, 404, "the Windows folder-picker endpoint is retired");
    const removedRestartEndpoint = await fetch(`${baseUrl}/settings/restart`, { method: "POST" });
    assert.equal(removedRestartEndpoint.status, 404, "the supervised host restart endpoint is retired");
    const settingsPage = await fetch(`${baseUrl}/settings`);
    assert.equal(settingsPage.status, 200);
    const settingsHtml = await settingsPage.text();
    assert.doesNotMatch(settingsHtml, /Browse this PC|Restart server|hosting control panel|>\s*Server\s*</i);
    assert.match(settingsHtml, /\/library\/design-references/);

    await verifyMobileSidebarInteractions(baseUrl);
    await verifyGlobalSearchShortcuts(baseUrl);
    await verifySearchSubmitButtonContract(baseUrl);
    await verifyWorkspaceToolbar(baseUrl);
    await verifyDesktopShell(baseUrl);
    await verifyAccountMenuInteractions(baseUrl);

    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    const appScriptPath = homeHtml.match(/src="([^"]*app\.js[^"]*)"/)?.[1];
    assert.ok(appScriptPath, 'the application shell exposes its module entrypoint');
    const appScriptUrl = new URL(appScriptPath, baseUrl);
    const appScriptResponse = await fetch(appScriptUrl);
    const popoverModuleResponse = await fetch(new URL('./popover-motion.js', appScriptUrl));
    assert.equal(appScriptResponse.status, 200, 'the application module is served');
    assert.equal(popoverModuleResponse.status, 200, 'the imported popover module is served');
    for (const [label, response] of [
      ['app.js', appScriptResponse],
      ['popover-motion.js', popoverModuleResponse],
    ] as const) {
      const cacheControl = response.headers.get('cache-control') || '';
      assert.match(cacheControl, /max-age=0/i, label + ' must be revalidated after a deployment');
      assert.match(cacheControl, /must-revalidate/i, label + ' must not execute an older cached module graph');
    }
    const runtimePool = createPool({ host, port: dbPort, user, password, database: runtimeDatabase, supportBigNumbers: true, bigNumberStrings: true });
    pools.push(runtimePool);
    const indexedImage = await waitForIndexedPalette(runtimePool, imageName);
    assert.ok(Number(indexedImage.id) > 0);
    await verifyThumbnailRevealLifecycle(baseUrl, String(indexedImage.id));
    const projectName = 'Folio runtime smoke picker project with a deliberately long title for wrapping';
    const [projectInsert] = await runtimePool.execute<ResultSetHeader>(
      'INSERT INTO projects (name, color) VALUES (?, ?)',
      [projectName, '#ff00aa'],
    );
    const projectId = String(projectInsert.insertId);
    await verifyProjectRowIdentity(baseUrl, projectId, projectName);
    await verifyInspectorProjectPickerInteractions(baseUrl, indexedImage.id, projectName);
    await runtimePool.execute('UPDATE projects SET is_pinned = 0 WHERE is_archived = 0');
    await verifyProjectPinLayoutAnimation(baseUrl, projectId);
    await verifyScanNotificationInteractions(baseUrl, runtimePool, sourceRoot);
    await verifyGalleryFilterSubmission(baseUrl);
    await verifyResponsiveLayoutMatrix(baseUrl, indexedImage.id);
    await verifyDensityControlInteractions(baseUrl);
    await verifyInspectorThemeColors(baseUrl, indexedImage.id);
    await verifyInspectorPreviewFailureAndZoomRecovery(baseUrl, indexedImage.id);
    const [scanProgressRows] = await runtimePool.query<ScanProgressSmokeRow[]>(
      "SELECT processed, discovered, queue_built FROM scan_state WHERE status = 'complete' ORDER BY updated_at DESC LIMIT 1",
    );
    assert.equal(scanProgressRows.length, 1);
    assert.equal(scanProgressRows[0].discovered, 1);
    assert.equal(scanProgressRows[0].processed, 1);
    assert.equal(scanProgressRows[0].queue_built, 1);
    await verifySourceActionConfirmationPulse(baseUrl, sourceRoot);
    await verifyInspectorKeysetNavigation(baseUrl, runtimePool, sourceRoot, projectId);

    const evidenceDirectory = process.env.FOLIO_VISUAL_EVIDENCE_DIR;
    if (evidenceDirectory) {
      const suggestionRoot = path.join(temporaryRoot, 'visual-evidence-library');
      const suggestionFileName = 'runtime-smoke-suggestion.png';
      await fs.mkdir(suggestionRoot, { recursive: true });
      await fs.copyFile(imagePath, path.join(suggestionRoot, suggestionFileName));

      const sourceBrowser = await chromium.launch({ headless: true });
      try {
        const sourcePage = await sourceBrowser.newPage({ viewport: { width: 1280, height: 800 } });
        await sourcePage.goto(baseUrl + '/settings', { waitUntil: 'load' });
        const csrfToken = await sourcePage.locator('#add-folder-dialog input[name="_csrf"]').inputValue();
        const addSource = await sourcePage.request.post(baseUrl + '/sources', {
          form: { _csrf: csrfToken, path: suggestionRoot },
        });
        assert.equal(addSource.status(), 200, await addSource.text());
      } finally {
        await sourceBrowser.close();
      }

      const suggestionImage = await waitForIndexedPalette(runtimePool, suggestionFileName);
      const [primaryCategoryRows] = await runtimePool.execute<Array<RowDataPacket & { category: string }>>(
        'SELECT category FROM images WHERE id = ?',
        [indexedImage.id],
      );
      assert.equal(primaryCategoryRows.length, 1);
      await runtimePool.execute('UPDATE images SET category = ? WHERE id = ?', [
        primaryCategoryRows[0].category,
        suggestionImage.id,
      ]);

      const [visualProjectInsert] = await runtimePool.execute<ResultSetHeader>(
        'INSERT INTO projects (name, color) VALUES (?, ?)',
        ['Folio cross-surface visual evidence', '#4856df'],
      );
      const visualProjectId = String(visualProjectInsert.insertId);
      await runtimePool.execute(
        'INSERT INTO project_images (project_id, image_id) VALUES (?, ?)',
        [visualProjectId, indexedImage.id],
      );
      await captureCrossSurfaceVisualEvidence(
        baseUrl,
        String(indexedImage.id),
        visualProjectId,
        String(suggestionImage.id),
        evidenceDirectory,
      );
    }

    const inspector = await fetch(`${baseUrl}/images/${indexedImage.id}`);
    assert.equal(inspector.status, 200);
    const inspectorHtml = await inspector.text();
    assert.match(inspectorHtml, /runtime-smoke-image\.png/);
    assert.doesNotMatch(inspectorHtml, /data-open-file-location|open-location|File Explorer/i);
    const removedExplorerEndpoint = await fetch(`${baseUrl}/images/${indexedImage.id}/open-location`, { method: 'POST' });
    assert.equal(removedExplorerEndpoint.status, 404, 'the Windows Explorer endpoint is no longer registered');

    const thumbnail = await fetch(`${baseUrl}/thumbnails/${indexedImage.id}`);
    assert.equal(thumbnail.status, 200);
    assert.match(thumbnail.headers.get('content-type') || '', /image\/webp/);
    assert.ok((await thumbnail.arrayBuffer()).byteLength > 0);

    const media = await fetch(`${baseUrl}/media/${indexedImage.id}`);
    assert.equal(media.status, 200);
    assert.match(media.headers.get('content-type') || '', /image\/png/);
    assert.deepEqual(Buffer.from(await media.arrayBuffer()), originalImage);
    assert.deepEqual(await fs.readFile(imagePath), originalImage);

    server.child.kill('SIGTERM');
    const stopped = await waitForExit(server.child, 15_000);
    assert.equal(stopped.code, 0, server.errors() + server.output());

    const [thumbnailRows] = await runtimePool.execute<Array<RowDataPacket & {
      source_id: string | number;
      modified_ns: string;
      size_bytes: string;
    }>>(
      'SELECT source_id, modified_ns, size_bytes FROM images WHERE id = ?',
      [indexedImage.id],
    );
    assert.equal(thumbnailRows.length, 1);
    const thumbnailSuffix = `${thumbnailRows[0].source_id}-${indexedImage.id}-${thumbnailRows[0].modified_ns}-${thumbnailRows[0].size_bytes}-preview-v2`;
    await fs.rm(path.join(appData, 'thumbnails', thumbnailSuffix + '.webp'), { force: true });

    server = spawnCaptured(process.execPath, ['server.ts'], {
      cwd: projectRoot,
      env: childEnvironment(runtimeDatabase, {
        NODE_ENV: 'development',
        PORT: '0',
        LIBRARY_ROOT: sourceRoot,
        APP_DATA_DIR: appData,
        OPEN_BROWSER: 'false',
        AUTH_REQUIRED: 'true',
        AUTH_PASSWORD: 'folio-runtime-smoke-password',
      }),
    });
    const authenticatedPort = await waitForListeningPort(server.child, () => server?.output() + server?.errors());
    const authenticatedBaseUrl = `http://127.0.0.1:${authenticatedPort}`;
    await verifyInspectorSharedElementTransition(authenticatedBaseUrl, String(indexedImage.id));
    const healthResponse = await fetch(`${authenticatedBaseUrl}/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal(await healthResponse.text(), 'ok');
    assert.equal(healthResponse.headers.get('cache-control'), 'no-store');

    const protectedHome = await fetch(authenticatedBaseUrl + '/', { redirect: 'manual' });
    assert.equal(protectedHome.status, 302);
    assert.equal(protectedHome.headers.get('location'), '/login');

    const thumbnailUrl = `${authenticatedBaseUrl}/thumbnails/${indexedImage.id}`;
    const anonymousThumbnail = await fetch(thumbnailUrl, { redirect: 'manual' });
    assert.equal(anonymousThumbnail.status, 302);
    assert.equal(anonymousThumbnail.headers.get('location'), '/login');

    const authBrowser = await chromium.launch({ headless: true });
    try {
      const authContext = await authBrowser.newContext();
      const authPage = await authContext.newPage();
      await authPage.goto(`${authenticatedBaseUrl}/login`, { waitUntil: 'domcontentloaded' });
      const loginCsrf = await authPage.locator('input[name="_csrf"]').inputValue();
      const loginResponse = await authContext.request.post(`${authenticatedBaseUrl}/login`, {
        form: { _csrf: loginCsrf, password: 'folio-runtime-smoke-password' },
      });
      assert.equal(loginResponse.status(), 200, await loginResponse.text());

      const expectedThumbnailCachePolicy = 'private, max-age=31536000, immutable';
      const freshThumbnail = await authContext.request.get(thumbnailUrl);
      assert.equal(freshThumbnail.status(), 200);
      assert.match(freshThumbnail.headers()['content-type'] || '', /image\/webp/);
      assert.equal(freshThumbnail.headers()['cache-control'], expectedThumbnailCachePolicy);
      const thumbnailEtag = freshThumbnail.headers().etag;
      assert.ok(thumbnailEtag, 'the thumbnail must retain its ETag validator');
      const freshThumbnailBody = await freshThumbnail.body();
      assert.ok(freshThumbnailBody.byteLength > 0);

      const cachedThumbnail = await authContext.request.get(thumbnailUrl);
      assert.equal(cachedThumbnail.status(), 200);
      assert.equal(cachedThumbnail.headers()['cache-control'], expectedThumbnailCachePolicy);
      assert.equal(cachedThumbnail.headers().etag, thumbnailEtag);
      assert.equal((await cachedThumbnail.body()).byteLength, freshThumbnailBody.byteLength);

      const conditionalThumbnail = await authContext.request.get(thumbnailUrl, {
        headers: { 'If-None-Match': thumbnailEtag },
      });
      assert.equal(conditionalThumbnail.status(), 304);
      assert.equal(conditionalThumbnail.headers()['cache-control'], expectedThumbnailCachePolicy);

      await authPage.goto(authenticatedBaseUrl + '/', { waitUntil: 'domcontentloaded' });
      const accountTrigger = authPage.locator('[data-account-trigger]');
      await accountTrigger.click();
      const accountPopover = authPage.locator('[data-account-popover]');
      await authPage.waitForFunction(() => document.querySelector('#account-menu')?.matches(':popover-open'));
      const signOut = accountPopover.locator('[data-account-signout]');
      assert.equal(await signOut.count(), 1, 'authenticated sessions expose Sign out in Account');
      const csrf = await accountPopover.locator('input[name="_csrf"]').inputValue();
      assert.match(csrf, /^[a-f0-9]{64}$/, 'Sign out retains the session CSRF token');
      await signOut.click();
      await authPage.waitForURL((url) => url.pathname === '/login');
      assert.equal(await authPage.locator('input[type="password"]').count(), 1,
        'the existing login screen is shown after signing out');
    } finally {
      await authBrowser.close();
    }

    server.child.kill('SIGTERM');
    const authenticatedCacheStopped = await waitForExit(server.child, 15_000);
    assert.equal(authenticatedCacheStopped.code, 0, server.errors() + server.output());
    server = null;

    const cancellationRoot = path.join(sourceRoot, 'shutdown-cancellation');
    await fs.mkdir(cancellationRoot, { recursive: true });
    await Promise.all(Array.from({ length: 50 }, async (_, index) => {
      const name = `shutdown-fixture-${String(index).padStart(2, '0')}.png`;
      await fs.writeFile(path.join(cancellationRoot, name), originalImage);
    }));
    const normalizedCancellationRoot = path.normalize(path.resolve(cancellationRoot));
    const cancellationPathHash = createHash('sha256')
      .update(process.platform === 'win32' ? normalizedCancellationRoot.toLowerCase() : normalizedCancellationRoot)
      .digest('hex');
    const [cancellationSource] = await runtimePool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
      [normalizedCancellationRoot, cancellationPathHash],
    );
    const cancellationSourceId = cancellationSource.insertId;
    // runOneBatch selects the first pending source globally; keep earlier startup fixtures from stealing this cancellation batch.
    await runtimePool.execute(
      "UPDATE scan_state SET status = 'complete' WHERE source_id <> ? AND status IN ('pending','running')",
      [cancellationSourceId],
    );
    await runtimePool.execute(
      "INSERT INTO scan_state (source_id, scan_id, status) VALUES (?, ?, 'pending')",
      [cancellationSourceId, randomUUID()],
    );

    const scannerUrl = pathToFileURL(path.join(projectRoot, 'src/catalog/scanner.ts')).href;
    const databaseUrl = pathToFileURL(path.join(projectRoot, 'src/database/database.ts')).href;
    const cancellationScript = [
      `const scanner = await import(${JSON.stringify(scannerUrl)});`,
      `const { pool } = await import(${JSON.stringify(databaseUrl)});`,
      `const sourceId = ${cancellationSourceId};`,
      'try {',
      '  let checks = 0;',
      '  await scanner.runOneBatch({ shouldStop: () => ++checks >= 55 });',
      "  const [interruptedRows] = await pool.execute('SELECT status, queue_built, discovered FROM scan_state WHERE source_id = ?', [sourceId]);",
      "  const [queuedRows] = await pool.execute('SELECT COUNT(*) AS count FROM scan_queue WHERE source_id = ?', [sourceId]);",
      "  if (interruptedRows[0]?.status !== 'running' || Number(interruptedRows[0]?.queue_built) !== 0 || Number(queuedRows[0]?.count) !== 25) throw new Error('Unexpected interrupted scan checkpoint: ' + JSON.stringify({ checks, state: interruptedRows[0], queued: Number(queuedRows[0]?.count) }));",
      "  console.log('INTERRUPTED_SCAN=' + JSON.stringify({ checks, state: interruptedRows[0], queued: Number(queuedRows[0].count) }));",
      '  for (let attempt = 0; attempt < 8; attempt += 1) {',
      '    await scanner.runOneBatch();',
      "    const [states] = await pool.execute('SELECT status FROM scan_state WHERE source_id = ?', [sourceId]);",
      "    if (states[0]?.status === 'complete') break;",
      '  }',
      "  const [finalStates] = await pool.execute('SELECT status, queue_built FROM scan_state WHERE source_id = ?', [sourceId]);",
      "  const [imageCounts] = await pool.execute('SELECT COUNT(*) AS count FROM images WHERE source_id = ?', [sourceId]);",
      "  if (finalStates[0]?.status !== 'complete' || Number(imageCounts[0]?.count) !== 50) throw new Error('The interrupted scan did not resume and index all fixture images.');",
      "  console.log('RESUMED_SCAN=' + JSON.stringify({ state: finalStates[0], imageCount: Number(imageCounts[0].count) }));",
      '} finally {',
      '  await pool.end();',
      '}',
    ].join('\n');
    const cancellationResult = await runCommand(
      process.execPath,
      ['--input-type=module', '-e', cancellationScript],
      childEnvironment(runtimeDatabase, { NODE_ENV: 'development', SCAN_BATCH_SIZE: '25' }),
    );
    assert.equal(cancellationResult.code, 0, cancellationResult.stderr + cancellationResult.stdout);
    assert.match(cancellationResult.stdout, /INTERRUPTED_SCAN=.*"queued":25/);
    assert.match(cancellationResult.stdout, /RESUMED_SCAN=.*"imageCount":50/);

  } finally {
    if (server && server.child.exitCode === null && server.child.signalCode === null) {
      server.child.kill('SIGTERM');
      await waitForExit(server.child).catch(() => server?.child.kill('SIGKILL'));
    }
    await Promise.all(pools.map((pool) => pool.end().catch(() => {})));
    await fs.rm(temporaryRoot, { recursive: true, force: true }).catch(() => {});
    for (const database of [runtimeDatabase, ...additionalMigrationDatabases]) {
      await admin.query('DROP DATABASE IF EXISTS `' + database + '`').catch(() => {});
    }
    await admin.end();
  }
});
