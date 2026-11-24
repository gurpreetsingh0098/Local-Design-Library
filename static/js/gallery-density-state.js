"use strict";
(() => {
    const available = new Set(["roomy", "comfortable", "compact"]);
    let density = "comfortable";
    try {
        const saved = localStorage.getItem("local-design-library-density");
        if (available.has(saved))
            density = saved;
    }
    catch (_) { }
    document.documentElement.dataset.galleryDensity = density;
})();
