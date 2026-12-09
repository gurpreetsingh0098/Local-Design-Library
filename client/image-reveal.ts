export interface ThumbnailRevealPosition {
  top: number;
  left: number;
}

const ROW_TOLERANCE = 20;
const STAGGER_STEP_MS = 24;
const MAX_STAGGER_INDEX = 5;
const IMAGE_SELECTOR = "img[data-image-reveal-id]";
const seenImageIds = new Set<string>();
const observedImages = new WeakSet<HTMLImageElement>();

type PendingLoad = { load: EventListener; error: EventListener; timeout: number };
type AnimationState = { end: EventListener; timeout: number };
const pendingLoads = new WeakMap<HTMLImageElement, PendingLoad>();
const animationStates = new WeakMap<HTMLImageElement, AnimationState>();

let observer: IntersectionObserver | null = null;
let motionPreference: MediaQueryList | null = null;
let motionListenerAttached = false;

export function calculateThumbnailRevealStagger(positions: readonly ThumbnailRevealPosition[]): number[] {
  const sorted = positions
    .map((position, index) => ({ ...position, index }))
    .sort((left, right) => left.top - right.top || left.index - right.index);
  const rows: Array<{ top: number; items: typeof sorted }> = [];

  for (const item of sorted) {
    let row = rows[rows.length - 1];
    if (!row || Math.abs(item.top - row.top) > ROW_TOLERANCE) {
      row = { top: item.top, items: [] };
      rows.push(row);
    }
    row.items.push(item);
  }

  const delays = new Array<number>(positions.length).fill(0);
  for (const row of rows) {
    row.items.sort((left, right) => left.left - right.left || left.index - right.index);
    row.items.forEach((item, index) => {
      delays[item.index] = Math.min(index, MAX_STAGGER_INDEX) * STAGGER_STEP_MS;
    });
  }
  return delays;
}

