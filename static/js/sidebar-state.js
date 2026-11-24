"use strict";
(() => {
    let collapsed = false;
    try {
        collapsed = localStorage.getItem("local-design-library-sidebar") === "true";
    }
    catch (_) { }
    document.documentElement.dataset.sidebarCollapsed = String(collapsed);
})();
