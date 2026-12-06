export interface PopoverMotionRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PopoverMotionOrigin {
  /** Exact horizontal contact point, relative to the popover's untransformed border box. */
  x: number;
  /** Exact vertical contact point, relative to the popover's untransformed border box. */
  y: number;
  /** Nine-position fallback for browsers without typed CSS attr() support. */
  fallback: string;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, maximum: number): number {
  return Math.min(Math.max(value, 0), maximum);
}

function edgePosition(value: number, size: number, start: string, end: string): string {
  if (size <= 0) return "center";
  if (value <= size / 3) return start;
  if (value >= size * 2 / 3) return end;
  return "center";
}

function roundedPixels(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Find the nearest point on the placed popover to the centre of its invoking
 * control. This works for below/above/left/right placements and flipped
 * anchor-position fallbacks without predicting the browser's layout choice.
 */
export function calculatePopoverMotionOrigin(
  anchor: PopoverMotionRect,
  popover: PopoverMotionRect,
): PopoverMotionOrigin {
  const width = Math.max(0, finiteOr(popover.width, 0));
  const height = Math.max(0, finiteOr(popover.height, 0));
  const anchorCenterX = finiteOr(anchor.left, 0) + finiteOr(anchor.width, 0) / 2;
  const anchorCenterY = finiteOr(anchor.top, 0) + finiteOr(anchor.height, 0) / 2;
  const x = roundedPixels(clamp(anchorCenterX - finiteOr(popover.left, 0), width));
  const y = roundedPixels(clamp(anchorCenterY - finiteOr(popover.top, 0), height));

  return {
    x,
    y,
    fallback: edgePosition(x, width, "left", "right") + " " + edgePosition(y, height, "top", "bottom"),
  };
}

/**
 * Open a native popover with an implicit anchor and capture its final placed
 * geometry before the first painted frame. The temporary measuring attribute
 * suppresses the initial scale while reading the true, untransformed box.
 * Styling remains in CSS; no inline styles or dynamic CSS declarations.
 */
export function showPopoverFromAnchor(popover: HTMLElement, source: HTMLElement): void {
  const anchoredPopover = popover as HTMLElement & {
    showPopover: (options?: { source?: HTMLElement }) => void;
  };
  anchoredPopover.showPopover({ source });

  popover.setAttribute("data-popover-origin-measuring", "");
  const popoverRect = popover.getBoundingClientRect();
  const sourceRect = source.getBoundingClientRect();
  const origin = calculatePopoverMotionOrigin(sourceRect, popoverRect);

  popover.setAttribute("data-popover-origin-x", String(origin.x));
  popover.setAttribute("data-popover-origin-y", String(origin.y));
  popover.setAttribute("data-popover-motion-origin", origin.fallback);
  popover.setAttribute("data-popover-origin-initializing", "");
  popover.removeAttribute("data-popover-origin-measuring");
  popover.getBoundingClientRect();
  popover.removeAttribute("data-popover-origin-initializing");
}
