const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let pendingPageNavigation = false;
let pendingPageLink = null;
function translate(x, y) {
    return `translate3d(${x}px, ${y}px, 0)`;
}
function findPageTarget(root, page) {
    if (!page)
        return null;
    return Array.from(root.querySelectorAll("[data-page-number]"))
        .find((item) => item.dataset.pageNumber === page) || null;
}
function springFrames(fromX, fromY, toX, toY) {
    const stiffness = 300;
    const damping = 30;
    const mass = 1;
    const omega0 = Math.sqrt(stiffness / mass);
    const dampingRatio = damping / (2 * Math.sqrt(stiffness * mass));
    const omegaD = omega0 * Math.sqrt(1 - dampingRatio * dampingRatio);
    const frames = [];
    const steps = 24;
    const duration = 0.52;
    for (let index = 0; index <= steps; index++) {
        const progress = index / steps;
        const time = progress * duration;
        const decay = Math.exp(-dampingRatio * omega0 * time);
        const response = 1 - decay * (Math.cos(omegaD * time) +
            (dampingRatio * omega0 / omegaD) * Math.sin(omegaD * time));
        frames.push({
            offset: progress,
            transform: translate(fromX + (toX - fromX) * response, fromY + (toY - fromY) * response),
        });
    }
    frames[frames.length - 1] = { offset: 1, transform: translate(toX, toY) };
    return frames;
}
function setIndicatorPosition(root, target, animate) {
    const indicator = root.querySelector("[data-gallery-page-indicator]");
    if (!indicator)
        return;
    const rootRect = root.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const indicatorRect = indicator.getBoundingClientRect();
    const ready = root.dataset.galleryPaginationReady === "true";
    const fromX = ready ? indicatorRect.left - rootRect.left : targetRect.left - rootRect.left;
    const fromY = ready ? indicatorRect.top - rootRect.top : targetRect.top - rootRect.top;
    const toX = targetRect.left - rootRect.left;
    const toY = targetRect.top - rootRect.top;
    const moved = Math.abs(fromX - toX) > 0.5 || Math.abs(fromY - toY) > 0.5;
    indicator.getAnimations().forEach((animation) => animation.cancel());
    root.querySelectorAll("[data-gallery-page-indicator-ghost]").forEach((ghost) => ghost.remove());
    if (!ready || !animate || !moved) {
        indicator.animate([{ transform: translate(toX, toY), opacity: 1 }], {
            duration: 0,
            fill: "forwards",
        });
        root.dataset.galleryPaginationReady = "true";
        return;
    }
    if (reduceMotion.matches) {
        const ghost = document.createElement("span");
        ghost.className = "gallery-pagination-indicator gallery-pagination-indicator--ghost";
        ghost.dataset.galleryPageIndicatorGhost = "true";
        ghost.setAttribute("aria-hidden", "true");
        root.append(ghost);
        ghost.animate([{ transform: translate(fromX, fromY), opacity: 1 }, {
                transform: translate(fromX, fromY),
                opacity: 0,
            }], { duration: 180, easing: "ease-out", fill: "forwards" })
            .addEventListener("finish", () => ghost.remove(), { once: true });
        indicator.animate([{ transform: translate(toX, toY), opacity: 0 }, {
                transform: translate(toX, toY),
                opacity: 1,
            }], { duration: 180, easing: "ease-out", fill: "forwards" });
    }
    else {
        indicator.animate(springFrames(fromX, fromY, toX, toY), {
            duration: 520,
            easing: "linear",
            fill: "forwards",
        });
    }
    root.dataset.galleryPaginationReady = "true";
}
function syncPagination(root, animate = false) {
    const links = root.querySelector("#gallery-pagination-links");
    if (!links)
        return;
    const pageCount = Number(links.dataset.pageCount || 0);
    const hidden = pageCount < 2;
    root.hidden = hidden;
    const bar = root.closest("#gallery-pagination-bar");
    if (bar)
        bar.hidden = hidden;
    const current = root.querySelector("[aria-current='page'][data-page-number]");
    if (current)
        setIndicatorPosition(root, current, animate);
}
function paginationRoots() {
    return Array.from(document.querySelectorAll("[data-gallery-pagination]"));
}
document.querySelectorAll("[data-gallery-pagination]").forEach((root) => {
    syncPagination(root);
});
document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest("a[data-gallery-page-link], a[data-gallery-page-destination]");
    if (!anchor)
        return;
    const root = anchor.closest("[data-gallery-pagination]");
    if (!root)
        return;
    const destination = anchor.dataset.galleryPageDestination || anchor.dataset.pageNumber;
    const pageTarget = findPageTarget(root, destination);
    if (!pageTarget)
        return;
    pendingPageNavigation = true;
    pendingPageLink = anchor;
    // Previous/Next destinations may be hidden in the compact mobile control.
    // Let the refreshed current-page link drive the indicator after the swap.
    if (anchor.dataset.pageNumber)
        setIndicatorPosition(root, pageTarget, true);
});
document.body.addEventListener("htmx:oobAfterSwap", (event) => {
    const detail = event.detail;
    if (detail?.target?.id !== "gallery-pagination-links")
        return;
    paginationRoots().forEach((root) => syncPagination(root, true));
});
document.body.addEventListener("htmx:afterSwap", (event) => {
    const detail = event.detail;
    if (detail?.target?.id === "content-region") {
        paginationRoots().forEach((root) => {
            root.dataset.galleryPaginationReady = "false";
            syncPagination(root);
        });
        return;
    }
    if (detail?.target?.id !== "gallery-grid")
        return;
    if (!pendingPageNavigation) {
        paginationRoots().forEach((root) => syncPagination(root));
        return;
    }
    const grid = document.getElementById("gallery-grid");
    if (grid) {
        grid.focus({ preventScroll: true });
        grid.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth", block: "start" });
    }
    pendingPageNavigation = false;
    pendingPageLink = null;
});
function restorePageNavigation() {
    if (!pendingPageNavigation)
        return;
    pendingPageNavigation = false;
    if (pendingPageLink?.isConnected)
        pendingPageLink.focus({ preventScroll: true });
    pendingPageLink = null;
    paginationRoots().forEach((root) => syncPagination(root));
}
document.body.addEventListener("htmx:responseError", restorePageNavigation);
document.body.addEventListener("htmx:sendError", restorePageNavigation);
document.body.addEventListener("htmx:historyRestore", () => {
    pendingPageNavigation = false;
    pendingPageLink = null;
    paginationRoots().forEach((root) => {
        root.dataset.galleryPaginationReady = "false";
        syncPagination(root);
    });
});
window.addEventListener("resize", () => {
    window.requestAnimationFrame(() => paginationRoots().forEach((root) => syncPagination(root)));
});
export {};
