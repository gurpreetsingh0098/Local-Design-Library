import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createConnection, createPool } from 'mysql2/promise';
import type { ChildProcess } from 'node:child_process';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { test } from 'node:test';

interface SmokeImageRow extends RowDataPacket {
  id: string;
  visual_status: string | null;
  palette_count: string;
}

interface ImportImageRow extends RowDataPacket {
  id: string;
  file_name: string;
  size_bytes: string;
  modified_ns: string;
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

async function runCommand(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<ChildResult> {
  const process = spawnCaptured(executable, args, { cwd: projectRoot, env });
  const result = await waitForExit(process.child, 90_000);
  return { ...result, stdout: process.output(), stderr: process.errors() };
}

function createSqliteCatalog(
  filePath: string,
  sources: Array<{ id: number; path: string; visible: number }>,
  images: Array<{
    id: number;
    sourceId: number;
    relativePath: string;
    fileName: string;
    sizeBytes: number;
    modifiedNs: bigint;
  }> = [],
): void {
  const sqlite = new DatabaseSync(filePath);
  try {
    sqlite.exec(`
      CREATE TABLE sources (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL,
        visible INTEGER NOT NULL
      );
      CREATE TABLE images (
        id INTEGER PRIMARY KEY,
        source_id INTEGER NOT NULL,
        relative_path TEXT NOT NULL,
        file_name TEXT NOT NULL,
        category TEXT NOT NULL,
        extension TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        modified_ns INTEGER NOT NULL,
        scan_id TEXT NOT NULL,
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0
      );
    `);
    const insertSource = sqlite.prepare('INSERT INTO sources (id, path, visible) VALUES (?, ?, ?)');
    for (const source of sources) insertSource.run(source.id, source.path, source.visible);
    const insertImage = sqlite.prepare(
      `INSERT INTO images
       (id, source_id, relative_path, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height)
       VALUES (?, ?, ?, ?, 'Unsorted', 'PNG', ?, ?, 'runtime-smoke-scan', 32, 24)`,
    );
    for (const image of images) {
      insertImage.run(
        image.id,
        image.sourceId,
        image.relativePath,
        image.fileName,
        image.sizeBytes,
        image.modifiedNs,
      );
    }
  } finally {
    sqlite.close();
  }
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

async function verifyMobileSidebarInteractions(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

    const sidebarStructure = await page.evaluate(() => {
      const appShell = document.querySelector('#app-shell');
      const sidebar = document.querySelector('#library-sidebar');
      const toggle = document.querySelector<HTMLButtonElement>('[data-sidebar-toggle]');
      const close = sidebar?.querySelector<HTMLButtonElement>('[data-sidebar-close]');
      const backdrop = document.querySelector<HTMLButtonElement>('.sidebar-backdrop');
      return {
        sidebarId: sidebar?.id ?? null,
        toggleControls: toggle?.getAttribute('aria-controls') ?? null,
        drawerCloseExists: close instanceof HTMLButtonElement,
        backdropImmediatelyAfterShell: appShell?.nextElementSibling === backdrop,
        backdropIsCloseButton: backdrop instanceof HTMLButtonElement &&
          backdrop.matches('[data-sidebar-close][aria-hidden="true"][tabindex="-1"]'),
      };
    });
    assert.deepEqual(sidebarStructure, {
      sidebarId: 'library-sidebar',
      toggleControls: 'library-sidebar',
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
    const trigger = page.locator('[data-sidebar-toggle]');
    await page.waitForFunction(() =>
      document.querySelector<HTMLButtonElement>('[data-sidebar-toggle]')?.getAttribute('aria-label') === 'Open navigation',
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
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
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
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'menu');
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
    await page.locator('.sidebar-backdrop').click({ position: { x: 350, y: 420 } });
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'menu');
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
    const drawerClose = page.locator('.sidebar-drawer-close');
    await drawerClose.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.activeElement?.matches('.sidebar-drawer-close'));
    await drawerClose.click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'false');
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);
    assert.equal(await page.locator('html').evaluate((element) => element.hasAttribute('data-mobile-navigation-open')), false);

    await page.evaluate(() => {
      localStorage.setItem('local-design-library-sidebar', 'true');
      document.documentElement.dataset.sidebarCollapsed = 'true';
    });
    await trigger.click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForFunction(() =>
      document.querySelector('#app-shell')?.getAttribute('data-sidebar-open') === 'false' &&
      document.querySelector('.main-column')?.inert === false &&
      !document.documentElement.hasAttribute('data-mobile-navigation-open'),
    );
    assert.equal(await page.evaluate(() => localStorage.getItem('local-design-library-sidebar')), 'true');
    assert.equal(await page.locator('[data-sidebar-toggle]').getAttribute('aria-expanded'), 'false');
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
    const sidebarToggle = page.locator('[data-sidebar-toggle]');
    await sidebarToggle.click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
    await page.waitForFunction(() => document.activeElement?.closest('#library-sidebar') !== null);
    await page.keyboard.press('/');
    await page.waitForFunction(() =>
      document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'false' &&
      document.activeElement?.id === 'global-search',
    );
    assert.equal(await page.locator('.main-column').evaluate((element) => (element as HTMLElement).inert), false);
    assert.equal(await page.locator('html').evaluate((element) => element.hasAttribute('data-mobile-navigation-open')), false);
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

    const notifications = toolbar.getByRole('button', { name: 'Notifications' });
    assert.equal(await notifications.getAttribute('aria-controls'), 'notification-region');
    assert.equal(await notifications.getAttribute('aria-expanded'), 'false');
    await notifications.click();
    await page.waitForFunction(() =>
      document.querySelector('#notification-region')?.matches(':popover-open') === true &&
      document.querySelector('[data-notification-toggle]')?.getAttribute('aria-expanded') === 'true',
    );
    await notifications.click();
    await page.waitForFunction(() =>
      document.querySelector('#notification-region')?.matches(':popover-open') === false &&
      document.querySelector('[data-notification-toggle]')?.getAttribute('aria-expanded') === 'false',
    );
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
      const buttons = Array.from(document.querySelectorAll<HTMLElement>('.topbar .icon-button'));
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
        toggleIcon: document.querySelector('[data-sidebar-toggle] .material-symbols-outlined')?.textContent,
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
    assert.ok(expanded.headerButtons.length >= 4);
    assert.ok(expanded.headerButtons.every((button) =>
      button.width === 44 && button.height === 44 && button.radius === '10px',
    ), 'topbar icon actions share one 44px square shape');
    assert.equal(expanded.scrollbarWidth, 'thin');
    assert.equal(expanded.webkitScrollbarWidth, '3px', 'idle scrollbar is only 3px wide');
    assert.equal(expanded.toggleIcon, 'left_panel_close');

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

    await page.locator('[data-sidebar-toggle]').click();
    const collapsed = await page.evaluate(() => {
      const metrics = (selector: string) => {
        const element = document.querySelector(selector)!;
        const box = element.getBoundingClientRect();
        return { width: box.width, height: box.height, radius: getComputedStyle(element).borderRadius };
      };
      const iconLeft = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().left;
      return {
        expanded: document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded'),
        icon: document.querySelector('[data-sidebar-toggle] .material-symbols-outlined')?.textContent,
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
    for (const control of [collapsed.category, collapsed.project, collapsed.archived]) {
      assert.equal(control.width, 40);
      assert.equal(control.height, 40);
      assert.equal(control.radius, '10px');
    }
    assert.ok(collapsed.iconLefts.every((value) => value === collapsed.iconLefts[0]),
      'category, project and archived icons share one fixed left-aligned rail');
    assert.equal(collapsed.archiveChevron, 'none', 'archived chevron does not distort the collapsed tile');

    await page.locator('[data-sidebar-toggle]').click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
    assert.equal(await page.locator('[data-sidebar-toggle] .material-symbols-outlined').textContent(), 'left_panel_close');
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
  } finally {
    await browser.close();
  }
}

async function verifyGalleryFilterSubmission(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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

    await page.locator('.gallery-filter-trigger').click();
    await page.waitForFunction(() =>
      document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === true,
    );

    await form.locator('input[name="orientation"][value="landscape"]').check();
    await form.locator('input[name="ratio_min"]').fill('1.2');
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

    await form.locator('[data-gallery-color-swatch="#111827"]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-gallery-color-selection] input[name="color"]')?.value === '#111827',
    );
    assert.equal(await form.locator('input[name="color"]').count(), 1,
      'selecting a palette swatch adds its value to the submitted form');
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
    const expected = {
      q: 'runtime-smoke-image',
      category: 'Unsorted',
      sort: 'size',
      orientation: 'landscape',
      ratio_min: '1.2',
      ratio_max: '1.5',
      min_width: '16',
      max_width: '64',
      min_height: '12',
      max_height: '48',
      min_size_mb: '0',
      max_size_mb: '1',
      modified_from: '2000-01-01',
      modified_to: '2099-12-31',
      color_match: 'all',
      color_tolerance: '9.5',
    };
    for (const [name, value] of Object.entries(expected)) {
      assert.equal(params.get(name), value, `the submitted request preserves ${name}`);
    }
    assert.deepEqual(params.getAll('file_type'), ['raster']);
    assert.deepEqual(params.getAll('format'), ['PNG']);
    assert.deepEqual(params.getAll('source_id'), [sourceId]);
    assert.deepEqual(params.getAll('color'), ['#111827']);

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

    await page.locator('.gallery-filter-trigger').click();
    await page.waitForFunction(() =>
      document.querySelector('details.gallery-filter-disclosure--panel')?.matches(':open') === true,
    );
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
    assert.equal(await page.locator('.gallery-sort-form select[name="sort"]').inputValue(), 'size');
    assert.equal(await page.locator('.active-filters [aria-label="Remove search filter: runtime-smoke-image"]').count(), 1);
    assert.equal(await page.locator('.active-filters [aria-label="Remove category filter: Unsorted"]').count(), 1);
    assert.equal(
      await page.locator('.gallery-filter-disclosure--panel').evaluate((element) => (element as HTMLDetailsElement).open),
      false,
      'Reset returns the gallery to its collapsed Filters state',
    );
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

          await page.locator('.gallery-filter-trigger').click();
          await page.waitForFunction(() =>
            document.querySelector<HTMLDetailsElement>('.gallery-filter-disclosure--panel')?.open === true,
          );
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

          await page.locator('.gallery-filter-trigger').click();
          await page.waitForFunction(() =>
            document.querySelector('.gallery-filter-disclosure--panel')?.matches(':open') === true,
          );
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
    const [tabletSidebarBounds, tabletLayoutBounds] = await Promise.all([
      tabletPage.locator('#library-sidebar').boundingBox(),
      tabletPage.locator('.gallery-layout-control').boundingBox(),
    ]);
    assert.ok(tabletSidebarBounds && tabletLayoutBounds, 'the tablet gallery and sidebar are rendered');
    assert.ok(
      tabletLayoutBounds.x >= tabletSidebarBounds.x + tabletSidebarBounds.width - 1,
      `gallery toolbar should begin after the sidebar at 900px: ${JSON.stringify({ tabletSidebarBounds, tabletLayoutBounds })}`,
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

    const gridLayout = page.locator('[data-gallery-layout-option="grid"]');
    await gridLayout.waitFor({ state: 'visible' });
    await gridLayout.click();
    await page.waitForFunction(() => document.documentElement.dataset.galleryLayout === 'grid');
    assert.equal(await page.evaluate(() => localStorage.getItem('local-design-library-gallery-layout')), 'grid');
    const uniformGrid = await page.locator('#gallery-grid').evaluate((element) => {
      const tile = element.querySelector<HTMLElement>('.image-tile');
      return {
        autoRows: getComputedStyle(element).gridAutoRows,
        tileRowEnd: tile ? getComputedStyle(tile).gridRowEnd : null,
      };
    });
    assert.equal(uniformGrid.autoRows, 'auto', 'Grid uses natural uniform rows rather than masonry tracks');
    assert.equal(uniformGrid.tileRowEnd, 'auto', 'Grid cards do not retain masonry row spans');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.galleryLayout === 'grid');
    const masonryLayout = page.locator('[data-gallery-layout-option="masonry"]');
    await masonryLayout.waitFor({ state: 'visible' });
    await masonryLayout.click();
    await page.waitForFunction(() => document.documentElement.dataset.galleryLayout === 'masonry');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.documentElement.dataset.galleryLayout === 'masonry');

    const quickAdd = page.locator(`.image-tile[data-image-id="${imageId}"] [data-gallery-add-to-project]`);
    await quickAdd.waitFor({ state: 'visible' });
    await card.hover();
    await quickAdd.click();
    await page.waitForFunction((expectedImageId) => {
      const picker = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      return picker?.dataset.imageId === expectedImageId && picker.matches(':popover-open');
    }, imageId);
    const quickPickerToggle = page.locator('[data-inspector-project-picker-toggle]');
    assert.equal(await quickPickerToggle.getAttribute('aria-expanded'), 'true');
    await page.waitForFunction(() => {
      const searchInput = document.querySelector<HTMLElement>('[data-inspector-project-search]');
      return searchInput !== null && document.activeElement === searchInput;
    });
    await page.keyboard.press('Escape');
    await page.goto(`${baseUrl}/images/${imageId}`, { waitUntil: 'domcontentloaded' });

    const toggle = page.locator('[data-inspector-project-picker-toggle]');
    const search = page.locator('[data-inspector-project-search]');
    const row = page.locator('[data-inspector-project-option]').filter({ hasText: projectName });
    await toggle.waitFor({ state: 'visible' });
    assert.equal(await row.count(), 1, 'the inspector picker renders the active database project');
    const projectId = await row.getAttribute('data-project-id');
    assert.ok(projectId, 'the rendered project option exposes its database ID');

    const colorDot = row.locator('.inspector-project-picker-color');
    const name = row.locator('.inspector-project-picker-name');
    assert.equal(await colorDot.getAttribute('data-project-id'), projectId);
    assert.equal(await name.getAttribute('data-project-id'), projectId);
    await page.waitForFunction(() => {
      const dot = document.querySelector<HTMLElement>('[data-inspector-project-option] .inspector-project-picker-color');
      const label = document.querySelector<HTMLElement>('[data-inspector-project-option] .inspector-project-picker-name');
      return Boolean(dot && label &&
        getComputedStyle(dot).backgroundColor === 'rgb(255, 0, 170)' &&
        getComputedStyle(label).color === 'rgb(255, 0, 170)');
    });

    await toggle.click();
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('[data-inspector-project-picker]')?.matches(':popover-open') === true,
    );
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.waitForFunction(() => {
      const searchInput = document.querySelector<HTMLElement>('[data-inspector-project-search]');
      return searchInput !== null && document.activeElement === searchInput;
    });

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
    await page.waitForFunction(() =>
      document.querySelector<HTMLElement>('[data-inspector-project-option]')?.hidden === false,
    );

