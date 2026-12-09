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

export async function verifyInspectorSharedElementTransition(baseUrl: string, imageId: string): Promise<void> {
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
      const dialog = document.querySelector<HTMLDialogElement>("#inspector");
      document.addEventListener("animationstart", (event) => {
        const animation = event as AnimationEvent;
        if (animation.target !== dialog) return;
        const events = JSON.parse(root.dataset.inspectorDialogAnimationEvents || "[]") as Array<{
          name: string;
          pseudoElement: string;
        }>;
        events.push({ name: animation.animationName, pseudoElement: animation.pseudoElement });
        root.dataset.inspectorDialogAnimationEvents = JSON.stringify(events);
      }, true);
      document.addEventListener("transitionstart", (event) => {
        const transition = event as TransitionEvent;
        if (transition.target !== dialog || transition.pseudoElement !== "::backdrop" ||
            transition.propertyName !== "opacity") return;
        const events = JSON.parse(root.dataset.inspectorBackdropTransitionEvents || "[]") as Array<{
          propertyName: string;
          pseudoElement: string;
        }>;
        events.push({ propertyName: transition.propertyName, pseudoElement: transition.pseudoElement });
        root.dataset.inspectorBackdropTransitionEvents = JSON.stringify(events);
      }, true);
      const originalTransition = document.startViewTransition.bind(document);
      const instrumented: typeof document.startViewTransition = (callback) => {
        root.dataset.inspectorTransitionCount = String(Number(root.dataset.inspectorTransitionCount || "0") + 1);
        const source = document.querySelector<HTMLImageElement>(".inspector-shared-image-origin");
        const sourceTile = source?.closest<HTMLElement>(".image-tile");
        root.dataset.inspectorSourceImageTransform = source ? getComputedStyle(source).transform : "missing";
        root.dataset.inspectorSourceTileTransform = sourceTile ? getComputedStyle(sourceTile).transform : "missing";
        root.dataset.inspectorSourceImageAnimationName = source ? getComputedStyle(source).animationName : "missing";
        root.dataset.inspectorSourceImageOpacity = source ? getComputedStyle(source).opacity : "missing";
        root.dataset.inspectorSourceImageFilter = source ? getComputedStyle(source).filter : "missing";
        root.dataset.inspectorRootViewTransitionName = getComputedStyle(root).viewTransitionName;
        const transition = originalTransition(callback);
        void transition.ready.then(() => {
          const group = getComputedStyle(root, "::view-transition-group(inspector-shared-image)");
          const oldImage = getComputedStyle(root, "::view-transition-old(inspector-shared-image)");
          const newImage = getComputedStyle(root, "::view-transition-new(inspector-shared-image)");
          const header = getComputedStyle(root, "::view-transition-new(inspector-header)");
          const details = getComputedStyle(root, "::view-transition-new(inspector-details)");
          const controls = getComputedStyle(root, "::view-transition-new(inspector-zoom-controls)");
          const headerExit = getComputedStyle(root, "::view-transition-old(inspector-header)");
          const dialog = document.querySelector<HTMLDialogElement>("#inspector");
          root.dataset.inspectorHeaderViewTransitionName = dialog?.querySelector(".inspector-header")
            ? getComputedStyle(dialog.querySelector(".inspector-header")!).viewTransitionName
            : "missing";
          root.dataset.inspectorDetailsViewTransitionName = dialog?.querySelector(".inspector-details")
            ? getComputedStyle(dialog.querySelector(".inspector-details")!).viewTransitionName
            : "missing";
          root.dataset.inspectorControlsViewTransitionName = dialog?.querySelector(".inspector-zoom-controls")
            ? getComputedStyle(dialog.querySelector(".inspector-zoom-controls")!).viewTransitionName
            : "missing";
          root.dataset.inspectorTransitionReady = "true";
          root.dataset.inspectorTransitionAnimationName = group.animationName;
          root.dataset.inspectorTransitionAnimationDuration = group.animationDuration;
          root.dataset.inspectorTransitionAnimationTimingFunction = group.animationTimingFunction;
          root.dataset.inspectorOldImageMixBlendMode = oldImage.mixBlendMode;
          root.dataset.inspectorNewImageMixBlendMode = newImage.mixBlendMode;
          root.dataset.inspectorOldImageZIndex = oldImage.zIndex;
          root.dataset.inspectorNewImageZIndex = newImage.zIndex;
          root.dataset.inspectorHeaderAnimationDuration = header.animationDuration;
          root.dataset.inspectorHeaderAnimationDelay = header.animationDelay;
          root.dataset.inspectorDetailsAnimationDuration = details.animationDuration;
          root.dataset.inspectorControlsAnimationDuration = controls.animationDuration;
          root.dataset.inspectorHeaderExitAnimationDuration = headerExit.animationDuration;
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
    await delay(180);
    const openState = await page.evaluate((expectedId) => {
      const dialog = document.querySelector<HTMLDialogElement>("#inspector");
      const animationEvents = JSON.parse(document.documentElement.dataset.inspectorDialogAnimationEvents || "[]") as Array<{
        name: string;
        pseudoElement: string;
      }>;
      return {
        dialogOpen: dialog?.open === true,
        backdropFilter: dialog ? getComputedStyle(dialog, "::backdrop").backdropFilter : "missing",
        sharedTransitionMarker: dialog?.dataset.inspectorSharedTransition === "true",
        sourceName: getComputedStyle(document.querySelector(`.image-tile[data-image-id="${expectedId}"] .image-frame img`)!).viewTransitionName,
        targetName: getComputedStyle(document.querySelector("[data-inspector-image]")!).viewTransitionName,
        headerName: document.documentElement.dataset.inspectorHeaderViewTransitionName,
        detailsName: document.documentElement.dataset.inspectorDetailsViewTransitionName,
        controlsName: document.documentElement.dataset.inspectorControlsViewTransitionName,
        chromeNamesCleared: [
          ".inspector-header",
          ".inspector-details",
          ".inspector-zoom-controls",
        ].every((selector) => getComputedStyle(document.querySelector(selector)!).viewTransitionName === "none"),
        sourceNameCleared: !document.querySelector(`.image-tile[data-image-id="${expectedId}"] .image-frame img`)?.classList.contains("inspector-shared-image-origin"),
        targetNameCleared: !document.querySelector("[data-inspector-image]")?.classList.contains("inspector-shared-image-target"),
        transitionCount: document.documentElement.dataset.inspectorTransitionCount,
        rootTransitionName: document.documentElement.dataset.inspectorRootViewTransitionName,
        transitionReady: document.documentElement.dataset.inspectorTransitionReady,
        transitionAnimationName: document.documentElement.dataset.inspectorTransitionAnimationName,
        transitionAnimationDuration: document.documentElement.dataset.inspectorTransitionAnimationDuration,
        transitionAnimationTimingFunction: document.documentElement.dataset.inspectorTransitionAnimationTimingFunction,
        oldImageMixBlendMode: document.documentElement.dataset.inspectorOldImageMixBlendMode,
        newImageMixBlendMode: document.documentElement.dataset.inspectorNewImageMixBlendMode,
        headerAnimationDuration: document.documentElement.dataset.inspectorHeaderAnimationDuration,
        headerAnimationDelay: document.documentElement.dataset.inspectorHeaderAnimationDelay,
        detailsAnimationDuration: document.documentElement.dataset.inspectorDetailsAnimationDuration,
        controlsAnimationDuration: document.documentElement.dataset.inspectorControlsAnimationDuration,
        sourceImageTransform: document.documentElement.dataset.inspectorSourceImageTransform,
        sourceTileTransform: document.documentElement.dataset.inspectorSourceTileTransform,
        sourceImageAnimationName: document.documentElement.dataset.inspectorSourceImageAnimationName,
        sourceImageOpacity: document.documentElement.dataset.inspectorSourceImageOpacity,
        sourceImageFilter: document.documentElement.dataset.inspectorSourceImageFilter,
        sourceRevealState: document.querySelector<HTMLImageElement>(
          `.image-tile[data-image-id="${expectedId}"] .image-frame img[data-image-reveal-id]`,
        )?.dataset.imageRevealState,
        sourceRevealAnimationName: getComputedStyle(document.querySelector<HTMLImageElement>(
          `.image-tile[data-image-id="${expectedId}"] .image-frame img[data-image-reveal-id]`,
        )!).animationName,
        animationEvents,
        backdropTransitionEvents: JSON.parse(document.documentElement.dataset.inspectorBackdropTransitionEvents || "[]") as Array<{
          propertyName: string;
          pseudoElement: string;
        }>,
      };
    }, imageId);
    assert.equal(openState.dialogOpen, true);
    assert.equal(openState.backdropFilter, "blur(2px)",
      "the open image inspector uses the same 2px backdrop blur as the Create Project dialog");
    assert.equal(openState.sourceName, "none", "the source name is cleared after the open transition");
    assert.equal(openState.targetName, "none", "the inspector name is cleared after the open transition");
    assert.equal(openState.sourceNameCleared, true);
    assert.equal(openState.targetNameCleared, true);
    assert.equal(openState.transitionCount, "1", "opening a gallery card runs one shared transition");
    assert.equal(openState.transitionReady, "true", "Chromium creates the named shared-element transition group");
    assert.notEqual(openState.transitionAnimationName, "none", "the shared-element group has a live CSS animation");
    assert.equal(openState.sharedTransitionMarker, true,
      "shared-entry mode must remain active after temporary transition classes are cleaned up");
    assert.equal(openState.headerName, "inspector-header");
    assert.equal(openState.detailsName, "inspector-details");
    assert.equal(openState.controlsName, "inspector-zoom-controls");
    assert.equal(openState.chromeNamesCleared, true,
      "temporary chrome transition names are removed after the morph completes");
    assert.equal(durationMilliseconds(openState.headerAnimationDuration), 160);
    assert.equal(durationMilliseconds(openState.headerAnimationDelay), 60);
    assert.equal(durationMilliseconds(openState.detailsAnimationDuration), 160);
    assert.equal(durationMilliseconds(openState.controlsAnimationDuration), 160);
    assert.equal(openState.rootTransitionName, "none",
      "the document-wide root snapshot is excluded so only named inspector elements animate");
    assert.equal(openState.sourceImageTransform, "none",
      "the gallery thumbnail reveal/hover transform is frozen for the shared morph");
    assert.equal(openState.sourceImageAnimationName, "none",
      "the one-time thumbnail Blur Fade is stopped before the shared image snapshot");
    assert.equal(openState.sourceImageOpacity, "1",
      "stopping thumbnail reveal leaves the source image visibly complete");
    assert.equal(openState.sourceImageFilter, "none",
      "thumbnail blur is removed before the image becomes the shared hero");
    assert.equal(openState.sourceRevealState, "shown",
      "the source thumbnail remains permanently settled after shared-transition cleanup");
    assert.equal(openState.sourceRevealAnimationName, "none",
      "the canceled one-time Blur Fade does not restart while the viewer is open");
    assert.equal(openState.sourceTileTransform, "none",
      "the gallery card hover lift is frozen for the shared morph");
    const transitionDurationMs = openState.transitionAnimationDuration?.endsWith("ms")
      ? Number.parseFloat(openState.transitionAnimationDuration)
      : Number.parseFloat(openState.transitionAnimationDuration || "") * 1000;
    assert.equal(transitionDurationMs, 480, "the image morph uses the authored 480ms motion");
    assert.equal(openState.transitionAnimationTimingFunction, "cubic-bezier(0.4, 0, 0.2, 1)",
      "the image morph uses a balanced ease-in-out curve rather than rushing into its travel");
    assert.equal(openState.oldImageMixBlendMode, "normal",
      "the thumbnail snapshot stays at normal opacity beneath the incoming image");
    assert.equal(openState.newImageMixBlendMode, "normal",
      "the incoming preview covers the thumbnail without additive crossfade blending");
    assert.equal(openState.animationEvents.filter((event) => event.name === "inspector-enter").length, 0,
      "the shared path never runs the dialog entrance animation");
    assert.equal(openState.animationEvents.filter((event) => event.name === "inspector-backdrop").length, 0,
      "supported top-layer browsers use the backdrop opacity transition rather than a competing keyframe");
    assert.equal(openState.backdropTransitionEvents.length, 1,
      "the shared path fades its backdrop once on open");

    // The inspector close action follows its paired history entry back to the gallery.
    await page.locator("[data-close-inspector]").click();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    assert.equal(await dialog.getAttribute("data-inspector-shared-transition"), null,
      "closing clears persistent shared-entry mode only after the dialog is closed");
    assert.equal(durationMilliseconds(await page.locator("html").getAttribute("data-inspector-header-exit-animation-duration") ?? undefined), 100,
      "closing fades the viewer chrome out while the image morph reverses");
    assert.equal(JSON.parse(await page.locator("html").getAttribute("data-inspector-backdrop-transition-events") || "[]").length, 2,
      "closing fades the native backdrop out exactly once");
    assert.equal(await card.isVisible(), true, "closing preserves the original gallery card");
    assert.equal(await page.evaluate(() => location.pathname), "/", "closing returns to the gallery URL");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "2",
      "closing runs the reverse shared transition");
    assert.equal(durationMilliseconds(await page.locator("html").getAttribute("data-inspector-transition-animation-duration") ?? undefined), 480,
      "closing uses the same smoother morph duration in reverse");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-animation-timing-function"), "cubic-bezier(0.4, 0, 0.2, 1)",
      "closing uses the same balanced easing curve");
    assert.equal(await page.locator("html").getAttribute("data-inspector-old-image-mix-blend-mode"), "normal");
    assert.equal(await page.locator("html").getAttribute("data-inspector-new-image-mix-blend-mode"), "normal");
    assert.equal(await page.locator("html").getAttribute("data-inspector-old-image-z-index"), "1",
      "the high-resolution inspector snapshot stays above the thumbnail while closing");
    assert.equal(await page.locator("html").getAttribute("data-inspector-new-image-z-index"), "0",
      "the lower-resolution thumbnail is revealed only as the reverse morph completes");

    // Browser Forward restores the same viewer; Back then reverses it again.
    await page.goForward();
    await dialog.waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    await delay(180);
    assert.equal(await dialog.getAttribute("data-inspector-shared-transition"), "true",
      "browser Forward restores the persistent shared-entry state");
    const forwardAnimationEvents = JSON.parse(await page.locator("html").getAttribute("data-inspector-dialog-animation-events") || "[]") as Array<{
      name: string;
      pseudoElement: string;
    }>;
    assert.equal(forwardAnimationEvents.filter((event) => event.name === "inspector-enter").length, 0,
      "browser Forward never replays the dialog entrance");
    assert.equal(forwardAnimationEvents.filter((event) => event.name === "inspector-backdrop").length, 0,
      "supported top-layer browsers avoid the legacy backdrop keyframe");
    assert.equal(JSON.parse(await page.locator("html").getAttribute("data-inspector-backdrop-transition-events") || "[]").length, 3,
      "browser Forward fades the native backdrop in once more");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "3",
      "browser Forward reuses the same gallery image identity");
    await page.goBack();
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-inspector-image-transitioning"));
    assert.equal(await dialog.getAttribute("data-inspector-shared-transition"), null,
      "browser Back clears shared-entry mode after returning to the gallery");
    assert.equal(await card.isVisible(), true, "browser Back preserves the originating card in the gallery");
    assert.equal(await page.locator("html").getAttribute("data-inspector-transition-count"), "4",
      "browser Back reverses the shared transition");
    assert.equal(JSON.parse(await page.locator("html").getAttribute("data-inspector-backdrop-transition-events") || "[]").length, 4,
      "browser Back fades the native backdrop out exactly once");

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
