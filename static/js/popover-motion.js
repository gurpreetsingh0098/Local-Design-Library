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
/** Open a native popover with its implicit anchor and initialize its origin. */
/**
 * Seed a native disclosure's first visible frame before its summary opens.
 * The click handler runs before the native default action. A microtask observes
 * the opened disclosure, forces its guarded 0.8-scale frame to resolve, then
 * releases the marker on the next frame. The already-rendered panel can now
 * transition to its open state without a second @starting-style transition.
 */
export function restartPopoverMotionFromOrigin(panel) {
    panel.setAttribute("data-gallery-filter-reopening", "");
    window.requestAnimationFrame(() => {
        const disclosure = panel.closest("details.gallery-filter-disclosure--panel");
        if (!panel.isConnected || !disclosure?.open) {
            panel.removeAttribute("data-gallery-filter-reopening");
            return;
        }
        // The first frame runs after native <summary> activation. Resolve the
        // guarded 0.8-scale style before releasing it on the following frame.
        panel.getBoundingClientRect();
        window.requestAnimationFrame(() => {
            if (panel.isConnected)
                panel.removeAttribute("data-gallery-filter-reopening");
        });
    });
}
export function showPopoverFromAnchor(popover, source) {
    const anchoredPopover = popover;
    anchoredPopover.showPopover({ source });
    initializePopoverMotionOriginFromAnchor(popover, source);
}
