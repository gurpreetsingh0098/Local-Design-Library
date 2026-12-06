"use strict";
// Resolve the saved appearance before stylesheets can paint the default theme.
(() => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    let theme = prefersDark ? "dark" : "light";
    try {
        const savedTheme = window.localStorage.getItem("local-design-library-theme");
        if (savedTheme === "light" || savedTheme === "dark")
            theme = savedTheme;
    }
    catch (_) { }
    document.documentElement.dataset.theme = theme;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta)
        themeMeta.content = theme === "dark" ? "#08090A" : "#F8F8F8";
})();
