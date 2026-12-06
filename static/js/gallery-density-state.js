"use strict";
function isGalleryDensity(value) {
    return value === "roomy" || value === "comfortable" || value === "compact";
}
(() => {
    let density = "comfortable";
    try {
        const saved = localStorage.getItem("local-design-library-density");
        if (isGalleryDensity(saved))
            density = saved;
    }
    catch (_) { }
    document.documentElement.dataset.galleryDensity = density;
})();
