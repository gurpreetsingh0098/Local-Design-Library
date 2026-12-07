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
        const target = document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`);
        return target?.dataset.imageRevealState === "revealing" && getComputedStyle(target).animationPlayState === "paused";
      }, imageId, { timeout: 8000 });
    } catch (error) {
      const diagnostic = await image.evaluate((element) => {
        const target = element as HTMLImageElement;
        const style = getComputedStyle(target);
        const bounds = target.getBoundingClientRect();
        return {
          state: target.dataset.imageRevealState ?? null,
          complete: target.complete,
          naturalWidth: target.naturalWidth,
          naturalHeight: target.naturalHeight,
          currentSrc: target.currentSrc,
          opacity: style.opacity,
          filter: style.filter,
          animationName: style.animationName,
          animationPlayState: style.animationPlayState,
          reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
          top: bounds.top,
          bottom: bounds.bottom,
          viewportHeight: window.innerHeight,
          matchingImages: document.querySelectorAll(`img[data-image-reveal-id="${target.dataset.imageRevealId}"]`).length,
        };
      });
      assert.fail(`Thumbnail reveal did not start: ${JSON.stringify(diagnostic)}; ${String(error)}`);
    }
    const revealFrame = await image.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        name: style.animationName,
        duration: style.animationDuration,
        delay: style.animationDelay,
        playState: style.animationPlayState,
        filter: style.filter,
        transform: style.transform,
      };
    });
    assert.equal(revealFrame.name, "thumbnail-image-reveal");
    assert.ok(Number.parseFloat(revealFrame.duration) >= 300,
      "thumbnail reveal uses the measured 320ms image-ready transition");
    assert.ok(Number.parseFloat(revealFrame.delay) >= 0 && Number.parseFloat(revealFrame.delay) <= 120,
      "thumbnail stagger is bounded to 120ms per visual row");
    assert.equal(revealFrame.playState, "paused", "the test inspects the in-progress keyframe before allowing completion");
    assert.match(revealFrame.filter, /blur\(4px\)/);
    assert.notEqual(revealFrame.transform, "none");
    await page.evaluate(() => {
      const testWindow = window as Window & { __folioRevealTestStyle?: CSSStyleSheet };
      const testStyle = testWindow.__folioRevealTestStyle;
      if (testStyle) document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== testStyle);
      delete testWindow.__folioRevealTestStyle;
    });
    await page.waitForFunction((id) =>
      document.querySelector<HTMLImageElement>(`img[data-image-reveal-id="${id}"]`)?.dataset.imageRevealState === "shown",
    imageId);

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
    assert.equal(unsupported.state, undefined, "unsupported observers never opt thumbnails into the hidden state");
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
    assert.equal(noJs.state, undefined);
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
        await page.waitForFunction((selector) => {
          const target = document.querySelector<HTMLImageElement>(selector);
          return target?.dataset.imageRevealState === 'shown' || target?.dataset.imageRevealState === 'fallback';
        }, surface.selector);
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
    await verifyWorkspaceToolbar(baseUrl);
    await verifyDesktopShell(baseUrl);

    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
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
