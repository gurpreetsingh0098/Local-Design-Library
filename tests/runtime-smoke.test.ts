import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createConnection, createPool } from 'mysql2/promise';
import type { ChildProcess } from 'node:child_process';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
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


async function verifyScanNotificationInteractions(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

    const notifications = page.locator('#notification-region');
    const history = page.locator('[data-notification-list]');
    const toastStack = page.locator('#notification-toast-stack');
    await page.waitForFunction(() => document.querySelector('#notification-region')?.dataset.open === 'false');
    assert.equal(await history.locator('.notification-entry').count(), 0);

    await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('#content-region');
      if (!content) throw new Error('The live gallery content region is missing.');
      content.dataset.indexing = 'true';
      const source = document.createElement('article');
      source.hidden = true;
      source.className = 'notification-entry notification-source notification--progress';
      source.dataset.notificationSource = '';
      source.dataset.scanProgress = '';
      source.dataset.notificationLevel = 'progress';
      source.dataset.notificationProgressDeterminate = 'false';
      source.innerHTML = '<div class="notification-copy"><p class="notification-message">Scanning your visible folders.</p><progress data-notification-progress max="100"></progress><span data-notification-progress-label>Finding visible folders</span><time data-notification-age></time></div>';
      content.append(source);
      document.body.dispatchEvent(new CustomEvent('htmx:afterSwap', { bubbles: true, detail: { target: content } }));
    });
    await page.waitForFunction(() => document.querySelector('[data-notification-list] .notification-entry')?.dataset.notificationLevel === 'progress');
    const progressEntry = history.locator('.notification-entry').first();
    const notificationId = await progressEntry.getAttribute('data-notification-id');
    assert.ok(notificationId?.startsWith('scan-progress:'));

    await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('#content-region');
      if (!content) throw new Error('The live gallery content region is missing.');
      // The notification publisher moves the first progress source into notification history.
      // A later scan update arrives as a fresh source in the swapped content region.
      const source = document.createElement('article');
      source.hidden = true;
      source.className = 'notification-entry notification-source notification--progress';
      source.dataset.notificationSource = '';
      source.dataset.scanProgress = '';
      source.dataset.notificationLevel = 'progress';
      source.dataset.notificationProgressDeterminate = 'true';
      source.dataset.notificationProgressValue = '37';
      source.innerHTML = '<div class="notification-copy"><p class="notification-message">Scanning your visible folders.</p><progress data-notification-progress max="100"></progress><span data-notification-progress-label>37 of 100 images</span><time data-notification-age></time></div>';
      content.append(source);
      document.body.dispatchEvent(new CustomEvent('htmx:afterSwap', { bubbles: true, detail: { target: content } }));
    });
    await page.waitForFunction(() => {
      const item = document.querySelector<HTMLElement>('[data-notification-list] .notification-entry');
      return item?.querySelector('progress')?.getAttribute('value') === '37';
    });
    assert.equal(await progressEntry.locator('[data-notification-progress]').getAttribute('aria-valuetext'), '37 of 100 images');

    const toast = toastStack.locator('[data-notification-toast]').first();
    await toast.waitFor({ state: 'visible' });
    assert.equal(await toast.getAttribute('data-notification-id'), notificationId);
    assert.equal(await toast.locator('[data-notification-progress]').getAttribute('value'), '37');
    assert.equal(await toast.locator('[data-notification-progress-label]').textContent(), '37 of 100 images');

    await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('#content-region');
      if (!content) throw new Error('The live gallery content region is missing.');
      const progressSource = content.querySelector<HTMLElement>('[data-scan-progress]');
      progressSource?.remove();
      content.dataset.indexing = 'false';
      const completed = document.createElement('article');
      completed.className = 'notification-entry notification-source notification--success';
      completed.dataset.notificationSource = '';
      completed.dataset.notificationId = 'scan:browser-complete';
      completed.dataset.notificationLevel = 'success';
      completed.dataset.notificationOrigin = 'scan';
      completed.innerHTML = '<div class="notification-copy"><p class="notification-message">Folder scan complete.</p><time data-notification-age></time></div>';
      content.append(completed);
      document.body.dispatchEvent(new CustomEvent('htmx:afterSwap', { bubbles: true, detail: { target: content } }));
    });
    await page.waitForFunction(() => {
      const entry = document.querySelector('[data-notification-list] .notification-entry');
      return entry?.getAttribute('data-notification-id') === 'scan:browser-complete' &&
        entry.getAttribute('data-notification-level') === 'success';
    });
    await page.waitForFunction(() => document.querySelectorAll('#notification-toast-stack [data-notification-toast]').length === 1);
    assert.equal(await toastStack.locator('[data-notification-toast]').first().getAttribute('data-notification-id'), 'scan:browser-complete');
    assert.equal(await toastStack.locator('.notification-message').first().textContent(), 'Folder scan complete.');
    assert.equal(await notifications.getAttribute('data-open'), 'false');
  } finally {
    await browser.close();
  }
}


