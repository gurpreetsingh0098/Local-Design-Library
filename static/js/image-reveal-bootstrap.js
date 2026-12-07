"use strict";
// This classic script runs before the gallery stylesheet is discovered.
(() => {
    const root = document.documentElement;
    const supportsReveal = typeof window.IntersectionObserver === "function";
    const reducedMotion = typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!supportsReveal || reducedMotion)
        return;
    // The stylesheet may hide server-marked pending thumbnails only after this opt-in.
    root.dataset.thumbnailReveal = "pending";
    const settleUnclaimedThumbnails = () => {
        if (root.dataset.thumbnailReveal !== "pending")
            return;
        delete root.dataset.thumbnailReveal;
        document.querySelectorAll('img[data-image-reveal-id][data-image-reveal-state="pending"]').forEach((image) => {
            image.dataset.imageRevealState = "fallback";
        });
    };
    // If the deferred app controller never initializes, restore the images at DOM ready.
    document.addEventListener("DOMContentLoaded", settleUnclaimedThumbnails, { once: true });
})();