    const addAction = row.locator('[data-inspector-project-picker-action]');
    assert.equal(await addAction.getAttribute('data-project-action'), 'add');
    assert.equal(await addAction.getAttribute('aria-label'), `Add image to ${projectName}`);
    await addAction.click();
    await page.waitForFunction((expectedProjectId) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-picker-action]'))
        .find((candidate) => candidate.dataset.projectId === expectedProjectId);
      return button?.dataset.projectAction === 'remove';
    }, projectId);
    const removeAction = row.locator('[data-inspector-project-picker-action]');
    assert.equal(await removeAction.getAttribute('aria-label'), `Remove image from ${projectName}`);

    await removeAction.click();
    await page.waitForFunction((expectedProjectId) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-picker-action]'))
        .find((candidate) => candidate.dataset.projectId === expectedProjectId);
      return button?.dataset.projectAction === 'add';
    }, projectId);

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


async function verifyTimelineCaptureInteractions(baseUrl: string, pool: Pool, serverLogs: () => string): Promise<void> {
  const pageResponse = await fetch(`${baseUrl}/timeline`);
  const pageHtml = await pageResponse.text();
  assert.equal(pageResponse.status, 200, `Timeline returned HTTP ${pageResponse.status}.\\n${pageHtml}\\n${serverLogs()}`);
  assert.match(pageHtml, /class="sidebar-timeline-link[^"]*is-active/);
  assert.doesNotMatch(pageHtml, /class="category-link is-active/);
  assert.match(pageHtml, /Your Timeline starts here/);
  const normalDescriptionIds = pageHtml.match(/<input id="timeline-url"[^>]*aria-describedby="([^"]+)"/)?.[1]?.split(/\\s+/) ?? [];
  assert.deepEqual(normalDescriptionIds, ['timeline-url-help'], 'the valid URL field references its rendered help text');
  assert.match(pageHtml, /id="timeline-url-help"/);
  const csrf = pageHtml.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(csrf, 'Timeline exposes a CSRF token for add/remove actions');
  const rawCookie = pageResponse.headers.get('set-cookie') || '';
  const cookie = rawCookie
    .split(/, (?=[^;,]+=)/)
    .map((entry) => entry.split(';', 1)[0])
    .filter(Boolean)
    .join('; ');
  assert.ok(cookie, 'Timeline initializes the session cookie');

  const post = (url: string, data: Record<string, string>) => fetch(`${baseUrl}${url}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(data),
  });
  const missingCsrf = await post('/captures', { url: 'https://www.instagram.com/p/Abc_12345/' });
  assert.equal(missingCsrf.status, 400, 'capture creation requires a valid CSRF token');

  const invalid = await post('/captures', { _csrf: csrf, url: 'https://example.com/post/123' });
  assert.equal(invalid.status, 422);
  const invalidHtml = await invalid.text();
  assert.match(invalidHtml, /Enter a supported public Instagram, Threads or YouTube post link/);
  const invalidDescriptionIds = invalidHtml.match(/<input id="timeline-url"[^>]*aria-describedby="([^"]+)"/)?.[1]?.split(/\\s+/) ?? [];
  assert.deepEqual(invalidDescriptionIds, ['timeline-url-error'], 'the invalid URL field references only its rendered error');
  assert.match(invalidHtml, /id="timeline-url-error" role="alert"/);
  assert.match(invalidHtml, /aria-invalid="true"/);
  assert.doesNotMatch(invalidHtml, /id="timeline-url-help"/);

  const [beforeImages] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS count FROM images');
  const [beforeSources] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS count FROM sources');
  const saved = await post('/captures', { _csrf: csrf, url: 'https://www.instagram.com/p/Abc_12345/?igsh=first' });
  assert.equal(saved.status, 303);
  const duplicate = await post('/captures', { _csrf: csrf, url: 'https://instagram.com/p/Abc_12345/' });
  assert.equal(duplicate.status, 303);
  const sameIdOtherProvider = await post('/captures', { _csrf: csrf, url: 'https://threads.net/@folio.design/post/Abc_12345/' });
  assert.equal(sameIdOtherProvider.status, 303);
  const youtube = await post('/captures', { _csrf: csrf, url: 'https://youtu.be/dQw4w9WgXcQ?t=12' });
  assert.equal(youtube.status, 303);
  const [captures] = await pool.query<RowDataPacket[]>(
    'SELECT id, provider, canonical_id, canonical_url FROM captures ORDER BY id',
  );
  assert.equal(captures.length, 3, 'duplicate URLs collapse within a provider while provider identity remains isolated');
  assert.equal(captures[0].provider, 'instagram');
  assert.equal(captures[0].canonical_id, 'Abc_12345');
  assert.equal(captures[0].canonical_url, 'https://www.instagram.com/p/Abc_12345/');
  assert.equal(captures[1].provider, 'threads');
  assert.equal(captures[1].canonical_id, 'Abc_12345');
  assert.equal(captures[2].provider, 'youtube');
  const threadsId = String(captures[1].id);
  const youtubeId = String(captures[2].id);
  const invalidId = await post('/captures/not-an-id/remove', { _csrf: csrf });
  assert.equal(invalidId.status, 404);
  const removedYoutube = await post(`/captures/${youtubeId}/remove`, { _csrf: csrf });
  assert.equal(removedYoutube.status, 303);
  const removedThreads = await post(`/captures/${threadsId}/remove`, { _csrf: csrf });
  assert.equal(removedThreads.status, 303);
  const [remaining] = await pool.query<RowDataPacket[]>('SELECT provider, canonical_url FROM captures');
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].provider, 'instagram');
  const [afterImages] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS count FROM images');
  const [afterSources] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS count FROM sources');
  assert.equal(String(afterImages[0].count), String(beforeImages[0].count));
  assert.equal(String(afterSources[0].count), String(beforeSources[0].count));

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(`${baseUrl}/timeline`, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('.timeline-card').count(), 1);
    assert.equal(await page.locator('iframe').count(), 0, 'the link-only stage does not embed remote media');
    await page.locator('#timeline-url').fill('https://www.threads.net/@folio.design/post/1234567890123456789/');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.locator('.timeline-add-button').click(),
    ]);
    assert.equal(await page.locator('.timeline-card').count(), 2);
    assert.equal(await page.locator('.timeline-provider').filter({ hasText: 'Threads' }).count(), 1);
    const geometry = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      removeHeight: document.querySelector('.timeline-remove-button')?.getBoundingClientRect().height || 0,
    }));
    assert.ok(geometry.document <= geometry.viewport + 1, 'mobile Timeline must not overflow horizontally');
    assert.ok(geometry.removeHeight >= 44, 'Remove control meets the 44px touch target');

    await page.locator('.timeline-card').filter({ hasText: 'Threads' }).locator('.timeline-remove-button').click();
    const dialog = page.locator('#app-confirm-dialog');
    await dialog.waitFor({ state: 'visible' });
    assert.match(await dialog.locator('#app-confirm-message').textContent() || '', /does not affect the original post or your local image files/);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      dialog.locator('[data-confirm-submit]').click(),
    ]);
    assert.equal(await page.locator('.timeline-card').count(), 1);
    await page.locator('.timeline-card .timeline-remove-button').click();
    await dialog.waitFor({ state: 'visible' });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      dialog.locator('[data-confirm-submit]').click(),
    ]);
    assert.match(await page.locator('#timeline-empty-heading').textContent() || '', /Your Timeline starts here/);
    await page.setViewportSize({ width: 768, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  } finally {
    await browser.close();
  }
}

test('MariaDB runtime starts the app, indexes a source image, analyses its palette and imports SQLite transactionally', {
  skip: !runWithMariaDb,
  timeout: 240_000,
}, async () => {
  const host = process.env.DB_HOST || '127.0.0.1';
  const dbPort = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const admin = await createConnection({ host, port: dbPort, user, password });
  const databases = {
    server: databaseName('server'),
    import: databaseName('import'),
    rollback: databaseName('rollback'),
  };
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-runtime-smoke-'));
  let server: ReturnType<typeof spawnCaptured> | null = null;
  const pools: Pool[] = [];

  try {
    for (const name of Object.values(databases)) {
      await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    }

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
      env: childEnvironment(databases.server, {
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
    await verifyWorkspaceToolbar(baseUrl);
    await verifyDesktopShell(baseUrl);

    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
    const runtimePool = createPool({ host, port: dbPort, user, password, database: databases.server, supportBigNumbers: true, bigNumberStrings: true });
    pools.push(runtimePool);
    const indexedImage = await waitForIndexedPalette(runtimePool, imageName);
    assert.ok(Number(indexedImage.id) > 0);
    await verifyTimelineCaptureInteractions(baseUrl, runtimePool, () => server?.errors() + server?.output() || 'Server logs unavailable.');
    const projectName = 'Folio runtime smoke picker project';
    await runtimePool.execute(
      'INSERT INTO projects (name, color) VALUES (?, ?)',
      [projectName, '#ff00aa'],
    );
    await verifyInspectorProjectPickerInteractions(baseUrl, indexedImage.id, projectName);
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

    server = spawnCaptured(process.execPath, ['server.ts'], {
      cwd: projectRoot,
      env: childEnvironment(databases.server, {
        NODE_ENV: 'development',
        PORT: '0',
        LIBRARY_ROOT: sourceRoot,
        APP_DATA_DIR: appData,
        OPEN_BROWSER: 'false',
        AUTH_REQUIRED: 'true',
      }),
    });
    const authenticatedPort = await waitForListeningPort(server.child, () => server?.output() + server?.errors());
    const authenticatedBaseUrl = `http://127.0.0.1:${authenticatedPort}`;
    const healthResponse = await fetch(`${authenticatedBaseUrl}/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal(await healthResponse.text(), 'ok');
    assert.equal(healthResponse.headers.get('cache-control'), 'no-store');

    const protectedHome = await fetch(authenticatedBaseUrl + '/', { redirect: 'manual' });
    assert.equal(protectedHome.status, 302);
    assert.equal(protectedHome.headers.get('location'), '/login');

    server.child.kill('SIGTERM');
    const authenticatedStopped = await waitForExit(server.child, 15_000);
    assert.equal(authenticatedStopped.code, 0, server.errors() + server.output());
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
      childEnvironment(databases.server, { NODE_ENV: 'development', SCAN_BATCH_SIZE: '25' }),
    );
    assert.equal(cancellationResult.code, 0, cancellationResult.stderr + cancellationResult.stdout);
    assert.match(cancellationResult.stdout, /INTERRUPTED_SCAN=.*"queued":25/);
    assert.match(cancellationResult.stdout, /RESUMED_SCAN=.*"imageCount":50/);

    const importSqlite = path.join(temporaryRoot, 'legacy-catalog.sqlite');
    createSqliteCatalog(importSqlite, [{ id: 1, path: sourceRoot, visible: 1 }], [{
      id: 42,
      sourceId: 1,
      relativePath: 'legacy-image.png',
      fileName: 'legacy-image.png',
      sizeBytes: 4096,
      modifiedNs: 1_730_000_000_123_456_789n,
    }]);
    const importDigest = createHash('sha256').update(await fs.readFile(importSqlite)).digest('hex');
    const imported = await runCommand(process.execPath, ['scripts/import-sqlite.ts', importSqlite], childEnvironment(databases.import));
    assert.equal(imported.code, 0, imported.stderr + imported.stdout);
    assert.match(imported.stdout, /The SQLite file was opened read-only/);
    assert.equal(createHash('sha256').update(await fs.readFile(importSqlite)).digest('hex'), importDigest);

    const importedPool = createPool({ host, port: dbPort, user, password, database: databases.import, supportBigNumbers: true, bigNumberStrings: true });
    pools.push(importedPool);
    const [importedRows] = await importedPool.execute<ImportImageRow[]>(
      'SELECT id, file_name, size_bytes, modified_ns FROM images WHERE id = 42',
    );
    assert.equal(importedRows.length, 1);
    assert.equal(importedRows[0].file_name, 'legacy-image.png');
    assert.equal(importedRows[0].size_bytes, '4096');
    assert.equal(importedRows[0].modified_ns, '1730000000123456789');

    const rollbackSqlite = path.join(temporaryRoot, 'rollback-catalog.sqlite');
    createSqliteCatalog(rollbackSqlite, [
      { id: 1, path: 'duplicate-source-path', visible: 1 },
      { id: 2, path: 'duplicate-source-path', visible: 1 },
    ]);
    const rolledBack = await runCommand(
      process.execPath,
      ['scripts/import-sqlite.ts', rollbackSqlite],
      childEnvironment(databases.rollback),
    );
    assert.equal(rolledBack.code, 1, rolledBack.stdout + rolledBack.stderr);
    const rollbackPool = createPool({
      host, port: dbPort, user, password, database: databases.rollback,
      supportBigNumbers: true, bigNumberStrings: true,
    });
    pools.push(rollbackPool);
    const [remainingSources] = await rollbackPool.query<Array<RowDataPacket & { count: string }>>(
      'SELECT COUNT(*) AS count FROM sources',
    );
    assert.equal(remainingSources[0].count, '0');
  } finally {
    if (server && server.child.exitCode === null && server.child.signalCode === null) {
      server.child.kill('SIGTERM');
      await waitForExit(server.child).catch(() => server?.child.kill('SIGKILL'));
    }
    await Promise.all(pools.map((pool) => pool.end().catch(() => {})));
    await fs.rm(temporaryRoot, { recursive: true, force: true }).catch(() => {});
    for (const name of Object.values(databases)) {
      await admin.query(`DROP DATABASE IF EXISTS \`${name}\``).catch(() => {});
    }
    await admin.end();
  }
});
