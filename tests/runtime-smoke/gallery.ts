import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import {
  assertPopoverOriginMatchesAnchor,
  armGalleryFilterTransformEnd,
  waitForGalleryFilterTransformEnd,
  waitForGalleryFilterMotionPhaseEnd,
  assertGalleryFilterMotionDuration,
  type GalleryFilterMotionAuditEvent,
} from './shared.ts';

export async function verifyMobileSidebarInteractions(baseUrl: string): Promise<void> {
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


export async function verifyGlobalSearchShortcuts(baseUrl: string): Promise<void> {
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


export async function verifySearchSubmitButtonContract(baseUrl: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });

    const searchForm = page.locator('form.search-form');
    const searchButton = page.locator('wa-button.search-submit');
    await searchButton.waitFor({ state: 'visible' });
    assert.equal(await searchButton.count(), 1, 'the React Search-submit island mounts one Web Awesome Button host');
    assert.equal(await page.getByRole('button', { name: 'Search', exact: true }).count(), 1,
      'the Web Awesome shadow button remains exposed as one accessible Search action');

    const contract = await searchButton.evaluate((element) => {
      const form = element.closest<HTMLFormElement>('form.search-form');
      return {
        tagName: element.localName,
        type: (element as HTMLElement & { type?: string }).type || '',
        accessibleName: element.getAttribute('aria-label'),
        formOwned: Boolean(form),
        formMethod: form?.method.toLowerCase() || '',
        hxGet: form?.getAttribute('hx-get') || '',
        hxTarget: form?.getAttribute('hx-target') || '',
        hxPushUrl: form?.getAttribute('hx-push-url') || '',
        widget: element.closest('[data-shadcn-widget]')?.getAttribute('data-shadcn-widget') || '',
        variant: element.getAttribute('variant') || '',
        appearance: element.getAttribute('appearance') || '',
        size: element.getAttribute('size') || '',
      };
    });
    assert.deepEqual(contract, {
      tagName: 'wa-button',
      type: 'submit',
      accessibleName: 'Search',
      formOwned: true,
      formMethod: 'get',
      hxGet: '/gallery',
      hxTarget: '#content-region',
      hxPushUrl: 'false',
      widget: 'search-submit',
      variant: 'neutral',
      appearance: 'plain',
      size: 'small',
    }, 'the React adapter preserves the named-submit contract and existing owning form');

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

    const readThemeButtonMetrics = () => searchButton.evaluate((element) => {
      const part = element.shadowRoot?.querySelector<HTMLElement>('[part~="button"]');
      const rootStyle = getComputedStyle(document.documentElement);
      const partStyle = part ? getComputedStyle(part) : null;
      return {
        rootInk: rootStyle.getPropertyValue("--ink").trim(),
        rootSurface: rootStyle.getPropertyValue("--surface").trim(),
        partBackground: partStyle?.backgroundColor ?? null,
        partColor: partStyle?.color ?? null,
      };
    });
    const lightThemeMetrics = await readThemeButtonMetrics();
    assert.ok(lightThemeMetrics.partBackground, "the registered Web Awesome Button exposes its documented button part");
    assert.ok(lightThemeMetrics.partColor, "the Web Awesome button part has a computed foreground color");
    assert.equal(lightThemeMetrics.partBackground, "rgb(40, 42, 48)",
      "the light Search button uses Folio's light ink token as its background");
    assert.equal(lightThemeMetrics.partColor, "rgb(255, 255, 255)",
      "the light Search button uses Folio's light surface token as its foreground");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("html").evaluate((element) => element.setAttribute("data-theme", "dark"));
    const darkThemeMetrics = await readThemeButtonMetrics();
    assert.notEqual(darkThemeMetrics.rootInk, lightThemeMetrics.rootInk,
      "the root ink token changes with Folio's dark appearance");
    assert.notEqual(darkThemeMetrics.rootSurface, lightThemeMetrics.rootSurface,
      "the root surface token changes with Folio's dark appearance");
    assert.equal(darkThemeMetrics.partBackground, "rgb(247, 248, 248)",
      "the dark Search button uses Folio's dark ink token as its background");
    assert.equal(darkThemeMetrics.partColor, "rgb(15, 16, 17)",
      "the dark Search button uses Folio's dark surface token as its foreground");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedMotionDuration = await searchButton.evaluate((element) => {
      const button = element.shadowRoot?.querySelector<HTMLElement>('[part~="button"]');
      return button ? getComputedStyle(button).transitionDuration : null;
    });
    assert.ok(reducedMotionDuration, "the Web Awesome button part exposes computed motion styles");
    assert.ok(reducedMotionDuration.split(",").every((duration) => {
      const value = Number.parseFloat(duration);
      return !Number.isFinite(value) || value <= 0.0001 || (duration.trim().endsWith("ms") && value <= 0.01);
    }), "the Search-submit adapter respects the reduced-motion policy");

    await page.evaluate(() => { document.documentElement.style.zoom = "2"; });
    const zoomedBounds = await searchButton.evaluate((element) => {
      const button = element.shadowRoot?.querySelector<HTMLElement>('[part~="button"]');
      if (!button) return null;
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, viewport: window.innerWidth };
    });
    assert.ok(zoomedBounds, "the Web Awesome button part remains measurable at 200% zoom");
    assert.ok(zoomedBounds.width > 0 && zoomedBounds.left >= -1 && zoomedBounds.right <= zoomedBounds.viewport + 1,
      "the Search-submit remains visible within the viewport at 200% zoom");

    const touchContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      const touchPage = await touchContext.newPage();
      await touchPage.goto(baseUrl + "/", { waitUntil: "domcontentloaded" });
      const touchSearchButton = touchPage.locator("wa-button.search-submit");
      await touchSearchButton.waitFor({ state: "visible" });
      assert.equal(await touchPage.getByRole("button", { name: "Search", exact: true }).count(), 1,
        "the touch Search-submit remains one accessible action");
      const touchHeight = await touchSearchButton.evaluate((element) => {
        const button = element.shadowRoot?.querySelector<HTMLElement>('[part~="button"]');
        return button ? button.getBoundingClientRect().height : null;
      });
      assert.ok(typeof touchHeight === "number" && touchHeight >= 44,
        "the Search-submit adapter exposes a 44px coarse-pointer touch target");
    } finally {
      await touchContext.close();
    }
  } finally {
    await browser.close();
  }
}


export async function verifyWorkspaceToolbar(baseUrl: string): Promise<void> {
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


export async function verifyAccountMenuInteractions(baseUrl: string): Promise<void> {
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


export async function verifyDesktopShell(baseUrl: string): Promise<void> {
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

export async function verifyDensityControlInteractions(baseUrl: string): Promise<void> {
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

export async function verifyGalleryFilterSubmission(baseUrl: string): Promise<void> {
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
