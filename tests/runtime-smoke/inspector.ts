import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { delay } from './shared.ts';
import {
  assertConfirmationPulse,
  armGalleryFilterTransformEnd,
  waitForGalleryFilterTransformEnd,
} from './shared.ts';

function durationMilliseconds(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? "");
  return value?.trim().endsWith("ms") ? parsed : parsed * 1000;
}

export async function verifyInspectorDialogFadeTransition(baseUrl: string, imageId: string): Promise<void> {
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
    await page.evaluate(() => {
      const root = document.documentElement;
      const dialog = document.querySelector<HTMLDialogElement>("#inspector");
      root.dataset.inspectorViewTransitionCount = "0";
      const record = (event: Event) => {
        const transition = event as TransitionEvent;
        if (transition.target !== dialog || transition.propertyName !== "opacity") return;
        const events = JSON.parse(root.dataset.inspectorFadeEvents || "[]") as Array<{
          type: string; pseudoElement: string; propertyName: string;
        }>;
        events.push({ type: event.type, pseudoElement: transition.pseudoElement, propertyName: transition.propertyName });
        root.dataset.inspectorFadeEvents = JSON.stringify(events);
      };
      document.addEventListener("transitionrun", record, true);
      document.addEventListener("transitionend", record, true);
      if (typeof document.startViewTransition === "function") {
        const original = document.startViewTransition.bind(document);
        document.startViewTransition = ((callback) => {
          root.dataset.inspectorViewTransitionCount =
            String(Number(root.dataset.inspectorViewTransitionCount || "0") + 1);
          return original(callback);
        }) as typeof document.startViewTransition;
      }
    });

    const dialog = page.locator("#inspector");
    const waitForCompletedFade = async (open: boolean, expectedCount: number): Promise<void> => {
      await page.waitForFunction(({ expectedOpen, count }) => {
        const dialog = document.querySelector<HTMLDialogElement>("#inspector");
        const events = JSON.parse(document.documentElement.dataset.inspectorFadeEvents || "[]") as Array<{
          type: string; pseudoElement: string; propertyName: string;
        }>;
        const completed = (pseudo: string) => events.filter(event =>
          event.type === "transitionend" && event.propertyName === "opacity" && event.pseudoElement === pseudo,
        ).length;
        return dialog?.open === expectedOpen && completed("") >= count && completed("::backdrop") >= count;
      }, { expectedOpen: open, count: expectedCount });
    };

    await card.locator(".image-link").click();
    await dialog.waitFor({ state: "visible" });
    await waitForCompletedFade(true, 1);
    const openState = await page.evaluate((expectedId) => {
      const dialog = document.querySelector<HTMLDialogElement>("#inspector")!;
      const dialogStyle = getComputedStyle(dialog);
      const backdropStyle = getComputedStyle(dialog, "::backdrop");
      const thumbnail = document.querySelector<HTMLImageElement>(
        `.image-tile[data-image-id="${expectedId}"] .image-frame img`,
      );
      const preview = dialog.querySelector<HTMLImageElement>("[data-inspector-image]");
      return {
        open: dialog.open,
        opacity: dialogStyle.opacity,
        transform: dialogStyle.transform,
        transitionProperty: dialogStyle.transitionProperty,
        transitionDuration: dialogStyle.transitionDuration,
        transitionTimingFunction: dialogStyle.transitionTimingFunction,
        backdropOpacity: backdropStyle.opacity,
        backdropFilter: backdropStyle.backdropFilter,
        backdropTransitionDuration: backdropStyle.transitionDuration,
        backdropTransitionTimingFunction: backdropStyle.transitionTimingFunction,
        thumbnailTransitionName: thumbnail ? getComputedStyle(thumbnail).viewTransitionName : "missing",
        previewTransitionName: preview ? getComputedStyle(preview).viewTransitionName : "missing",
        viewTransitionCount: document.documentElement.dataset.inspectorViewTransitionCount,
        events: JSON.parse(document.documentElement.dataset.inspectorFadeEvents || "[]"),
      };
    }, imageId);
    assert.equal(openState.open, true);
    assert.equal(openState.opacity, "1");
    assert.equal(openState.transform, "none", "the inspector does not translate or scale during entry");
    const properties = openState.transitionProperty.split(",").map(part => part.trim());
    assert.ok(properties.includes("opacity"));
    assert.ok(properties.includes("display"), "the dialog stays rendered through the exit fade");
    assert.ok(properties.includes("overlay"), "the dialog stays in the top layer through the exit fade");
    assert.equal(durationMilliseconds(openState.transitionDuration.split(",")[0]?.trim()), 180);
    assert.equal(openState.transitionTimingFunction.split(",")[0]?.trim(), "ease-in-out");
    assert.equal(openState.backdropOpacity, "1");
    assert.equal(openState.backdropFilter, "blur(2px)",
      "the inspector retains the same 2px backdrop blur as the Create Project dialog");
    assert.equal(durationMilliseconds(openState.backdropTransitionDuration.split(",")[0]?.trim()), 180);
    assert.equal(openState.backdropTransitionTimingFunction.split(",")[0]?.trim(), "ease-in-out");
    assert.equal(openState.thumbnailTransitionName, "none");
    assert.equal(openState.previewTransitionName, "none");
    assert.equal(openState.viewTransitionCount, "0", "opening does not invoke the View Transition API");
    assert.ok(openState.events.some(event => event.type === "transitionend" && event.pseudoElement === ""));
    assert.ok(openState.events.some(event => event.type === "transitionend" && event.pseudoElement === "::backdrop"));

    await page.locator("[data-close-inspector]").click();
    await waitForCompletedFade(false, 2);
    assert.equal(await card.isVisible(), true, "closing preserves the originating gallery card");
    assert.equal(await page.evaluate(() => location.pathname), "/", "closing returns to the gallery URL");
    const closedState = await dialog.evaluate(node => ({
      open: (node as HTMLDialogElement).open,
      opacity: getComputedStyle(node).opacity,
      display: getComputedStyle(node).display,
    }));
    assert.equal(closedState.open, false);
    assert.equal(closedState.opacity, "0");
    assert.equal(closedState.display, "none");

    await page.goForward();
    await waitForCompletedFade(true, 3);
    await page.goBack();
    await waitForCompletedFade(false, 4);
    assert.equal(await page.locator("html").getAttribute("data-inspector-view-transition-count"), "0");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await card.locator(".image-link").click();
    await dialog.waitFor({ state: "visible" });
    await waitForCompletedFade(true, 5);
    const reducedState = await dialog.evaluate(node => {
      const style = getComputedStyle(node);
      return {
        open: (node as HTMLDialogElement).open,
        opacity: style.opacity,
        transform: style.transform,
        transitionDuration: style.transitionDuration,
        backdropTransitionDuration: getComputedStyle(node, "::backdrop").transitionDuration,
      };
    });
    assert.equal(reducedState.open, true);
    assert.equal(reducedState.opacity, "1");
    assert.equal(reducedState.transform, "none");
    assert.equal(durationMilliseconds(reducedState.transitionDuration.split(",")[0]?.trim()), 0.01);
    assert.equal(durationMilliseconds(reducedState.backdropTransitionDuration.split(",")[0]?.trim()), 0.01);
    await page.locator("[data-close-inspector]").click();
    await page.waitForFunction(() => {
      const dialog = document.querySelector<HTMLDialogElement>("#inspector");
      return Boolean(dialog && !dialog.open && getComputedStyle(dialog).display === "none");
    });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#inspector")!).opacity), "0");
    assert.equal(await page.locator("html").getAttribute("data-inspector-view-transition-count"), "0");
    await context.close();
  } finally {
    await browser.close();
  }
}

