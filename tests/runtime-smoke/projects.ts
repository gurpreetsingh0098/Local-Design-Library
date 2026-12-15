import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { assertConfirmationPulse, assertPopoverOriginMatchesAnchor } from './shared.ts';

export async function verifyProjectPinLayoutAnimation(baseUrl: string, routeProjectId: string): Promise<void> {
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

    const touchPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await touchPage.goto(baseUrl + "/projects/" + routeProjectId, { waitUntil: "load" });
    const touchMode = await touchPage.evaluate(() => ({
      coarse: window.matchMedia("(pointer: coarse)").matches,
      noHover: window.matchMedia("(hover: none)").matches,
    }));
    assert.ok(touchMode.coarse || touchMode.noHover,
      "the mobile browser context activates coarse-pointer project styles: " + JSON.stringify(touchMode));
    const mobileToggle = touchPage.locator(".sidebar-mobile-toggle");
    await mobileToggle.click();
    await touchPage.waitForFunction(() =>
      document.querySelector<HTMLButtonElement>(".sidebar-mobile-toggle")?.getAttribute("aria-expanded") === "true",
    );
    const touchRow = touchPage.locator(
      '#project-sidebar-list .sidebar-project-row[data-project-id="' + routeProjectId + '"]',
    );
    await touchRow.waitFor({ state: "visible" });
    const touchMetrics = await touchPage.evaluate((projectId) => {
      const bounds = (element: Element | null) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      const row = document.querySelector<HTMLElement>(
        '#project-sidebar-list .sidebar-project-row[data-project-id="' + projectId + '"]',
      );
      const heading = document.querySelector<HTMLElement>(".sidebar-projects-heading");
      const toggle = heading?.querySelector<HTMLButtonElement>(".sidebar-project-toggle");
      const create = heading?.querySelector<HTMLButtonElement>(".sidebar-project-add");
      const pin = row?.querySelector<HTMLButtonElement>(".sidebar-project-pin");
      const menu = row?.querySelector<HTMLElement>(".project-actions-menu");
      const menuTrigger = menu?.querySelector<HTMLButtonElement>(".project-action-trigger");
      const link = row?.querySelector<HTMLElement>(".sidebar-project-link");
      const list = row?.closest<HTMLElement>(".sidebar-project-list");
      const detailTrigger = document.querySelector<HTMLButtonElement>(
        ".project-detail-actions .project-action-trigger",
      );
      return {
        sidebarOverflow: (document.querySelector<HTMLElement>(".sidebar")?.scrollWidth ?? 0) <=
          (document.querySelector<HTMLElement>(".sidebar")?.clientWidth ?? 0) + 1,
        heading: bounds(heading),
        toggle: bounds(toggle ?? null),
        create: bounds(create ?? null),
        listRowGap: list ? getComputedStyle(list).rowGap : null,
        row: bounds(row ?? null),
        link: bounds(link ?? null),
        pin: bounds(pin ?? null),
        menu: bounds(menu ?? null),
        menuTrigger: bounds(menuTrigger ?? null),
        detailTrigger: bounds(detailTrigger ?? null),
      };
    }, routeProjectId);
    assert.equal(touchMetrics.heading?.height, 28,
      "the Projects heading keeps its 28px footprint on coarse pointers: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.toggle && touchMetrics.toggle.width >= 44 && touchMetrics.toggle.height >= 44,
      "the Projects disclosure button meets the 44px touch target: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.create && touchMetrics.create.width >= 44 && touchMetrics.create.height >= 44,
      "the Create project button meets the 44px touch target: " + JSON.stringify(touchMetrics));
    assert.equal(touchMetrics.row?.height, 40,
      "project navigation rows retain their 40px height on coarse pointers: " + JSON.stringify(touchMetrics));
    assert.equal(touchMetrics.listRowGap, "6px",
      "touch targets have enough separation between compact project rows: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.pin && touchMetrics.pin.width >= 44 && touchMetrics.pin.height >= 44,
      "the project Pin button meets the 44px touch target: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.menuTrigger && touchMetrics.menuTrigger.width >= 44 && touchMetrics.menuTrigger.height >= 44,
      "the sidebar More options button meets the 44px touch target: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.detailTrigger && touchMetrics.detailTrigger.width >= 44 && touchMetrics.detailTrigger.height >= 44,
      "the project detail More options button meets the 44px touch target: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.link && touchMetrics.pin &&
      touchMetrics.link.right <= touchMetrics.pin.left + 1 &&
      touchMetrics.pin.right <= (touchMetrics.menu?.left ?? Number.POSITIVE_INFINITY) + 1,
      "the 44px project actions remain adjacent without horizontal overlap: " + JSON.stringify(touchMetrics));
    assert.ok(touchMetrics.sidebarOverflow,
      "expanded project touch controls do not create horizontal sidebar overflow: " + JSON.stringify(touchMetrics));
  } finally {
    await browser.close();
  }
}