function prefersReducedMotion(): boolean {
  return motionPreference?.matches ?? (typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function clearPendingLoad(image: HTMLImageElement): void {
  const pending = pendingLoads.get(image);
  if (!pending) return;
  image.removeEventListener("load", pending.load);
  image.removeEventListener("error", pending.error);
  window.clearTimeout(pending.timeout);
  pendingLoads.delete(image);
}

function clearAnimation(image: HTMLImageElement): void {
  const animation = animationStates.get(image);
  if (!animation) return;
  image.removeEventListener("animationend", animation.end);
  window.clearTimeout(animation.timeout);
  animationStates.delete(image);
}

function settleImage(image: HTMLImageElement, state: "shown" | "fallback"): void {
  clearPendingLoad(image);
  clearAnimation(image);
  image.dataset.imageRevealState = state;
  delete image.dataset.imageRevealStagger;
}

/**
 * A thumbnail promoted into the inspector's shared-element transition must be
 * visually settled before the browser captures the outgoing snapshot. This
 * also clears the reveal listeners/timer so the Blur Fade cannot replay later.
 */
export function settleThumbnailRevealForSharedTransition(image: HTMLImageElement): void {
  const state = image.dataset.imageRevealState;
  if (state !== "pending" && state !== "revealing") return;

  const imageId = image.dataset.imageRevealId;
  if (imageId) seenImageIds.add(imageId);
  settleImage(image, "shown");
}

function revealDecodedImage(image: HTMLImageElement): void {
  if (image.dataset.imageRevealState !== "pending") return;
  const imageId = image.dataset.imageRevealId;
  if (!imageId || !image.isConnected || image.naturalWidth <= 0) {
    settleImage(image, "fallback");
    return;
  }
  if (seenImageIds.has(imageId) || prefersReducedMotion()) {
    settleImage(image, "shown");
    return;
  }

  seenImageIds.add(imageId);
  image.dataset.imageRevealState = "revealing";
  const onEnd: EventListener = (event) => {
    if (event.target !== image || (event as AnimationEvent).animationName !== "thumbnail-image-reveal") return;
    settleImage(image, "shown");
  };
  const timeout = window.setTimeout(() => settleImage(image, "shown"), 900);
  animationStates.set(image, { end: onEnd, timeout });
  image.addEventListener("animationend", onEnd);
}

function decodeAndReveal(image: HTMLImageElement): void {
  if (image.dataset.imageRevealState !== "pending") return;
  if (!image.complete) {
    const load: EventListener = () => {
      clearPendingLoad(image);
      if (image.naturalWidth <= 0) settleImage(image, "fallback");
      else decodeAndReveal(image);
    };
    const error: EventListener = () => settleImage(image, "fallback");
    const timeout = window.setTimeout(() => settleImage(image, "fallback"), 8000);
    pendingLoads.set(image, { load, error, timeout });
    image.addEventListener("load", load, { once: true });
    image.addEventListener("error", error, { once: true });
    return;
  }
  if (image.naturalWidth <= 0) {
    settleImage(image, "fallback");
    return;
  }
  if (typeof image.decode !== "function") {
    revealDecodedImage(image);
    return;
  }

  const timeout = window.setTimeout(() => settleImage(image, "fallback"), 5000);
  Promise.resolve()
    .then(() => image.decode())
    .then(() => {
      window.clearTimeout(timeout);
      revealDecodedImage(image);
    })
    .catch(() => {
      window.clearTimeout(timeout);
      settleImage(image, "fallback");
    });
}

function onIntersections(entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    if (!entry.isIntersecting || !(entry.target instanceof HTMLImageElement)) continue;
    const image = entry.target;
    observer?.unobserve(image);
    decodeAndReveal(image);
  }
}

function getObserver(): IntersectionObserver | null {
  if (observer) return observer;
  if (typeof IntersectionObserver !== "function") return null;
  try {
    observer = new IntersectionObserver(onIntersections, { rootMargin: "180px 0px", threshold: 0.01 });
    return observer;
  } catch {
    return null;
  }
}

function setupMotionPreference(): void {
  if (motionListenerAttached || typeof window.matchMedia !== "function") return;
  motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const onChange = (event: MediaQueryListEvent) => {
    if (!event.matches) return;
    observer?.disconnect();
    observer = null;
    delete document.documentElement.dataset.thumbnailReveal;
    document.querySelectorAll<HTMLImageElement>(
      `${IMAGE_SELECTOR}[data-image-reveal-state="pending"], ${IMAGE_SELECTOR}[data-image-reveal-state="revealing"]`,
    ).forEach((image) => settleImage(image, "shown"));
  };
  if (typeof motionPreference.addEventListener === "function") motionPreference.addEventListener("change", onChange);
  else motionPreference.addListener(onChange);
  motionListenerAttached = true;
}

// Server-marked pending nodes are safe to hide because the head bootstrap ran before CSS.
export function setupThumbnailImageReveal(root: ParentNode = document): void {
  setupMotionPreference();

  const images = root instanceof HTMLImageElement && root.matches(IMAGE_SELECTOR)
    ? [root]
    : Array.from(root.querySelectorAll<HTMLImageElement>(IMAGE_SELECTOR));

  if (prefersReducedMotion()) {
    images.forEach((image) => {
      if (image.dataset.imageRevealState === "pending" || image.dataset.imageRevealState === "revealing") {
        settleImage(image, "shown");
      }
    });
    return;
  }

  const page = document.documentElement;
  if (page.dataset.thumbnailReveal !== "pending" && page.dataset.thumbnailReveal !== "ready") {
    images.forEach((image) => {
      if (image.dataset.imageRevealState === "pending" || image.dataset.imageRevealState === "revealing") {
        settleImage(image, "fallback");
      }
    });
    return;
  }

  const imageObserver = getObserver();
  if (!imageObserver) {
    delete page.dataset.thumbnailReveal;
    document.querySelectorAll<HTMLImageElement>(
      `${IMAGE_SELECTOR}[data-image-reveal-state="pending"], ${IMAGE_SELECTOR}[data-image-reveal-state="revealing"]`,
    ).forEach((image) => settleImage(image, "fallback"));
    return;
  }

  // The root stays hidden through initialization; "ready" confirms the shared observer owns it.
  if (page.dataset.thumbnailReveal === "pending") page.dataset.thumbnailReveal = "ready";

  const candidates: HTMLImageElement[] = [];
  for (const image of images) {
    const state = image.dataset.imageRevealState;
    if (state === "shown" || state === "fallback" || state === "revealing" || observedImages.has(image)) continue;

    const imageId = image.dataset.imageRevealId;
    if (!imageId) {
      if (state === "pending") settleImage(image, "fallback");
      continue;
    }
    if (seenImageIds.has(imageId)) {
      settleImage(image, "shown");
      continue;
    }
    if (image.complete && image.naturalWidth <= 0) {
      settleImage(image, "fallback");
      continue;
    }

    image.dataset.imageRevealState = "pending";
    observedImages.add(image);
    candidates.push(image);
  }

  if (candidates.length === 0) return;
  window.requestAnimationFrame(() => {
    const liveCandidates = candidates.filter((image) => image.isConnected);
    const positions = liveCandidates.map((image) => {
      const bounds = image.getBoundingClientRect();
      return { top: bounds.top, left: bounds.left };
    });
    const delays = calculateThumbnailRevealStagger(positions);
    liveCandidates.forEach((image, index) => {
      image.dataset.imageRevealStagger = String(delays[index] / STAGGER_STEP_MS);
      imageObserver.observe(image);
    });
    candidates.filter((image) => !image.isConnected).forEach((image) => settleImage(image, "fallback"));
  });
}
