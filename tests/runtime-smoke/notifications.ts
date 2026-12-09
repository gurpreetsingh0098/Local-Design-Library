import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright';
import { assertConfirmationPulse } from './shared.ts';

export async function verifyScanNotificationInteractions(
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

export async function verifySourceActionConfirmationPulse(baseUrl: string, sourcePath: string): Promise<void> {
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