export async function verifyProjectRowIdentity(baseUrl: string, projectId: string, projectName: string): Promise<void> {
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
      if (!activeRow) return false;
      const expected = document.createElement('span');
      expected.style.backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--sidebar-active').trim();
      document.body.append(expected);
      const expectedColor = getComputedStyle(expected).backgroundColor;
      expected.remove();
      return getComputedStyle(activeRow).backgroundColor === expectedColor;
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
      const tokenColor = (property: 'background-color' | 'color', token: string) => {
        const probe = document.createElement('span');
        probe.style.setProperty(property, `var(${token})`);
        document.body.append(probe);
        const computed = getComputedStyle(probe);
        const value = property === 'background-color' ? computed.backgroundColor : computed.color;
        probe.remove();
        return value;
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
        activeTokenColor: tokenColor('background-color', '--sidebar-active'),
        linkBackground: link ? getComputedStyle(link).backgroundColor : '',
        pinBackground: pin ? getComputedStyle(pin).backgroundColor : '',
        menuBackground: menu ? getComputedStyle(menu).backgroundColor : '',
        titleColor: title ? getComputedStyle(title).color : '',
        inkTokenColor: tokenColor('color', '--ink'),
        markerColor: marker ? getComputedStyle(marker).backgroundColor : '',
        titleText: title?.textContent?.trim() || '',
      };
    });
    assert.equal(light.selected, 'page');
    assert.equal(light.rowBackground, light.activeTokenColor, JSON.stringify(light));
    assert.equal(light.linkBackground, 'rgba(0, 0, 0, 0)', JSON.stringify(light));
    assert.equal(light.pinBackground, 'rgba(0, 0, 0, 0)', JSON.stringify(light));
    assert.equal(light.menuBackground, 'rgba(0, 0, 0, 0)', JSON.stringify(light));
    assert.equal(light.titleColor, light.inkTokenColor, JSON.stringify(light));
    assert.equal(light.markerColor, 'rgb(255, 0, 170)', JSON.stringify(light));
    assert.equal(light.titleText, projectName);
    assert.ok(light.row && light.sidebar && light.link && light.pin && light.menu);
    assert.ok(light.row.left >= light.sidebar.left - 1 && light.row.right <= light.sidebar.right + 1,
      'selected background stays within the sidebar row surface: ' + JSON.stringify(light));
    assert.ok(light.row.right >= Math.max(light.link.right, light.pin.right, light.menu.right) - 1,
      'row surface extends behind link, pin and More options: ' + JSON.stringify(light));

    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.waitForFunction(() => {
      const tokenColor = (property: 'background-color' | 'color', token: string) => {
        const probe = document.createElement('span');
        probe.style.setProperty(property, `var(${token})`);
        document.body.append(probe);
        const computed = getComputedStyle(probe);
        const value = property === 'background-color' ? computed.backgroundColor : computed.color;
        probe.remove();
        return value;
      };
      const activeRow = document.querySelector<HTMLElement>('.sidebar-project-row.is-active');
      const title = document.querySelector<HTMLElement>('.project-title-name');
      return Boolean(activeRow && title &&
        getComputedStyle(activeRow).backgroundColor === tokenColor('background-color', '--sidebar-active') &&
        getComputedStyle(title).color === tokenColor('color', '--ink'));
    });
    const dark = await row.evaluate(() => {
      const tokenColor = (property: 'background-color' | 'color', token: string) => {
        const probe = document.createElement('span');
        probe.style.setProperty(property, `var(${token})`);
        document.body.append(probe);
        const computed = getComputedStyle(probe);
        const value = property === 'background-color' ? computed.backgroundColor : computed.color;
        probe.remove();
        return value;
      };
      return {
        rowBackground: getComputedStyle(document.querySelector('.sidebar-project-row.is-active')!).backgroundColor,
        activeTokenColor: tokenColor('background-color', '--sidebar-active'),
        titleColor: getComputedStyle(document.querySelector('.project-title-name')!).color,
        inkTokenColor: tokenColor('color', '--ink'),
        markerColor: getComputedStyle(document.querySelector('.project-color-marker--detail')!).backgroundColor,
      };
    });
    assert.equal(dark.rowBackground, dark.activeTokenColor, JSON.stringify(dark));
    assert.equal(dark.titleColor, dark.inkTokenColor, JSON.stringify(dark));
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
    const collapsed = await row.evaluate((element) => {
      const projectDestination = document.querySelector<HTMLElement>('.sidebar-rail-link[data-sidebar-rail-link="projects"]');
      const destinationBox = projectDestination?.getBoundingClientRect();
      return {
        rowWidth: element.getBoundingClientRect().width,
        sidebarWidth: document.querySelector<HTMLElement>('.sidebar')!.getBoundingClientRect().width,
        markerDisplay: getComputedStyle(element.querySelector('.project-color-marker--sidebar')!).display,
        contextDisplay: getComputedStyle(document.querySelector('.sidebar-context')!).display,
        railDisplay: getComputedStyle(document.querySelector('.sidebar-rail-nav')!).display,
        projectDestinationWidth: destinationBox?.width ?? 0,
        projectDestinationHeight: destinationBox?.height ?? 0,
      };
    });
    assert.equal(collapsed.sidebarWidth, 86, JSON.stringify(collapsed));
    assert.equal(collapsed.rowWidth, 0, 'contextual project rows are hidden when the secondary panel is collapsed: ' + JSON.stringify(collapsed));
    assert.equal(collapsed.contextDisplay, 'none', JSON.stringify(collapsed));
    assert.equal(collapsed.markerDisplay, 'none', JSON.stringify(collapsed));
    assert.equal(collapsed.railDisplay, 'flex', JSON.stringify(collapsed));
    assert.equal(collapsed.projectDestinationWidth, 44, JSON.stringify(collapsed));
    assert.equal(collapsed.projectDestinationHeight, 44, JSON.stringify(collapsed));
  } finally {
    await browser.close();
  }
}