export async function verifyResponsiveLayoutMatrix(baseUrl: string, imageId: string): Promise<void> {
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
          const drawerMaxWidth = profile.width <= 520 ? 360 : 380;
          const drawerWidthCap = Math.min(profile.width * 0.92, drawerMaxWidth);
          assert.ok(
            sidebar.width <= drawerWidthCap + 1,
            `${context}: mobile navigation drawer exceeds its configured width cap (${sidebar.width}px > ${drawerWidthCap}px)`,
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


export async function verifyInspectorProjectPickerInteractions(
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

    // Capture the initial hitbox only after the parent popover's entrance scale
    // has settled; otherwise the animated panel makes the baseline smaller.
    await page.waitForFunction(() => {
      const panel = document.querySelector<HTMLElement>('[data-inspector-project-picker]');
      if (!panel?.matches(':popover-open')) return false;
      const transform = getComputedStyle(panel).transform;
      if (transform === 'none') return true;
      const matrix = new DOMMatrixReadOnly(transform);
      return Math.abs(matrix.a - 1) < 0.0001 &&
        Math.abs(matrix.b) < 0.0001 &&
        Math.abs(matrix.c) < 0.0001 &&
        Math.abs(matrix.d - 1) < 0.0001;
    });

    const inspectorAddBounds = await addAction.boundingBox();
    await addAction.click();
    await page.waitForFunction((expectedProjectId) => {
      const button = Array.from(document.querySelectorAll<HTMLElement>('[data-inspector-project-picker-action]'))
        .find((candidate) => candidate.dataset.projectId === expectedProjectId);
      return button?.dataset.projectAction === 'remove';
    }, projectId);
    const removeAction = row.locator('[data-inspector-project-picker-action]');
    assert.equal(await removeAction.getAttribute('aria-label'), `Remove image from ${projectName}`);
    const removeActionSelector =
      '[data-inspector-project-option][data-project-id="' + projectId + '"] [data-inspector-project-picker-action]';
    await assertConfirmationPulse(page, removeActionSelector);

    // The shared native-button press feedback briefly scales the host while its
    // transform transition settles. Measure the stable hitbox, not that press frame.
    await page.waitForFunction((selector) => {
      const button = document.querySelector<HTMLElement>(selector);
      if (!button) return false;
      const transform = getComputedStyle(button).transform;
      if (transform === 'none') return true;
      const matrix = new DOMMatrixReadOnly(transform);
      return Math.abs(matrix.a - 1) < 0.0001 &&
        Math.abs(matrix.b) < 0.0001 &&
        Math.abs(matrix.c) < 0.0001 &&
        Math.abs(matrix.d - 1) < 0.0001;
    }, removeActionSelector);

    const inspectorAddAfterBounds = await removeAction.boundingBox();
    assert.ok(inspectorAddBounds && inspectorAddAfterBounds &&
      Math.abs(inspectorAddBounds.width - inspectorAddAfterBounds.width) < 0.5 &&
      Math.abs(inspectorAddBounds.height - inspectorAddAfterBounds.height) < 0.5,
      'the membership confirmation ring does not change the stable button hitbox: ' +
      JSON.stringify({ before: inspectorAddBounds, after: inspectorAddAfterBounds }));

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

export async function verifyInspectorPreviewFailureAndZoomRecovery(baseUrl: string, imageId: string): Promise<void> {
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
      await route.fulfill({ status: 404, contentType: 'image/png', body: '' });
    });
    await alreadyFailedPage.route('**/static/js/app.js*', async (route) => {
      await thumbnailFailureObserved;
      await route.continue();
    });

    // Observe the failed image from the test flow while the controller request is
    // held. Keeping browser polling out of the route callback prevents navigation
    // teardown from cancelling that callback and masking the actual assertion.
    await alreadyFailedPage.goto(`${baseUrl}/images/${imageId}`, { waitUntil: 'commit' });
    try {
      await alreadyFailedPage.waitForFunction(() => {
        const image = document.querySelector<HTMLImageElement>('[data-inspector-image]');
        return Boolean(image?.complete && image.naturalWidth === 0 && image.naturalHeight === 0);
      });
      thumbnailFailedBeforeController = true;
    } finally {
      releaseAppScript();
    }
    await alreadyFailedPage.waitForLoadState('domcontentloaded');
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

export async function verifyInspectorThemeColors(baseUrl: string, imageId: string): Promise<void> {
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
      dialog: 'rgb(255, 254, 252)',
      header: 'rgb(255, 254, 252)',
      heading: 'rgb(38, 35, 31)',
      details: 'rgb(255, 254, 252)',
      detailText: 'rgb(81, 74, 65)',
      projectActions: 'rgb(255, 255, 255)',
      category: 'rgb(247, 238, 220)',
      sidebar: 'rgb(239, 235, 229)',
      sidebarText: 'rgb(42, 39, 34)',
      previewShell: 'rgb(240, 236, 229)',
      preview: 'rgb(240, 236, 229)',
      previewGrid: { backgroundSize: '28px 28px', gradientLayerCount: 2 },
      previewControls: 'rgb(255, 255, 255)',
      previewControlText: 'rgb(38, 35, 31)',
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
      dialog: 'rgb(37, 36, 33)',
      header: 'rgb(37, 36, 33)',
      heading: 'rgb(245, 240, 232)',
      details: 'rgb(37, 36, 33)',
      detailText: 'rgb(218, 210, 199)',
      projectActions: 'rgb(46, 43, 39)',
      category: 'rgb(58, 46, 27)',
      sidebar: 'rgb(25, 25, 23)',
      sidebarText: 'rgb(245, 240, 232)',
      previewShell: 'rgb(23, 23, 21)',
      preview: 'rgb(23, 23, 21)',
      previewGrid: { backgroundSize: '28px 28px', gradientLayerCount: 2 },
      previewControls: 'rgb(46, 43, 39)',
      previewControlText: 'rgb(245, 240, 232)',
    });
  } finally {
    await browser.close();
  }
}




export async function verifyThumbnailRevealLifecycle(baseUrl: string, imageId: string): Promise<void> {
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
