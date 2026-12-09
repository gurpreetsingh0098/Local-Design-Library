function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
}
function clamp(value, maximum) {
    return Math.min(Math.max(value, 0), maximum);
}
function edgePosition(value, size, start, end) {
    if (size <= 0)
        return "center";
    if (value <= size / 3)
        return start;
    if (value >= size * 2 / 3)
        return end;
    return "center";
}
function roundedPixels(value) {
    return Math.round(value * 100) / 100;
}
/**
 * Find the nearest point on the placed popover to the centre of its invoking
 * control. This works for below/above/left/right placements and flipped
 * anchor-position fallbacks without predicting the browser's layout choice.
 */
export function calculatePopoverMotionOrigin(anchor, popover) {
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
 * Measure an already-visible panel against its invoking control and prime the
 * first visible frame. Call only after the panel has entered its open layout.
 * Styling remains in CSS; no inline styles or dynamic CSS declarations.
 */
export function initializePopoverMotionOriginFromAnchor(panel, source) {
    panel.setAttribute("data-popover-origin-measuring", "");
    const panelRect = panel.getBoundingClientRect();
    const sourceRect = source.getBoundingClientRect();
    const origin = calculatePopoverMotionOrigin(sourceRect, panelRect);
    panel.setAttribute("data-popover-origin-x", String(origin.x));
    panel.setAttribute("data-popover-origin-y", String(origin.y));
    panel.setAttribute("data-popover-motion-origin", origin.fallback);
    panel.setAttribute("data-popover-origin-initializing", "");
    panel.removeAttribute("data-popover-origin-measuring");
    panel.getBoundingClientRect();
    panel.removeAttribute("data-popover-origin-initializing");
}
const pendingPopoverMotionFrames = new WeakMap();
/**
 * Prime a native disclosure's shared CSS entry frame before its summary's
 * default action opens the panel. Keep the frame through one committed paint,
 * then release it on the following paint so native starting-style and the
 * manual reveal cannot both restart the same transition. No layout read needed.
 */
export function restartPopoverMotionFromOrigin(panel) {
    const pendingFrame = pendingPopoverMotionFrames.get(panel);
    if (pendingFrame !== undefined)
        window.cancelAnimationFrame(pendingFrame);
    panel.setAttribute("data-popover-origin-initializing", "");
    const frame = window.requestAnimationFrame(() => {
        const releaseFrame = window.requestAnimationFrame(() => {
            pendingPopoverMotionFrames.delete(panel);
            if (panel.isConnected)
                panel.removeAttribute("data-popover-origin-initializing");
        });
        pendingPopoverMotionFrames.set(panel, releaseFrame);
    });
    pendingPopoverMotionFrames.set(panel, frame);
}
/** Open a native popover with its implicit anchor and initialize its origin. */
export function showPopoverFromAnchor(popover, source) {
    const anchoredPopover = popover;
    anchoredPopover.showPopover({ source });
    initializePopoverMotionOriginFromAnchor(popover, source);
}
