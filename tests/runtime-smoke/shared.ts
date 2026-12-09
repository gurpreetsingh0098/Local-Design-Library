import assert from 'node:assert/strict';
import type { Page } from 'playwright';

export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function assertConfirmationPulse(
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

export async function assertPopoverOriginMatchesAnchor(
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

export async function armGalleryFilterTransformEnd(page: Page): Promise<void> {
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

export async function waitForGalleryFilterTransformEnd(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const panel = document.querySelector<HTMLElement>(".gallery-filter-form--panel");
    if (!panel || panel.dataset.filterTransformFinished !== "true") return false;
    const transform = getComputedStyle(panel).transform;
    const matrix = new DOMMatrixReadOnly(transform === "none" ? undefined : transform);
    return Math.abs(matrix.a - 1) < 0.0001 && Math.abs(matrix.d - 1) < 0.0001;
  });
}

export interface GalleryFilterMotionAuditEvent {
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

export async function waitForGalleryFilterMotionPhaseEnd(page: Page, phase: string): Promise<void> {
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

export function assertGalleryFilterMotionDuration(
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