async function verifyMobileSidebarInteractions(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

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

    await trigger.click();
    await page.waitForFunction(() => document.querySelector('[data-sidebar-toggle]')?.getAttribute('aria-expanded') === 'true');
    assert.equal(await trigger.locator('.material-symbols-outlined').textContent(), 'close');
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
    assert.equal(expanded.sidebar, 'rgb(236, 235, 229)');
    assert.equal(expanded.sidebarText, 'rgb(29, 36, 48)');
    assert.equal(expanded.brand.height, 70);
    assert.equal(expanded.topbar.height, 70);
    assert.equal(expanded.brand.y, expanded.topbar.y);
    assert.ok(expanded.logo.height > 0 && expanded.logo.height <= 54);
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
        previewControls: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).backgroundColor,
        previewControlText: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).color,
      };
    });
    assert.deepEqual(light, {
      dialog: 'rgb(255, 254, 252)',
      header: 'rgb(255, 254, 252)',
      heading: 'rgb(29, 36, 48)',
      details: 'rgb(255, 254, 252)',
      detailText: 'rgb(56, 67, 82)',
      projectActions: 'rgb(255, 255, 255)',
      category: 'rgb(232, 237, 255)',
      sidebar: 'rgb(236, 235, 229)',
      sidebarText: 'rgb(29, 36, 48)',
      previewShell: 'rgb(232, 234, 238)',
      preview: 'rgb(232, 234, 238)',
      previewControls: 'rgb(255, 255, 255)',
      previewControlText: 'rgb(29, 36, 48)',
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
        previewControls: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).backgroundColor,
        previewControlText: getComputedStyle(document.querySelector('.inspector-zoom-controls')!).color,
      };
    });
    assert.deepEqual(dark, {
      dialog: 'rgb(25, 31, 41)',
      header: 'rgb(25, 31, 41)',
      heading: 'rgb(242, 244, 247)',
      details: 'rgb(25, 31, 41)',
      detailText: 'rgb(216, 222, 231)',
      projectActions: 'rgb(32, 40, 54)',
      category: 'rgb(32, 43, 70)',
      sidebar: 'rgb(12, 17, 25)',
      sidebarText: 'rgb(244, 246, 250)',
      previewShell: 'rgb(9, 13, 19)',
      preview: 'rgb(9, 13, 19)',
      previewControls: 'rgb(32, 40, 54)',
      previewControlText: 'rgb(242, 244, 247)',
    });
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
    await verifyMobileSidebarInteractions(baseUrl);
    await verifyDesktopShell(baseUrl);
    await verifyScanNotificationInteractions(baseUrl);

    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
    const runtimePool = createPool({ host, port: dbPort, user, password, database: databases.server, supportBigNumbers: true, bigNumberStrings: true });
    pools.push(runtimePool);
    const indexedImage = await waitForIndexedPalette(runtimePool, imageName);
    assert.ok(Number(indexedImage.id) > 0);
    await verifyInspectorThemeColors(baseUrl, indexedImage.id);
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
