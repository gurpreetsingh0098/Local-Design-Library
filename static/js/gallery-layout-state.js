"use strict";
function isGalleryLayout(value) {
    return value === "masonry" || value === "grid";
}
(() => {
    const root = document.documentElement;
    const storageKey = "local-design-library-gallery-layout";
    let layout = "masonry";
    try {
        const saved = localStorage.getItem(storageKey);
        if (isGalleryLayout(saved))
            layout = saved;
    }
    catch (_) { }
    root.dataset.galleryLayout = layout;
    const syncControls = () => {
        const active = root.dataset.galleryLayout === "grid" ? "grid" : "masonry";
        document.querySelectorAll("[data-gallery-layout-option]").forEach((button) => {
            button.setAttribute("aria-pressed", String(button.dataset.galleryLayoutOption === active));
        });
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", syncControls, { once: true });
    }
    else {
        syncControls();
    }
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest("[data-gallery-layout-option]");
        if (!button)
            return;
        const next = button.dataset.galleryLayoutOption;
        if (next !== "masonry" && next !== "grid")
            return;
        root.dataset.galleryLayout = next;
        try {
            localStorage.setItem(storageKey, next);
        }
        catch (_) { }
        syncControls();
        document.dispatchEvent(new Event("folio:gallery-layout-change"));
    });
    document.addEventListener("htmx:afterSwap", syncControls);
    window.addEventListener("pageshow", syncControls);
    window.addEventListener("storage", (event) => {
        if (event.key !== storageKey)
            return;
        if (event.newValue !== "masonry" && event.newValue !== "grid")
            return;
        root.dataset.galleryLayout = event.newValue;
        syncControls();
        document.dispatchEvent(new Event("folio:gallery-layout-change"));
    });
})();
