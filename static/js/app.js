import { clampPan, navigationSide, panLimits, preserveZoomAnchor } from './inspector-geometry.js';
import { appendGalleryFilterParams, cleanGalleryLocation, galleryFilterParameterNames, galleryFilterParamsFromFormData } from './gallery-filter-state.js';
import { inspectorNavigationDirection } from './inspector-navigation.js';
import { initNotifications } from './notifications.js';
import { inspectorPreviewState } from './inspector-preview.js';
import { initializePopoverMotionOriginFromAnchor, restartPopoverMotionFromOrigin, showPopoverFromAnchor } from './popover-motion.js';
import { settleThumbnailRevealForSharedTransition, setupThumbnailImageReveal } from './image-reveal.js';
(() => {
    const initialShell = document.getElementById("app-shell");
    if (!initialShell)
        return;
    let shell = initialShell;
    let sidebar = document.getElementById("library-sidebar");
    let mainColumn = document.querySelector(".main-column");
    let dialog = document.getElementById("inspector");
    let inspectorOpenedViaHtmx = false;
    let inspectorBackgroundUrl = null;
    let inspectorViewerUrl = null;
    let pendingInspectorNavigationUrl = null;
    let inspectorSharedImageOrigin = null;
    let pendingAddFolderFocusReturn = false;
    let pendingSourceActionFocus = null;
    let inspectorNavPointer = null;
    let searchInput = document.getElementById("global-search");
    let categoryInput = document.getElementById("search-category");
    let sortInput = document.getElementById("search-sort");
    let themeButton = document.querySelector("[data-theme-toggle]");
    const mobileQuery = window.matchMedia("(max-width: 760px)");
    const activeSidebarToggle = () => document.querySelector(mobileQuery.matches ? ".sidebar-mobile-toggle" : ".sidebar-collapse-toggle");
    let sidebarButton = activeSidebarToggle();
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    let pendingNativePopoverToggle = null;
    function nativePopoverWasOpenBeforeTriggerClick(trigger, popover, event) {
        const pending = pendingNativePopoverToggle;
        pendingNativePopoverToggle = null;
        return event.detail > 0 && pending?.trigger === trigger
            ? pending.wasOpen
            : popover.matches(":popover-open");
    }
    // Native auto popovers light-dismiss on pointerdown, before the click event.
    // Capture the pre-dismiss state so a second trigger click still toggles closed.
    // Also close ordinary auto-dismiss details menus on outside pointer presses.
    // Measure each Filters panel once. Reopens retain their primed entry guard for
    // the entire open state so native @starting-style cannot restart the transition.
    const initializedGalleryFilterPanels = new WeakSet();
    function initializeGalleryFilterPanelMotion(disclosure) {
        if (!disclosure.open)
            return;
        const trigger = disclosure.querySelector(":scope > .gallery-filter-trigger");
        const panel = disclosure.querySelector(":scope > .gallery-filter-form--panel");
        if (!trigger || !panel || initializedGalleryFilterPanels.has(panel))
            return;
        initializePopoverMotionOriginFromAnchor(panel, trigger);
        initializedGalleryFilterPanels.add(panel);
    }
    function initializeOpenGalleryFilterPanels(root = document) {
        const disclosures = [];
        if (root instanceof HTMLDetailsElement && root.matches("details.gallery-filter-disclosure--panel")) {
            disclosures.push(root);
        }
        root.querySelectorAll("details.gallery-filter-disclosure--panel[open]")
            .forEach((disclosure) => disclosures.push(disclosure));
        disclosures.forEach((disclosure) => initializeGalleryFilterPanelMotion(disclosure));
    }
    // Capture before <summary>'s built-in activation: its later asynchronous
    // toggle event is too late to seed the panel's entry frame without a flash.
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest("details.gallery-filter-disclosure--panel > .gallery-filter-trigger");
        const disclosure = trigger?.parentElement;
        if (!(disclosure instanceof HTMLDetailsElement) || disclosure.open)
            return;
        const panel = disclosure.querySelector(":scope > .gallery-filter-form--panel");
        if (panel && initializedGalleryFilterPanels.has(panel)) {
            // Suppress @starting-style for this open state. The guard is removed only
            // after the disclosure closes, never midway through its entrance.
            restartPopoverMotionFromOrigin(panel);
        }
    }, true);
    document.addEventListener("pointerdown", (event) => {
        pendingNativePopoverToggle = null;
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest("[data-project-action-trigger], [data-gallery-sort-trigger], [data-account-trigger]");
        if (trigger) {
            const popoverId = trigger.getAttribute("aria-controls");
            const popover = popoverId ? document.getElementById(popoverId) : null;
            if (popover instanceof HTMLElement) {
                pendingNativePopoverToggle = { trigger, wasOpen: popover.matches(":popover-open") };
            }
        }
        const node = event.target;
        if (!(node instanceof Node))
            return;
        document.querySelectorAll("details[data-auto-dismiss][open]").forEach((dropdown) => {
            if (!dropdown.contains(node))
                dropdown.open = false;
        });
    }, true);
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape")
            return;
        const accountPopover = document.querySelector("[data-account-popover]");
        const accountTrigger = document.querySelector("[data-account-trigger]");
        if (accountPopover?.matches(":popover-open") && accountTrigger) {
            accountPopover.hidePopover();
            accountTrigger.setAttribute("aria-expanded", "false");
            accountTrigger.focus({ preventScroll: true });
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const openDropdowns = Array.from(document.querySelectorAll("details[data-auto-dismiss][open]"));
        if (!openDropdowns.length)
            return;
        const focusedDropdown = openDropdowns.find((dropdown) => dropdown.contains(document.activeElement));
        const dropdown = focusedDropdown || openDropdowns[openDropdowns.length - 1];
        dropdown.open = false;
        dropdown.querySelector(":scope > summary")?.focus();
        event.preventDefault();
        event.stopPropagation();
    }, true);
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const accountTrigger = target?.closest("[data-account-trigger]");
        if (accountTrigger) {
            const popoverId = accountTrigger.getAttribute("aria-controls");
            const popover = popoverId ? document.getElementById(popoverId) : null;
            if (popover instanceof HTMLElement) {
                const wasOpen = nativePopoverWasOpenBeforeTriggerClick(accountTrigger, popover, event);
                if (wasOpen) {
                    if (popover.matches(":popover-open"))
                        popover.hidePopover();
                }
                else if (!popover.matches(":popover-open")) {
                    showPopoverFromAnchor(popover, accountTrigger);
                }
                accountTrigger.setAttribute("aria-expanded", String(popover.matches(":popover-open")));
            }
            return;
        }
        const actionTrigger = target?.closest("[data-project-action-trigger]");
        if (actionTrigger) {
            const popoverId = actionTrigger.getAttribute("aria-controls");
            const popover = popoverId ? document.getElementById(popoverId) : null;
            if (popover instanceof HTMLElement) {
                const wasOpen = nativePopoverWasOpenBeforeTriggerClick(actionTrigger, popover, event);
                if (wasOpen) {
                    if (popover.matches(":popover-open"))
                        popover.hidePopover();
                }
                else if (!popover.matches(":popover-open")) {
                    showPopoverFromAnchor(popover, actionTrigger);
                }
                actionTrigger.setAttribute("aria-expanded", String(popover.matches(":popover-open")));
            }
            return;
        }
        const colorTrigger = target?.closest(".project-change-color-trigger");
        if (colorTrigger) {
            const popoverId = colorTrigger.getAttribute("aria-controls");
            const popover = popoverId ? document.getElementById(popoverId) : null;
            if (popover instanceof HTMLElement && !popover.matches(":popover-open")) {
                showPopoverFromAnchor(popover, colorTrigger);
            }
            colorTrigger.setAttribute("aria-expanded", String(Boolean(popover?.matches(":popover-open"))));
            return;
        }
        const closeControl = target?.closest("[data-gallery-filter-close]");
        if (!closeControl)
            return;
        const disclosure = closeControl.closest("details.gallery-filter-disclosure--panel");
        if (!(disclosure instanceof HTMLDetailsElement))
            return;
        disclosure.open = false;
        disclosure.querySelector(":scope > summary")?.focus();
    });
    document.addEventListener("toggle", (event) => {
        const target = event.target;
        if (target instanceof HTMLDetailsElement && target.matches("details.gallery-filter-disclosure--panel")) {
            const panel = target.querySelector(":scope > .gallery-filter-form--panel");
            if (!target.open) {
                panel?.removeAttribute("data-popover-origin-initializing");
                panel?.removeAttribute("data-gallery-filter-reopening");
                return;
            }
            initializeGalleryFilterPanelMotion(target);
            return;
        }
        if (!(target instanceof HTMLElement))
            return;
        if (target.hasAttribute("data-account-popover")) {
            document.querySelector("[data-account-trigger]")
                ?.setAttribute("aria-expanded", String(target.matches(":popover-open")));
            return;
        }
        if (!target.hasAttribute("data-project-popover"))
            return;
        const trigger = target.hasAttribute("data-project-color-popover")
            ? target.parentElement?.querySelector(".project-change-color-trigger")
            : target.parentElement?.querySelector("[data-project-action-trigger]");
        trigger?.setAttribute("aria-expanded", String(target.matches(":popover-open")));
    }, true);
    initializeOpenGalleryFilterPanels();
    let savedProjectsExpanded = null;
    let pendingProjectPinId = null;
    let pendingProjectSidebarPositions = null;
    let pendingProjectPickerPositions = null;
    let pendingProjectPickerPinId = null;
    let pendingProjectSidebarFocus = null;
    let projectColorCloseTimer = null;
    try {
        savedProjectsExpanded = localStorage.getItem("local-design-library-projects-expanded");
    }
    catch (_) { }
    const projectColorStylesheet = document.getElementById("project-color-stylesheet");
    const notifications = initNotifications(showPopoverFromAnchor);
    const inspectorDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
    // The server-rendered hidden input remains the form value and HTMX trigger.
    // The visible combobox is a small, keyboard-complete listbox presentation.
    let gallerySortActiveIndex = -1;
    let gallerySortTypeahead = "";
    let gallerySortTypeaheadTimer = null;
    function gallerySortOptions() {
        return Array.from(document.querySelectorAll("[data-gallery-sort-option]"));
    }
    function setGallerySortActive(index) {
        const options = gallerySortOptions();
        if (!options.length)
            return;
        gallerySortActiveIndex = Math.max(0, Math.min(index, options.length - 1));
        options.forEach((option, optionIndex) => {
            option.dataset.active = String(optionIndex === gallerySortActiveIndex);
        });
        const trigger = document.querySelector("[data-gallery-sort-trigger]");
        const active = options[gallerySortActiveIndex];
        if (trigger && active?.id)
            trigger.setAttribute("aria-activedescendant", active.id);
        active?.scrollIntoView({ block: "nearest" });
    }
    function syncGallerySortControl() {
        const input = document.querySelector("[data-gallery-sort]");
        const trigger = document.querySelector("[data-gallery-sort-trigger]");
        const value = document.querySelector("[data-gallery-sort-value]");
        if (!input || !trigger || !value)
            return;
        const options = gallerySortOptions();
        const selected = options.find((option) => option.dataset.value === input.value);
        if (!selected)
            return;
        const label = selected.querySelector("span")?.textContent?.trim() || selected.textContent.trim();
        value.textContent = label;
        options.forEach((option) => {
            const isSelected = option === selected;
            option.setAttribute("aria-selected", String(isSelected));
        });
    }
    function openGallerySort(trigger, preferredIndex) {
        const popup = document.getElementById("gallery-sort-options");
        if (!popup)
            return;
        if (!popup.matches(":popover-open")) {
            showPopoverFromAnchor(popup, trigger);
        }
        trigger.setAttribute("aria-expanded", "true");
        const input = document.querySelector("[data-gallery-sort]");
        const options = gallerySortOptions();
        const selectedIndex = options.findIndex((option) => option.dataset.value === input?.value);
        setGallerySortActive(preferredIndex ?? Math.max(0, selectedIndex));
    }
    function closeGallerySort(restoreFocus = false) {
        const popup = document.getElementById("gallery-sort-options");
        const trigger = document.querySelector("[data-gallery-sort-trigger]");
        if (popup?.matches(":popover-open"))
            popup.hidePopover();
        trigger?.setAttribute("aria-expanded", "false");
        trigger?.removeAttribute("aria-activedescendant");
        gallerySortActiveIndex = -1;
        gallerySortOptions().forEach((option) => { option.dataset.active = "false"; });
        if (restoreFocus)
            trigger?.focus({ preventScroll: true });
    }
    function animateGallerySortValue() {
        const value = document.querySelector("[data-gallery-sort-value]");
        if (!value || window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
            typeof value.animate !== "function")
            return;
        value.animate([
            { opacity: 0.3, filter: "blur(3px)", transform: "translateY(6px)" },
            { opacity: 1, filter: "blur(0)", transform: "translateY(0)" },
        ], { duration: 230, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    function selectGallerySortOption(option) {
        const value = option.dataset.value;
        const input = document.querySelector("[data-gallery-sort]");
        if (!value || !input)
            return;
        const changed = input.value !== value;
        input.value = value;
        syncGallerySortControl();
        animateGallerySortValue();
        closeGallerySort();
        if (changed)
            input.dispatchEvent(new Event("change", { bubbles: true }));
    }
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest("[data-gallery-sort-trigger]");
        if (trigger) {
            const popup = document.getElementById("gallery-sort-options");
            if (popup) {
                if (nativePopoverWasOpenBeforeTriggerClick(trigger, popup, event))
                    closeGallerySort();
                else
                    openGallerySort(trigger);
            }
            return;
        }
        const option = target?.closest("[data-gallery-sort-option]");
        if (option)
            selectGallerySortOption(option);
    });
    document.addEventListener("pointerover", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const option = target?.closest("[data-gallery-sort-option]");
        if (!option)
            return;
        const index = gallerySortOptions().indexOf(option);
        if (index >= 0)
            setGallerySortActive(index);
    });
    document.addEventListener("keydown", (event) => {
        const trigger = event.target instanceof Element
            ? event.target.closest("[data-gallery-sort-trigger]")
            : null;
        if (!trigger)
            return;
        const popup = document.getElementById("gallery-sort-options");
        const isOpen = !!popup?.matches(":popover-open");
        const options = gallerySortOptions();
        if (!options.length)
            return;
        if (!isOpen && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            openGallerySort(trigger, event.key === "ArrowUp" ? options.length - 1 : undefined);
            return;
        }
        if (!isOpen)
            return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const current = gallerySortActiveIndex < 0 ? 0 : gallerySortActiveIndex;
            setGallerySortActive((current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
        }
        else if (event.key === "Home") {
            event.preventDefault();
            setGallerySortActive(0);
        }
        else if (event.key === "End") {
            event.preventDefault();
            setGallerySortActive(options.length - 1);
        }
        else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (options[gallerySortActiveIndex])
                selectGallerySortOption(options[gallerySortActiveIndex]);
        }
        else if (event.key === "Escape") {
            event.preventDefault();
            closeGallerySort(true);
        }
        else if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
            gallerySortTypeahead += event.key.toLocaleLowerCase();
            if (gallerySortTypeaheadTimer !== null)
                window.clearTimeout(gallerySortTypeaheadTimer);
            gallerySortTypeaheadTimer = window.setTimeout(() => {
                gallerySortTypeahead = "";
                gallerySortTypeaheadTimer = null;
            }, 700);
            const match = options.findIndex((option) => (option.querySelector("span")?.textContent || "").trim().toLocaleLowerCase().startsWith(gallerySortTypeahead));
            if (match >= 0) {
                event.preventDefault();
                setGallerySortActive(match);
            }
        }
    });
    document.addEventListener("toggle", (event) => {
        const popup = event.target;
        if (!(popup instanceof HTMLElement) || !popup.hasAttribute("data-gallery-sort-options"))
            return;
        const trigger = document.querySelector("[data-gallery-sort-trigger]");
        const isOpen = popup.matches(":popover-open");
        trigger?.setAttribute("aria-expanded", String(isOpen));
        if (!isOpen)
            trigger?.removeAttribute("aria-activedescendant");
    }, true);
    syncGallerySortControl();
    function formatInspectorDates(root) {
        if (!root)
            return;
        const elements = [];
        if (root instanceof Element && root.matches("[data-local-date]"))
            elements.push(root);
        if (typeof root.querySelectorAll === "function")
            elements.push(...root.querySelectorAll("[data-local-date]"));
        elements.forEach((element) => {
            const date = new Date(element.getAttribute("datetime") || "");
            if (Number.isFinite(date.getTime()))
                element.textContent = inspectorDateFormatter.format(date);
        });
    }
    formatInspectorDates(document);
    // CSS columns fill each vertical column before moving to the next one.
    // Use row-flowing CSS Grid instead, measuring each card and spanning enough
    // small grid tracks to retain the masonry appearance without reordering the
    // gallery's left-to-right DOM reading order.
    const galleryMasonryObservers = new WeakMap();
    const galleryMasonryFrames = new WeakMap();
    function scheduleGalleryMasonryLayout(grid) {
        if (!grid?.isConnected || galleryMasonryFrames.has(grid))
            return;
        const frame = window.requestAnimationFrame(() => {
            galleryMasonryFrames.delete(grid);
            if (!grid.isConnected || !grid.classList.contains("is-masonry"))
                return;
            const styles = window.getComputedStyle(grid);
            const trackHeight = Number.parseFloat(styles.gridAutoRows);
            const rowGap = Number.parseFloat(styles.rowGap) || 0;
            if (!Number.isFinite(trackHeight) || trackHeight <= 0)
                return;
            Array.from(grid.children).forEach((tile) => {
                if (!tile.classList.contains("image-tile"))
                    return;
                const height = tile.getBoundingClientRect().height;
                if (!Number.isFinite(height) || height <= 0)
                    return;
                const span = Math.max(1, Math.ceil((height + rowGap) / (trackHeight + rowGap)));
                if (tile.style.getPropertyValue("--gallery-row-span") !== String(span)) {
                    tile.style.setProperty("--gallery-row-span", String(span));
                }
            });
        });
        galleryMasonryFrames.set(grid, frame);
    }
    function setupGalleryMasonry(grid) {
        if (!grid)
            return;
        if (typeof ResizeObserver !== "function") {
            // The fallback is a normal row-major CSS Grid with natural row heights.
            grid.classList.remove("is-masonry");
            return;
        }
        grid.classList.add("is-masonry");
        let observer = galleryMasonryObservers.get(grid);
        if (!observer) {
            observer = new ResizeObserver(() => scheduleGalleryMasonryLayout(grid));
            galleryMasonryObservers.set(grid, observer);
        }
        Array.from(grid.children).forEach((tile) => {
            if (!tile.classList.contains("image-tile"))
                return;
            // A history snapshot can preserve old DOM data attributes after its
            // original ResizeObserver has been discarded. Observe unconditionally:
            // calling observe twice for the same target is safe and idempotent.
            delete tile.dataset.masonryObserved;
            observer.observe(tile);
        });
        scheduleGalleryMasonryLayout(grid);
    }
    const categoryRailObservers = new WeakMap();
    const categoryRailScrollListeners = new WeakMap();
    const categoryRailResizeListeners = new WeakMap();
    function updateGalleryCategoryRail(rail) {
        const scroll = rail.querySelector(".gallery-category-scroll");
        if (!scroll)
            return;
        const maxScroll = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
        const hasOverflow = maxScroll > 1;
        const canScrollStart = hasOverflow && scroll.scrollLeft > 1;
        const canScrollEnd = hasOverflow && scroll.scrollLeft < maxScroll - 1;
        rail.dataset.hasOverflow = String(hasOverflow);
        rail.dataset.canScrollStart = String(canScrollStart);
        rail.dataset.canScrollEnd = String(canScrollEnd);
        rail.querySelectorAll("[data-category-scroll]").forEach((button) => {
            button.disabled = button.dataset.categoryScroll === "left" ? !canScrollStart : !canScrollEnd;
        });
    }
    function setupGalleryCategoryRails(root = document) {
        const rails = [
            ...(root instanceof HTMLElement && root.matches(".gallery-category-rail") ? [root] : []),
            ...Array.from(root.querySelectorAll(".gallery-category-rail")),
        ];
        rails.forEach((rail) => {
            const scroll = rail.querySelector(".gallery-category-scroll");
            if (!scroll || categoryRailScrollListeners.has(rail))
                return;
            const onScroll = () => updateGalleryCategoryRail(rail);
            scroll.addEventListener("scroll", onScroll, { passive: true });
            categoryRailScrollListeners.set(rail, onScroll);
            if (typeof ResizeObserver === "function") {
                const observer = new ResizeObserver(() => updateGalleryCategoryRail(rail));
                observer.observe(scroll);
                const track = rail.querySelector(".gallery-category-track");
                if (track)
                    observer.observe(track);
                categoryRailObservers.set(rail, observer);
            }
            else {
                const onResize = () => updateGalleryCategoryRail(rail);
                window.addEventListener("resize", onResize);
                categoryRailResizeListeners.set(rail, onResize);
            }
            updateGalleryCategoryRail(rail);
        });
    }
    function disconnectGalleryCategoryRails(root) {
        const rails = [
            ...(root instanceof HTMLElement && root.matches(".gallery-category-rail") ? [root] : []),
            ...Array.from(root.querySelectorAll(".gallery-category-rail")),
        ];
        rails.forEach((rail) => {
            categoryRailObservers.get(rail)?.disconnect();
            categoryRailObservers.delete(rail);
            const scroll = rail.querySelector(".gallery-category-scroll");
            const onScroll = categoryRailScrollListeners.get(rail);
            if (scroll && onScroll)
                scroll.removeEventListener("scroll", onScroll);
            categoryRailScrollListeners.delete(rail);
            const onResize = categoryRailResizeListeners.get(rail);
            if (onResize)
                window.removeEventListener("resize", onResize);
            categoryRailResizeListeners.delete(rail);
        });
    }
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest("[data-category-scroll]");
        const rail = button?.closest(".gallery-category-rail");
        const scroll = rail?.querySelector(".gallery-category-scroll");
        if (!button || button.disabled || !scroll)
            return;
        const direction = button.dataset.categoryScroll === "left" ? -1 : 1;
        scroll.scrollBy({ left: direction * Math.max(160, scroll.clientWidth * 0.75), behavior: "auto" });
    });
    function disconnectGalleryMasonry(grid) {
        if (!grid)
            return;
        galleryMasonryObservers.get(grid)?.disconnect();
        galleryMasonryObservers.delete(grid);
        const frame = galleryMasonryFrames.get(grid);
        if (frame !== undefined)
            window.cancelAnimationFrame(frame);
        galleryMasonryFrames.delete(grid);
    }
    function refreshProjectColorStylesheet() {
        if (projectColorStylesheet)
            projectColorStylesheet.href = "/project-colors.css?v=" + Date.now();
    }
    shell.dataset.sidebarOpen = "false";
    function updateThemeLabel() {
        const dark = document.documentElement.dataset.theme === "dark";
        const label = dark ? "Switch to light appearance" : "Switch to dark appearance";
        themeButton?.setAttribute("aria-label", label);
        themeButton?.setAttribute("aria-pressed", String(dark));
        if (themeButton)
            themeButton.title = label;
        if (themeMeta)
            themeMeta.content = getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim();
    }
    function updateSidebarLabel() {
        const mobileOpen = mobileQuery.matches && shell.dataset.sidebarOpen === "true";
        const collapsed = document.documentElement.dataset.sidebarCollapsed === "true";
        const label = mobileQuery.matches
            ? (mobileOpen ? "Close navigation" : "Open navigation")
            : (collapsed ? "Expand navigation" : "Collapse navigation");
        sidebarButton = activeSidebarToggle();
        sidebarButton?.setAttribute("aria-controls", "library-sidebar");
        sidebarButton?.setAttribute("aria-expanded", String(mobileQuery.matches ? mobileOpen : !collapsed));
        sidebarButton?.setAttribute("aria-label", label);
        if (sidebarButton) {
            sidebarButton.title = label;
            const icon = sidebarButton.querySelector(".material-symbols-outlined");
            if (icon)
                icon.textContent = mobileQuery.matches
                    ? (mobileOpen ? "close" : "menu")
                    : (collapsed ? "left_panel_open" : "left_panel_close");
        }
        if (mainColumn)
            mainColumn.inert = mobileOpen;
        document.documentElement.toggleAttribute("data-mobile-navigation-open", mobileOpen);
        if (!mobileOpen && sidebar?.contains(document.activeElement))
            sidebarButton?.focus();
    }
    function setMobileSidebarOpen(open) {
        if (!mobileQuery.matches)
            return;
        shell.dataset.sidebarOpen = String(open);
        updateSidebarLabel();
        if (open) {
            window.requestAnimationFrame(() => {
                if (!mobileQuery.matches || shell.dataset.sidebarOpen !== "true")
                    return;
                sidebar?.querySelector("[data-sidebar-close]:not([aria-hidden]), .sidebar-nav a[href], .sidebar-nav button:not([disabled]), .sidebar-nav input:not([disabled])")?.focus();
            });
        }
        else {
            sidebarButton?.focus();
        }
    }
    document.addEventListener("click", (event) => {
        if (!(event.target instanceof Element))
            return;
        const themeControl = event.target.closest("[data-theme-toggle]");
        if (themeControl instanceof HTMLButtonElement) {
            themeButton = themeControl;
            const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
            document.documentElement.dataset.theme = next;
            updateThemeLabel();
            try {
                localStorage.setItem("local-design-library-theme", next);
            }
            catch (_) { }
            return;
        }
        const sidebarControl = event.target.closest("[data-sidebar-toggle]");
        if (sidebarControl instanceof HTMLButtonElement) {
            sidebarButton = sidebarControl;
            if (mobileQuery.matches) {
                setMobileSidebarOpen(shell.dataset.sidebarOpen !== "true");
            }
            else {
                const next = document.documentElement.dataset.sidebarCollapsed !== "true";
                document.documentElement.dataset.sidebarCollapsed = String(next);
                try {
                    localStorage.setItem("local-design-library-sidebar", String(next));
                }
                catch (_) { }
                updateSidebarLabel();
            }
            return;
        }
        if (event.target.closest("[data-sidebar-close]"))
            setMobileSidebarOpen(false);
    });
    function currentGalleryFilterParams() {
        const form = document.querySelector("#content-region [data-gallery-state-form]");
        return galleryFilterParamsFromFormData(form ? new FormData(form) : null);
    }
    function updateCategoryLinks() {
        const current = new URL(location.href);
        const filterParams = currentGalleryFilterParams();
        const activeCategory = current.searchParams.get("category") || categoryInput?.value || "";
        const query = searchInput ? searchInput.value.trim() : current.searchParams.get("q") || "";
        const requestedSort = current.searchParams.get("sort") || sortInput?.value || "name";
        const sort = ["name", "name_desc", "changed", "size"].includes(requestedSort) ? requestedSort : "name";
        if (categoryInput)
            categoryInput.value = activeCategory;
        document.querySelectorAll(".category-link").forEach((link) => {
            const category = new URL(link.href, location.origin).searchParams.get("category") || "";
            const full = new URL("/", location.origin);
            const partial = new URL("/gallery", location.origin);
            if (category) {
                full.searchParams.set("category", category);
                partial.searchParams.set("category", category);
            }
            if (query) {
                full.searchParams.set("q", query);
                partial.searchParams.set("q", query);
            }
            if (sort !== "name") {
                full.searchParams.set("sort", sort);
                partial.searchParams.set("sort", sort);
            }
            appendGalleryFilterParams(partial.searchParams, filterParams);
            link.href = full.pathname + full.search;
            link.setAttribute("hx-get", partial.pathname + partial.search);
            link.setAttribute("hx-push-url", full.pathname + full.search);
            const selected = category === activeCategory;
            link.classList.toggle("is-active", selected);
            if (selected)
                link.setAttribute("aria-current", "page");
            else
                link.removeAttribute("aria-current");
        });
    }
    function syncFiltersFromLocation({ preserveSearchInput = false } = {}) {
        const current = new URL(location.href);
        const keepSearchDraft = preserveSearchInput && searchInput && document.activeElement === searchInput;
        if (searchInput && !keepSearchDraft)
            searchInput.value = current.searchParams.get("q") || "";
        if (categoryInput)
            categoryInput.value = current.searchParams.get("category") || "";
        const requestedSort = current.searchParams.get("sort") || "name";
        const sort = ["name", "name_desc", "changed", "size"].includes(requestedSort) ? requestedSort : "name";
        if (sortInput)
            sortInput.value = sort;
        // Copy applied filter values from the current gallery into global search.
        const filterParams = currentGalleryFilterParams();
        const searchForm = searchInput?.form;
        if (searchForm) {
            searchForm.querySelectorAll("[data-gallery-filter-state]").forEach((input) => input.remove());
            for (const name of galleryFilterParameterNames) {
                filterParams.getAll(name).forEach((value) => {
                    const input = document.createElement("input");
                    input.type = "hidden";
                    input.name = name;
                    input.value = value;
                    input.dataset.galleryFilterState = "true";
                    searchForm.append(input);
                });
            }
        }
        const sortValue = document.querySelector("[data-gallery-sort]");
        if (sortValue)
            sortValue.value = sort;
        syncGallerySortControl();
        updateCategoryLinks();
    }
    function pushCleanGalleryUrl() {
        const cleanUrl = document.getElementById("content-region")?.dataset.cleanUrl;
        if (!cleanUrl)
            return;
        const target = new URL(cleanUrl, location.origin);
        const currentPath = location.pathname + location.search;
        const targetPath = target.pathname + target.search;
        if (currentPath === targetPath)
            return;
        if (typeof window.htmx?.pushUrl === "function")
            window.htmx.pushUrl(targetPath);
        else
            history.pushState(history.state, "", targetPath);
    }
    function replaceLegacyGalleryUrl() {
        const isGalleryPage = location.pathname === "/" || location.pathname === "/gallery";
        const isImagePage = /^\/images\/\d+$/.test(location.pathname);
        if (!isGalleryPage && !isImagePage)
            return;
        const targetPath = cleanGalleryLocation(new URL(location.href));
        if (location.pathname + location.search + location.hash !== targetPath) {
            history.replaceState(history.state, "", targetPath);
        }
    }
    // Remove old filter keys without navigating or reloading. Image URLs keep
    // their image path and any non-filter query context.
    replaceLegacyGalleryUrl();
    function syncSettingsNavigation() {
        const settingsLink = document.querySelector(".source-manage");
        const onSettings = location.pathname.startsWith("/settings");
        settingsLink?.classList.toggle("is-active", onSettings);
        if (onSettings)
            settingsLink?.setAttribute("aria-current", "page");
        else
            settingsLink?.removeAttribute("aria-current");
        const section = document.getElementById("settings-panel-content")?.dataset.section;
        document.querySelectorAll(".settings-section-link").forEach((link) => {
            const active = link.dataset.settingsSection === section;
            link.classList.toggle("is-active", active);
            if (active)
                link.setAttribute("aria-current", "page");
            else
                link.removeAttribute("aria-current");
        });
        syncProjectsNavigation();
    }
    function syncProjectsNavigation() {
        const toggle = document.querySelector("[data-projects-toggle]");
        const list = document.getElementById("project-sidebar-list");
        if (toggle && list) {
            let expanded = savedProjectsExpanded !== "false";
            try {
                const stored = localStorage.getItem("local-design-library-projects-expanded");
                if (stored !== null)
                    expanded = stored !== "false";
            }
            catch (_) { }
            list.hidden = !expanded;
            toggle.setAttribute("aria-expanded", String(expanded));
            toggle.setAttribute("aria-label", expanded ? "Hide projects" : "Show projects");
            toggle.title = expanded ? "Hide projects" : "Show projects";
            const icon = toggle.querySelector(".material-symbols-outlined");
            if (icon)
                icon.textContent = expanded ? "expand_more" : "chevron_right";
        }
        const url = new URL(location.href);
        const match = location.pathname.match(/^\/projects\/(\d+)/);
        const activeId = match ? match[1] : (location.pathname.startsWith("/images/") ? url.searchParams.get("project_id") : null);
        document.querySelectorAll("[data-project-sidebar-link]").forEach((link) => {
            const active = Boolean(activeId && link.dataset.projectId === activeId);
            const row = link.closest(".sidebar-project-row");
            row?.classList.toggle("is-active", active);
            if (active)
                link.setAttribute("aria-current", "page");
            else
                link.removeAttribute("aria-current");
        });
    }
    function restoreSourceFormFeedback(root) {
        if (!root.querySelector("[data-source-form-error]"))
            return;
        const dialog = root.querySelector("[data-add-folder-dialog][data-reopen]");
        if (dialog && !dialog.open) {
            dialog.showModal();
            notifications.pauseForDialog();
        }
        const field = root.querySelector('input[aria-invalid="true"]');
        if (field)
            window.requestAnimationFrame(() => field.focus({ preventScroll: true }));
    }
    const inspectorMotionReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let inspectorTransitionPromise = null;
    function supportsInspectorSharedTransition() {
        return !inspectorMotionReduced() && typeof document.startViewTransition === "function";
    }
    function clearInspectorTransitionNames() {
        inspectorSharedImageOrigin?.classList.remove("inspector-shared-image-origin", "inspector-shared-image-target");
        dialog?.querySelector("[data-inspector-image]")
            ?.classList.remove("inspector-shared-image-origin", "inspector-shared-image-target");
        document.documentElement.classList.remove("is-inspector-image-transitioning");
        // The capture marker is temporary; shared-entry mode remains until native close so
        // dropping this class cannot make the dialog's ordinary entrance animation restart.
        if (!dialog?.open)
            dialog?.removeAttribute("data-inspector-shared-transition");
    }
    function runInspectorViewTransition(update) {
        if (!supportsInspectorSharedTransition() || inspectorTransitionPromise)
            return false;
        let transition;
        document.documentElement.classList.add("is-inspector-image-transitioning");
        try {
            transition = document.startViewTransition(update);
        }
        catch {
            clearInspectorTransitionNames();
            return false;
        }
        inspectorTransitionPromise = transition.finished
            .catch(() => undefined)
            .then(() => {
            clearInspectorTransitionNames();
            inspectorTransitionPromise = null;
        });
        return true;
    }
    async function showInspectorDialog(sharedOrigin = null) {
        if (!dialog || dialog.open)
            return;
        if (inspectorTransitionPromise) {
            await inspectorTransitionPromise;
            if (!dialog || dialog.open)
                return;
        }
        const target = dialog.querySelector("[data-inspector-image]");
        if (sharedOrigin?.isConnected && target && supportsInspectorSharedTransition()) {
            // HTMX swap completion is not image decode readiness; wait
            // for the actual preview before asking the browser to snapshot the new view.
            try {
                await target.decode();
            }
            catch {
                // Keep the existing native-dialog fallback when the preview cannot decode.
            }
            if (!dialog || dialog.open || !target.isConnected)
                return;
            if (sharedOrigin.isConnected &&
                sharedOrigin.complete &&
                sharedOrigin.naturalWidth > 0 &&
                target.complete &&
                target.naturalWidth > 0) {
                // Stop the one-time thumbnail reveal as a completed image, not a canceled
                // animation that could restart after the shared transition is cleaned up.
                settleThumbnailRevealForSharedTransition(sharedOrigin);
                // The pre-transition snapshot has exactly one named element: the clicked
                // card image. Promote the decoded inspector preview inside the update.
                sharedOrigin.classList.add("inspector-shared-image-origin");
                const started = runInspectorViewTransition(() => {
                    if (dialog)
                        dialog.dataset.inspectorSharedTransition = "true";
                    sharedOrigin.classList.remove("inspector-shared-image-origin");
                    target.classList.add("inspector-shared-image-target");
                    dialog?.showModal();
                    notifications.pauseForDialog();
                });
                if (started)
                    return;
                sharedOrigin.classList.remove("inspector-shared-image-origin");
                target.classList.remove("inspector-shared-image-target");
            }
        }
        if (!dialog || dialog.open)
            return;
        dialog.removeAttribute("data-inspector-shared-transition");
        dialog.showModal();
        notifications.pauseForDialog();
    }
    function closeInspectorDialog() {
        if (!dialog?.open)
            return;
        if (inspectorTransitionPromise) {
            void inspectorTransitionPromise.then(closeInspectorDialog);
            return;
        }
        const origin = inspectorSharedImageOrigin;
        const target = dialog.querySelector("[data-inspector-image]");
        const canReverse = Boolean(origin?.isConnected && target?.complete && target.naturalWidth > 0);
        if (!canReverse || !origin || !target) {
            dialog.removeAttribute("data-inspector-shared-transition");
            dialog.close();
            return;
        }
        // The pre-transition snapshot has exactly one named element: the visible
        // inspector preview. Restore the card as the named element after closing.
        target.classList.add("inspector-shared-image-origin");
        const started = runInspectorViewTransition(() => {
            target.classList.remove("inspector-shared-image-origin");
            origin.classList.add("inspector-shared-image-target");
            dialog?.close();
        });
        if (!started) {
            target.classList.remove("inspector-shared-image-origin");
            origin.classList.remove("inspector-shared-image-target");
            dialog.removeAttribute("data-inspector-shared-transition");
            dialog.close();
        }
    }
    function bindCurrentPage() {
        const currentShell = document.getElementById("app-shell");
        if (currentShell && currentShell !== shell) {
            shell = currentShell;
            shell.dataset.sidebarOpen = "false";
        }
        sidebar = document.getElementById("library-sidebar");
        mainColumn = document.querySelector(".main-column");
        dialog = document.getElementById("inspector");
        enableInspectorZoom(dialog);
        searchInput = document.getElementById("global-search");
        categoryInput = document.getElementById("search-category");
        sortInput = document.getElementById("search-sort");
        themeButton = document.querySelector("[data-theme-toggle]");
        sidebarButton = document.querySelector(mobileQuery.matches ? ".sidebar-mobile-toggle" : ".sidebar-collapse-toggle");
        syncProjectsNavigation();
        searchInput?.addEventListener("input", updateCategoryLinks);
        dialog?.addEventListener("cancel", (event) => {
            event.preventDefault();
            closeInspector();
        });
        dialog?.addEventListener("click", (event) => {
            if (event.target === dialog)
                closeInspector();
        });
        if (dialog?.dataset.openInitially === "true" && !dialog.open) {
            inspectorOpenedViaHtmx = true;
            inspectorBackgroundUrl = null;
            inspectorViewerUrl = location.href;
            dialog.showModal();
            notifications.pauseForDialog();
        }
    }
    // HTMX normally restores a full body snapshot on popstate. For an image
    // viewer opened inside the current page, that recreates every gallery image
    // just to close a dialog. Keep the existing page DOM and only toggle the
    // viewer while moving between its paired history entries.
    window.addEventListener("popstate", (event) => {
        const currentUrl = location.href;
        if (inspectorOpenedViaHtmx && dialog?.open && inspectorBackgroundUrl === currentUrl) {
            // Back from the viewer: keep the already-rendered gallery and just close
            // the dialog before HTMX can replace the body from its history cache.
            event.stopImmediatePropagation();
            closeInspectorDialog();
            syncFiltersFromLocation();
            syncSettingsNavigation();
            return;
        }
        if (inspectorOpenedViaHtmx && dialog && !dialog.open && inspectorViewerUrl === currentUrl) {
            // Forward back into the same viewer entry while its gallery is still
            // mounted. The inspector content is retained in the dialog.
            event.stopImmediatePropagation();
            showInspectorDialog(inspectorSharedImageOrigin);
            return;
        }
        if (inspectorOpenedViaHtmx && currentUrl !== inspectorBackgroundUrl && currentUrl !== inspectorViewerUrl) {
            inspectorOpenedViaHtmx = false;
            inspectorBackgroundUrl = null;
            inspectorViewerUrl = null;
        }
        syncFiltersFromLocation();
        syncSettingsNavigation();
    }, true);
    function syncInspectorNavigationVisibility(previewShell) {
        if (!previewShell || !inspectorNavPointer) {
            if (previewShell)
                delete previewShell.dataset.navVisible;
            return;
        }
        const bounds = previewShell.getBoundingClientRect();
        const inside = inspectorNavPointer.x >= bounds.left && inspectorNavPointer.x <= bounds.right &&
            inspectorNavPointer.y >= bounds.top && inspectorNavPointer.y <= bounds.bottom;
        if (!inside || bounds.width <= 0) {
            delete previewShell.dataset.navVisible;
            return;
        }
        const zoomControls = previewShell.querySelector(".inspector-zoom-controls");
        const side = navigationSide(bounds, inspectorNavPointer, zoomControls?.getBoundingClientRect()) || "";
        if (side)
            previewShell.dataset.navVisible = side;
        else
            delete previewShell.dataset.navVisible;
    }
    // Track the mouse position independently of the inspector DOM. HTMX replaces
    // the preview shell after image navigation, so the new shell must inherit the
    // current pointer zone without requiring another mouse movement.
    window.addEventListener("pointermove", (event) => {
        if (event.pointerType !== "mouse")
            return;
        inspectorNavPointer = { x: event.clientX, y: event.clientY };
        syncInspectorNavigationVisibility(dialog?.querySelector(".inspector-preview-shell") || null);
    });
    window.addEventListener("blur", () => {
        inspectorNavPointer = null;
        syncInspectorNavigationVisibility(dialog?.querySelector(".inspector-preview-shell") || null);
    });
    function enableInspectorNavigation(root) {
        const previewShell = root?.querySelector(".inspector-preview-shell");
        if (!previewShell)
            return;
        syncInspectorNavigationVisibility(previewShell);
    }
    function syncInspectorZoomControls(root) {
        const viewport = root?.querySelector("[data-inspector-viewport]");
        const image = viewport?.querySelector("[data-inspector-image]");
        const available = Boolean(image?.naturalWidth && image?.naturalHeight);
        const zoom = Math.min(4, Math.max(1, Number(viewport?.dataset.zoom) || 1));
        const zoomIn = root?.querySelector('[data-inspector-zoom="in"]');
        const zoomOut = root?.querySelector('[data-inspector-zoom="out"]');
        const fit = root?.querySelector('[data-inspector-zoom="reset"]');
        const level = root?.querySelector("[data-inspector-zoom-level]");
        if (zoomIn)
            zoomIn.disabled = !available || zoom >= 4;
        if (zoomOut)
            zoomOut.disabled = !available || zoom <= 1;
        if (fit)
            fit.disabled = !available || zoom <= 1;
        if (level)
            level.textContent = Math.round(zoom * 100) + "%";
    }
    function showInspectorPreviewUnavailable(image, root) {
        const viewport = image.closest("[data-inspector-viewport]");
        if (!viewport || !image.isConnected)
            return;
        const notice = document.createElement("div");
        notice.className = "inspector-preview-unavailable";
        notice.setAttribute("role", "status");
        const icon = document.createElement("span");
        icon.className = "material-symbols-outlined";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "insert_drive_file";
        const title = document.createElement("strong");
        title.textContent = "Preview unavailable";
        const description = document.createElement("p");
        description.textContent = "The thumbnail could not be loaded. File details and the original image are still available.";
        notice.append(icon, title, description);
        image.replaceWith(notice);
        viewport.setAttribute("aria-label", "Image preview unavailable.");
        syncInspectorZoomControls(root);
    }
    function enableInspectorZoom(root) {
        const image = root?.querySelector("[data-inspector-image]");
        const controls = root?.querySelector(".inspector-zoom-controls");
        const viewport = root?.querySelector("[data-inspector-viewport]");
        if (!image || !controls)
            return;
        enableInspectorPan(root);
        enableInspectorNavigation(root);
        const enable = () => {
            const available = Boolean(image.naturalWidth && image.naturalHeight);
            if (available && viewport) {
                applyInspectorPan(viewport, image, Number(viewport.dataset.panX) || 0, Number(viewport.dataset.panY) || 0);
            }
            syncInspectorZoomControls(root);
        };
        const showFallback = () => showInspectorPreviewUnavailable(image, root);
        const previewState = inspectorPreviewState(image);
        if (previewState === "available")
            enable();
        else if (previewState === "failed")
            showFallback();
        else if (previewState === "loading") {
            image.addEventListener("load", enable, { once: true });
            image.addEventListener("error", showFallback, { once: true });
        }
        // Re-clamp the current pan when the viewer or its available image area resizes.
        if (viewport && typeof ResizeObserver !== "undefined" && viewport.dataset.panResizeBound !== "true") {
            viewport.dataset.panResizeBound = "true";
            const resizeObserver = new ResizeObserver(() => {
                if (!image.naturalWidth)
                    return;
                applyInspectorPan(viewport, image, Number(viewport.dataset.panX) || 0, Number(viewport.dataset.panY) || 0);
            });
            resizeObserver.observe(viewport);
        }
        // Keep wheel zoom smooth on both mouse wheels and high-resolution trackpads.
        if (viewport && viewport.dataset.wheelZoomBound !== "true") {
            viewport.dataset.wheelZoomBound = "true";
            let wheelRemainder = 0;
            let wheelDirection = 0;
            viewport.addEventListener("wheel", (event) => {
                if (!image.naturalWidth || !event.deltaY)
                    return;
                event.preventDefault();
                const deltaScale = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 100 : 1;
                const normalizedDelta = event.deltaY * deltaScale;
                const direction = Math.sign(normalizedDelta);
                if (direction !== wheelDirection) {
                    wheelRemainder = 0;
                    wheelDirection = direction;
                }
                wheelRemainder += normalizedDelta;
                const steps = Math.min(4, Math.floor(Math.abs(wheelRemainder) / 100));
                if (!steps)
                    return;
                wheelRemainder -= direction * steps * 100;
                const currentZoom = Number(viewport.dataset.zoom) || 1;
                const nextZoom = Math.min(4, Math.max(1, currentZoom - direction * steps * 0.25));
                if (nextZoom !== currentZoom) {
                    setInspectorZoom(nextZoom, { x: event.clientX, y: event.clientY });
                }
            }, { passive: false });
        }
    }
    function inspectorViewportSpace(viewport) {
        const style = window.getComputedStyle(viewport);
        return {
            width: Math.max(1, viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
            height: Math.max(1, viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)),
        };
    }
    function applyInspectorPan(viewport, image, panX, panY) {
        if (!viewport || !image)
            return { x: 0, y: 0, maxX: 0, maxY: 0, canPan: false };
        const geometry = { clampPan, navigationSide, panLimits, preserveZoomAnchor };
        if (!geometry)
            return { x: 0, y: 0, maxX: 0, maxY: 0, canPan: false };
        const zoom = Number(viewport.dataset.zoom) || 1;
        const space = inspectorViewportSpace(viewport);
        const clamped = geometry.clampPan(panX, panY, image.offsetWidth * zoom, image.offsetHeight * zoom, space.width, space.height);
        viewport.dataset.panX = String(clamped.x);
        viewport.dataset.panY = String(clamped.y);
        image.style.setProperty("--inspector-pan-x", clamped.x + "px");
        image.style.setProperty("--inspector-pan-y", clamped.y + "px");
        const canPan = zoom > 1 && clamped.canPan;
        viewport.dataset.panEnabled = String(canPan);
        return { ...clamped, canPan };
    }
    function enableInspectorPan(root) {
        const viewport = root?.querySelector("[data-inspector-viewport]");
        if (!viewport || viewport.dataset.panBound === "true")
            return;
        viewport.dataset.panBound = "true";
        let drag = null;
        const stop = (event) => {
            if (!drag || drag.pointerId !== event.pointerId)
                return;
            const pointerId = drag.pointerId;
            drag = null;
            delete viewport.dataset.panning;
            if (viewport.hasPointerCapture(pointerId))
                viewport.releasePointerCapture(pointerId);
        };
        viewport.addEventListener("pointerdown", (event) => {
            if (viewport.dataset.panEnabled !== "true" || !event.isPrimary || event.button !== 0)
                return;
            if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea"))
                return;
            drag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                panX: Number(viewport.dataset.panX) || 0,
                panY: Number(viewport.dataset.panY) || 0,
            };
            viewport.dataset.panning = "true";
            viewport.setPointerCapture(event.pointerId);
            event.preventDefault();
        });
        viewport.addEventListener("pointermove", (event) => {
            if (!drag || drag.pointerId !== event.pointerId)
                return;
            event.preventDefault();
            applyInspectorPan(viewport, viewport.querySelector("[data-inspector-image]"), drag.panX + event.clientX - drag.startX, drag.panY + event.clientY - drag.startY);
        });
        viewport.addEventListener("pointerup", stop);
        viewport.addEventListener("pointercancel", stop);
        viewport.addEventListener("lostpointercapture", stop);
    }
    function setInspectorZoom(action, pointerAnchor = null) {
        const viewport = dialog?.querySelector("[data-inspector-viewport]");
        const image = viewport?.querySelector("[data-inspector-image]");
        if (!viewport || !image?.naturalWidth)
            return;
        const current = Number(viewport.dataset.zoom) || 1;
        const requested = typeof action === "number"
            ? action
            : action === "reset" ? 1 : current + (action === "in" ? 0.25 : -0.25);
        const next = Math.min(4, Math.max(1, Math.round(requested * 4) / 4));
        const geometry = { clampPan, navigationSide, panLimits, preserveZoomAnchor };
        if (!geometry)
            return;
        const currentRect = image.getBoundingClientRect();
        const viewportRect = viewport.getBoundingClientRect();
        const clipLeft = viewportRect.left + viewport.clientLeft;
        const clipTop = viewportRect.top + viewport.clientTop;
        const clipRight = clipLeft + viewport.clientWidth;
        const clipBottom = clipTop + viewport.clientHeight;
        const visibleLeft = Math.max(clipLeft, currentRect.left);
        const visibleTop = Math.max(clipTop, currentRect.top);
        const visibleRight = Math.min(clipRight, currentRect.right);
        const visibleBottom = Math.min(clipBottom, currentRect.bottom);
        const hasPointerAnchor = pointerAnchor !== null &&
            Number.isFinite(pointerAnchor.x) && Number.isFinite(pointerAnchor.y);
        const anchorClientX = hasPointerAnchor && pointerAnchor
            ? Math.min(clipRight, Math.max(clipLeft, pointerAnchor.x))
            : visibleRight > visibleLeft
                ? (visibleLeft + visibleRight) / 2
                : (clipLeft + clipRight) / 2;
        const anchorClientY = hasPointerAnchor && pointerAnchor
            ? Math.min(clipBottom, Math.max(clipTop, pointerAnchor.y))
            : visibleBottom > visibleTop
                ? (visibleTop + visibleBottom) / 2
                : (clipTop + clipBottom) / 2;
        const currentPanX = Number(viewport.dataset.panX) || 0;
        const currentPanY = Number(viewport.dataset.panY) || 0;
        const imageCenterX = (currentRect.left + currentRect.right) / 2 - currentPanX;
        const imageCenterY = (currentRect.top + currentRect.bottom) / 2 - currentPanY;
        const space = inspectorViewportSpace(viewport);
        const nextPan = next === 1
            ? { x: 0, y: 0 }
            : geometry.preserveZoomAnchor({
                anchorX: anchorClientX,
                anchorY: anchorClientY,
                centerX: imageCenterX,
                centerY: imageCenterY,
                currentZoom: current,
                nextZoom: next,
                panX: currentPanX,
                panY: currentPanY,
                imageWidth: image.offsetWidth,
                imageHeight: image.offsetHeight,
                viewportWidth: space.width,
                viewportHeight: space.height,
            });
        viewport.dataset.zoom = String(next);
        image.style.setProperty("--inspector-zoom", String(next));
        applyInspectorPan(viewport, image, nextPan.x, nextPan.y);
        syncInspectorZoomControls(dialog);
    }
    // Keep the inspector navigable without a pointer. Reuse the existing HTMX
    // anchors so loading, URL replacement, history and disabled edge states stay
    // identical to clicking the visible previous/next controls.
    document.addEventListener("keydown", (event) => {
        if (!dialog?.open)
            return;
        const direction = inspectorNavigationDirection(event.key, event);
        if (!direction)
            return;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), .inspector-zoom-controls, [data-inspector-project-picker]"))
            return;
        const link = dialog.querySelector(`a[data-inspector-nav="${direction}"]`);
        if (!link)
            return;
        event.preventDefault();
        link.click();
    });
    function closeInspector() {
        if (location.pathname.startsWith("/images/")) {
            if (dialog?.dataset.openInitially === "true")
                location.assign("/");
            else if (history.length > 1)
                history.back();
            else
                location.assign("/");
        }
        else if (dialog?.open) {
            closeInspectorDialog();
        }
    }
    document.addEventListener("keydown", (event) => {
        if (!searchInput || event.defaultPrevented || event.isComposing || event.repeat)
            return;
        const target = event.target;
        if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))
            return;
        const shortcut = (!event.metaKey && !event.ctrlKey && !event.altKey && event.key === "/") ||
            ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k");
        if (!shortcut)
            return;
        event.preventDefault();
        if (mobileQuery.matches && shell.dataset.sidebarOpen === "true")
            setMobileSidebarOpen(false);
        searchInput.focus();
        searchInput.select();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !mobileQuery.matches || shell.dataset.sidebarOpen !== "true")
            return;
        if (dialog?.open || document.querySelector("[popover]:popover-open"))
            return;
        event.preventDefault();
        setMobileSidebarOpen(false);
    });
    function selectCustomProjectColor(event) {
        const input = event.target instanceof HTMLInputElement ? event.target.closest("[data-project-color-picker]") : null;
        if (!input)
            return;
        const custom = input.form?.querySelector('input[name="color"][value="custom"]');
        if (custom)
            custom.checked = true;
    }
    document.addEventListener("input", selectCustomProjectColor);
    document.addEventListener("change", selectCustomProjectColor);
    function syncProjectCharacterCount(input) {
        const output = input.parentElement?.querySelector("[data-project-character-count-output]");
        if (output)
            output.textContent = input.value.length + "/" + input.maxLength;
    }
    document.addEventListener("input", (event) => {
        const input = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
            ? event.target.closest("[data-project-character-count]")
            : null;
        if (input)
            syncProjectCharacterCount(input);
    });
    function closeProjectActionPopovers() {
        if (projectColorCloseTimer !== null)
            window.clearTimeout(projectColorCloseTimer);
        projectColorCloseTimer = null;
        document.querySelectorAll("[data-project-popover]").forEach((popover) => {
            if (popover.matches(":popover-open"))
                popover.hidePopover();
        });
    }
    function scheduleProjectColorClose(trigger, panel) {
        if (projectColorCloseTimer !== null)
            window.clearTimeout(projectColorCloseTimer);
        projectColorCloseTimer = window.setTimeout(() => {
            if (trigger.matches(":hover") || panel.matches(":hover") ||
                trigger === document.activeElement || panel.contains(document.activeElement))
                return;
            if (panel.matches(":popover-open"))
                panel.hidePopover();
        }, 160);
    }
    document.addEventListener("pointerover", (event) => {
        if (event.pointerType === "touch")
            return;
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest(".project-change-color-trigger");
        const panel = target?.closest("[data-project-color-popover]");
        if (!trigger && !panel)
            return;
        if (projectColorCloseTimer !== null)
            window.clearTimeout(projectColorCloseTimer);
        if (trigger) {
            const targetId = trigger.getAttribute("aria-controls");
            const colorPanel = targetId ? document.getElementById(targetId) : null;
            if (colorPanel && !colorPanel.matches(":popover-open"))
                trigger.click();
        }
    });
    document.addEventListener("pointerout", (event) => {
        if (event.pointerType === "touch")
            return;
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest(".project-change-color-trigger");
        const panel = target?.closest("[data-project-color-popover]");
        if (!trigger && !panel)
            return;
        const targetId = trigger?.getAttribute("aria-controls");
        const colorPanel = panel || (targetId ? document.getElementById(targetId) : null);
        const colorTrigger = trigger || Array.from(document.querySelectorAll(".project-change-color-trigger"))
            .find((button) => button.getAttribute("aria-controls") === colorPanel?.id);
        const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
        if (!colorPanel || !colorTrigger ||
            colorPanel.contains(related) || colorTrigger.contains(related))
            return;
        scheduleProjectColorClose(colorTrigger, colorPanel);
    });
    document.addEventListener("pointerdown", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target?.closest("[data-project-actions]"))
            closeProjectActionPopovers();
    }, true);
    function restoreProjectSidebarActionFocus(root) {
        const pending = pendingProjectSidebarFocus;
        pendingProjectSidebarFocus = null;
        if (!pending)
            return;
        const archivedSection = root.querySelector("details.sidebar-archived-projects");
        if (pending.archivedSectionOpen && archivedSection)
            archivedSection.open = true;
        window.requestAnimationFrame(() => {
            const rows = Array.from(root.querySelectorAll(".sidebar-project-row"));
            const projectRow = rows.find((row) => row.querySelector("[data-project-sidebar-link]")?.dataset.projectId === pending.projectId);
            let focusTarget = null;
            if (pending.action === "remove" || pending.action === "archive" || !projectRow) {
                const listSelector = pending.archived
                    ? ".sidebar-project-list--archived"
                    : ".sidebar-project-list:not(.sidebar-project-list--archived)";
                const list = root.querySelector(listSelector);
                const survivingRows = list
                    ? Array.from(list.children).filter((row) => row instanceof HTMLElement && row.matches(".sidebar-project-row"))
                    : [];
                const adjacentRow = survivingRows[Math.min(pending.rowIndex, survivingRows.length - 1)];
                focusTarget = adjacentRow?.querySelector("[data-project-action-trigger]") ||
                    adjacentRow?.querySelector("[data-project-sidebar-link]") ||
                    archivedSection?.querySelector("summary") ||
                    rows[0]?.querySelector("[data-project-action-trigger]") ||
                    rows[0]?.querySelector("[data-project-sidebar-link]") ||
                    document.querySelector("[data-open-project-create]");
            }
            else if (pending.action === "pin" && pending.sidebarPin) {
                focusTarget = projectRow.querySelector("[data-project-pin-toggle]");
            }
            else {
                focusTarget = projectRow.querySelector("[data-project-action-trigger]") ||
                    projectRow.querySelector("[data-project-sidebar-link]");
            }
            if (focusTarget?.isConnected)
                focusTarget.focus({ preventScroll: true });
            else
                document.querySelector("[data-open-project-create]")?.focus({ preventScroll: true });
        });
    }
    function animateProjectPin(button) {
        if (!button)
            return;
        button.classList.remove("is-toggling");
        void button.offsetWidth;
        button.classList.add("is-toggling");
        window.setTimeout(() => button.classList.remove("is-toggling"), 320);
    }
    // Repeated confirmations restart the same button's pulse instead of stacking timers.
    const confirmationPulseTimers = new WeakMap();
    function pulseConfirmation(button) {
        if (!button?.isConnected || !button.hasAttribute("data-confirmation-pulse"))
            return;
        const pendingTimer = confirmationPulseTimers.get(button);
        if (pendingTimer !== undefined)
            window.clearTimeout(pendingTimer);
        button.classList.remove("is-confirmation-pulsing");
        void button.offsetWidth;
        button.classList.add("is-confirmation-pulsing");
        const timer = window.setTimeout(() => {
            button.classList.remove("is-confirmation-pulsing");
            confirmationPulseTimers.delete(button);
        }, 520);
        confirmationPulseTimers.set(button, timer);
    }
    document.addEventListener("click", (event) => {
        const button = event.target instanceof Element
            ? event.target.closest(".gallery-density .density-button")
            : null;
        if (!button)
            return;
        const toolbar = button.closest(".gallery-density");
        if (!toolbar)
            return;
        const index = Array.from(toolbar.querySelectorAll(".density-button")).indexOf(button);
        const density = ["roomy", "comfortable", "compact"][index];
        if (density)
            document.documentElement.dataset.galleryDensity = density;
    }, true);
    function captureProjectListPositions(root) {
        const positions = new Map();
        if (!root)
            return positions;
        root.querySelectorAll("[data-project-list-item][data-project-id]").forEach((element) => {
            positions.set("project:" + element.dataset.projectId, element.getBoundingClientRect());
        });
        return positions;
    }
    function animateProjectListPositions(root, before) {
        if (!root || !before?.size || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
            return;
        root.querySelectorAll("[data-project-list-item][data-project-id]").forEach((element) => {
            const previous = before.get("project:" + element.dataset.projectId);
            if (!previous)
                return;
            const next = element.getBoundingClientRect();
            const x = previous.left - next.left;
            const y = previous.top - next.top;
            if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5)
                return;
            if (typeof element.animate !== "function")
                return;
            element.animate([
                { transform: "translate3d(" + x + "px, " + y + "px, 0)" },
                { transform: "translate3d(0, 0, 0)" },
            ], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
        });
    }
    function finishProjectPinMutation(sidebarRoot) {
        animateProjectListPositions(sidebarRoot, pendingProjectSidebarPositions);
        pendingProjectSidebarPositions = null;
        const pickerPinAction = pendingProjectPickerPinId !== null;
        if (pendingProjectPinId) {
            const button = Array.from(sidebarRoot.querySelectorAll("[data-project-pin-toggle]"))
                .find((item) => item.dataset.projectId === pendingProjectPinId);
            animateProjectPin(button);
            if (!pickerPinAction)
                pulseConfirmation(button);
            pendingProjectPinId = null;
        }
        const focusProjectId = pendingProjectPickerPinId;
        const pickerPositions = pendingProjectPickerPositions;
        pendingProjectPickerPinId = null;
        pendingProjectPickerPositions = null;
        const picker = document.querySelector("[data-inspector-project-picker]");
        if (picker?.matches(":popover-open") && activeProjectPickerTrigger && activeProjectPickerImageId) {
            const requestId = ++projectPickerRequestId;
            void loadInspectorProjectPicker(picker, activeProjectPickerTrigger, activeProjectPickerImageId, requestId, { preserveResults: true, beforePositions: pickerPositions, focusProjectId, focusSearch: false });
        }
    }
    document.addEventListener("click", (event) => {
        const button = event.target instanceof Element ? event.target.closest("[data-project-pin-toggle]") : null;
        if (!button)
            return;
        pendingProjectPinId = button.dataset.projectId || null;
        pendingProjectSidebarPositions = captureProjectListPositions(document.getElementById("project-sidebar-list"));
        const picker = document.querySelector("[data-inspector-project-picker]");
        pendingProjectPickerPositions = picker?.matches(":popover-open")
            ? captureProjectListPositions(picker.querySelector("#inspector-project-picker-results"))
            : null;
        pendingProjectPickerPinId = button.matches("[data-project-picker-pin-toggle]")
            ? (button.dataset.projectId || null)
            : null;
        animateProjectPin(button);
    }, true);
    function filterInspectorProjectPicker() {
        const search = document.querySelector("[data-inspector-project-search]");
        const results = document.getElementById("inspector-project-picker-results");
        if (!search || !results)
            return;
        const query = search.value.trim().toLocaleLowerCase();
        const rows = Array.from(results.querySelectorAll("[data-inspector-project-option]"));
        let visible = 0;
        rows.forEach((row) => {
            const matches = !query || (row.dataset.projectName || "").includes(query);
            row.hidden = !matches;
            if (matches)
                visible++;
        });
        const noResults = results.querySelector("[data-inspector-project-picker-no-results]");
        if (noResults)
            noResults.hidden = !rows.length || visible > 0;
    }
    let activeProjectPickerTrigger = null;
    let activeProjectPickerImageId = "";
    let projectPickerRequestId = 0;
    let projectPickerAbortController = null;
    // The shared top-layer picker is outside gallery cards, so keep its invoker's hover state alive.
    function setProjectPickerCardOpenState(trigger, open) {
        const card = trigger?.closest(".image-tile");
        card?.classList.toggle("is-project-picker-open", open);
    }
    const projectPickerHomeMarker = document.createComment("project-picker-home");
    const initialProjectPicker = document.querySelector("[data-inspector-project-picker]");
    initialProjectPicker?.after(projectPickerHomeMarker);
    function restoreProjectPickerHome(picker) {
        if (projectPickerHomeMarker.parentNode) {
            projectPickerHomeMarker.parentNode.insertBefore(picker, projectPickerHomeMarker);
        }
    }
    function placeProjectPickerForTrigger(picker, trigger) {
        const inspectorDialog = trigger.closest("#inspector");
        if (inspectorDialog?.open) {
            // A modal dialog makes content outside its subtree inert. Keep the one shared
            // popover inside the active dialog when the inspector button invokes it.
            inspectorDialog.append(picker);
            return;
        }
        restoreProjectPickerHome(picker);
    }
    async function loadInspectorProjectPicker(picker, trigger, imageId, requestId, options = {}) {
        projectPickerAbortController?.abort();
        const controller = new AbortController();
        projectPickerAbortController = controller;
        picker.setAttribute("aria-busy", "true");
        const results = picker.querySelector("#inspector-project-picker-results");
        if (results && options.preserveResults)
            results.classList.add("is-refreshing");
        else if (results)
            results.innerHTML = '<p class="inspector-project-picker-loading" role="status">Loading projects…</p>';
        try {
            const response = await fetch("/projects/images/" + encodeURIComponent(imageId) + "/project-picker", {
                method: "GET",
                headers: { "HX-Request": "true", "Accept": "text/html" },
                credentials: "same-origin",
                cache: "no-store",
                signal: controller.signal,
            });
            const responseText = await response.text();
            if (!response.ok) {
                const errorDocument = new DOMParser().parseFromString(responseText, "text/html");
                throw new Error(errorDocument.body.textContent.trim().slice(0, 240) || "Projects could not be loaded.");
            }
            const responseTemplate = document.createElement("template");
            responseTemplate.innerHTML = responseText;
            const incomingResults = responseTemplate.content.querySelector("#inspector-project-picker-results");
            if (!incomingResults)
                throw new Error("The server did not return the project list.");
            if (requestId !== projectPickerRequestId ||
                activeProjectPickerTrigger !== trigger ||
                activeProjectPickerImageId !== imageId ||
                picker.dataset.imageId !== imageId ||
                !picker.matches(":popover-open"))
                return;
            const currentResults = picker.querySelector("#inspector-project-picker-results");
            currentResults?.replaceWith(incomingResults);
            window.htmx?.process(incomingResults);
            incomingResults.classList.remove("is-refreshing");
            picker.removeAttribute("aria-busy");
            filterInspectorProjectPicker();
            animateProjectListPositions(incomingResults, options.beforePositions || null);
            if (options.focusProjectId && activeProjectPickerTrigger === trigger && picker.matches(":popover-open")) {
                const pinButton = Array.from(incomingResults.querySelectorAll("[data-project-picker-pin-toggle]"))
                    .find((item) => item.dataset.projectId === options.focusProjectId);
                if (pinButton) {
                    animateProjectPin(pinButton);
                    pulseConfirmation(pinButton);
                    pinButton.focus({ preventScroll: true });
                }
            }
            else if (options.focusSearch !== false) {
                const search = picker.querySelector("[data-inspector-project-search]");
                if (search && activeProjectPickerTrigger === trigger && picker.matches(":popover-open")) {
                    search.focus({ preventScroll: true });
                }
            }
        }
        catch (error) {
            if (controller.signal.aborted || requestId !== projectPickerRequestId)
                return;
            picker.removeAttribute("aria-busy");
            picker.querySelector("#inspector-project-picker-results")?.classList.remove("is-refreshing");
            showInspectorProjectPickerMessage(picker, error instanceof Error ? error.message : "Projects could not be loaded. Please try again.");
        }
        finally {
            if (projectPickerAbortController === controller)
                projectPickerAbortController = null;
        }
    }
    function setInspectorProjectPickerOpen(open, options = {}, trigger = null) {
        const picker = document.querySelector("[data-inspector-project-picker]");
        if (!picker)
            return;
        if (!open) {
            const focusTarget = activeProjectPickerTrigger;
            setProjectPickerCardOpenState(focusTarget, false);
            if (picker.matches(":popover-open"))
                picker.hidePopover();
            restoreProjectPickerHome(picker);
            focusTarget?.setAttribute("aria-expanded", "false");
            projectPickerRequestId++;
            projectPickerAbortController?.abort();
            projectPickerAbortController = null;
            picker.removeAttribute("aria-busy");
            if (options.restoreFocus && focusTarget?.isConnected) {
                window.requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
            }
            return;
        }
        const nextTrigger = trigger || activeProjectPickerTrigger;
        const imageId = nextTrigger?.dataset.imageId ||
            nextTrigger?.dataset.inspectorImageId ||
            nextTrigger?.closest(".image-tile")?.dataset.imageId || "";
        if (!nextTrigger || !imageId)
            return;
        const wasOpen = picker.matches(":popover-open");
        const previousTrigger = activeProjectPickerTrigger;
        if (previousTrigger && previousTrigger !== nextTrigger) {
            previousTrigger.setAttribute("aria-expanded", "false");
            setProjectPickerCardOpenState(previousTrigger, false);
        }
        activeProjectPickerTrigger = nextTrigger;
        activeProjectPickerImageId = imageId;
        picker.dataset.imageId = imageId;
        nextTrigger.setAttribute("aria-controls", "project-membership-picker");
        const search = picker.querySelector("[data-inspector-project-search]");
        if (options.resetSearch && search)
            search.value = "";
        const requestId = ++projectPickerRequestId;
        projectPickerAbortController?.abort();
        projectPickerAbortController = null;
        const show = () => {
            if (requestId !== projectPickerRequestId || activeProjectPickerTrigger !== nextTrigger)
                return;
            placeProjectPickerForTrigger(picker, nextTrigger);
            showPopoverFromAnchor(picker, nextTrigger);
            setProjectPickerCardOpenState(nextTrigger, true);
            nextTrigger.setAttribute("aria-expanded", "true");
            if (options.focusSearch && search) {
                window.requestAnimationFrame(() => {
                    if (picker.matches(":popover-open") && activeProjectPickerTrigger === nextTrigger)
                        search.focus();
                });
            }
            void loadInspectorProjectPicker(picker, nextTrigger, imageId, requestId);
        };
        if (wasOpen) {
            picker.hidePopover();
            window.requestAnimationFrame(show);
        }
        else {
            show();
        }
    }
    dialog?.addEventListener("close", (event) => {
        event.currentTarget.removeAttribute("data-inspector-shared-transition");
        const picker = document.querySelector("[data-inspector-project-picker]");
        if (picker) {
            if (picker.matches(":popover-open"))
                setInspectorProjectPickerOpen(false);
            else
                restoreProjectPickerHome(picker);
        }
        activeProjectPickerTrigger = null;
        activeProjectPickerImageId = "";
    });
    let projectEditorReturnFocus = null;
    const projectEditorDialog = document.getElementById("project-editor-dialog");
    function resolveProjectEditorFocusReturnTarget(trigger) {
        if (trigger.hasAttribute("data-project-picker-create") && activeProjectPickerTrigger?.isConnected) {
            return activeProjectPickerTrigger;
        }
        let focusTarget = trigger;
        let popover = trigger.closest("[popover]");
        while (popover) {
            const popoverId = popover.id;
            const invoker = Array.from(document.querySelectorAll("[popovertarget], [data-inspector-project-picker-toggle], [data-project-picker-trigger]"))
                .find((candidate) => candidate.getAttribute("popovertarget") === popoverId ||
                candidate.getAttribute("aria-controls") === popoverId);
            if (!invoker)
                break;
            focusTarget = invoker;
            popover = invoker.closest("[popover]");
        }
        return focusTarget;
    }
    function restoreProjectEditorFocus() {
        const trigger = projectEditorReturnFocus;
        projectEditorReturnFocus = null;
        window.requestAnimationFrame(() => {
            if (trigger?.isConnected)
                trigger.focus({ preventScroll: true });
            else
                document.querySelector("[data-open-project-create]")?.focus({ preventScroll: true });
        });
    }
    projectEditorDialog?.addEventListener("close", restoreProjectEditorFocus);
    function openProjectEditor(trigger = null, initial = null) {
        const modal = document.getElementById("project-editor-dialog");
        const form = modal?.querySelector("[data-project-editor-form]");
        if (!modal || !form)
            return;
        if (!modal.open && trigger)
            projectEditorReturnFocus = resolveProjectEditorFocusReturnTarget(trigger);
        const fields = {
            name: form.elements.namedItem("name"),
            description: form.elements.namedItem("description"),
            color: form.elements.namedItem("color"),
            customColor: form.elements.namedItem("custom_color"),
            imageId: form.querySelector("[data-project-editor-image-id]"),
            fromInspector: form.querySelector("[data-project-editor-from-inspector]"),
            fromPicker: form.querySelector("[data-project-editor-from-picker]"),
        };
        if (!fields.imageId || !fields.fromInspector || !fields.fromPicker)
            return;
        const projectId = trigger?.dataset.projectId || initial?.id || "";
        const fromProjectPicker = Boolean(trigger?.hasAttribute("data-project-picker-create"));
        const fromInspector = Boolean(trigger?.hasAttribute("data-inspector-project-picker-toggle"));
        const imageId = trigger?.dataset.inspectorImageId ||
            (fromProjectPicker ? activeProjectPickerImageId : "");
        const isEdit = Boolean(projectId);
        form.reset();
        fields.name.value = trigger?.dataset.projectName || initial?.name || "";
        fields.description.value = trigger?.dataset.projectDescription || initial?.description || "";
        form.querySelectorAll("[data-project-character-count]").forEach(syncProjectCharacterCount);
        const color = trigger?.dataset.projectColor || initial?.color || "none";
        const focusCustomColor = trigger?.dataset.projectFocus === "color";
        const knownColor = Array.from(fields.color).some((option) => option.value === color);
        fields.color.value = focusCustomColor ? "custom" : knownColor ? color : "custom";
        if ((focusCustomColor || !knownColor) && /^#[0-9a-f]{6}$/i.test(color))
            fields.customColor.value = color;
        fields.imageId.value = imageId;
        fields.fromInspector.value = fromInspector ? "true" : "";
        fields.fromPicker.value = fromProjectPicker ? "true" : "";
        form.action = isEdit ? "/projects/" + encodeURIComponent(projectId) + "/update" : "/projects";
        form.setAttribute("hx-post", form.action);
        form.setAttribute("hx-target", fromProjectPicker || fromInspector ? "#project-add-feedback" : "#content-region");
        form.setAttribute("hx-swap", fromProjectPicker || fromInspector ? "innerHTML" : "outerHTML");
        const kicker = modal.querySelector("[data-project-editor-kicker]");
        const title = modal.querySelector("[data-project-editor-title]");
        const submit = modal.querySelector("[data-project-editor-submit]");
        const feedback = modal.querySelector("[data-project-editor-feedback]");
        if (kicker)
            kicker.textContent = fromProjectPicker || fromInspector ? "Add to project" : isEdit ? "Project settings" : "Projects";
        if (title)
            title.textContent = fromProjectPicker || fromInspector ? "Create project" : isEdit ? "Edit project" : "New project";
        if (submit)
            submit.textContent = fromProjectPicker || fromInspector ? "Create and add" : isEdit ? "Save changes" : "Create project";
        if (feedback)
            feedback.textContent = initial?.error || "";
        closeProjectActionPopovers();
        window.htmx?.process(form);
        if (!modal.open) {
            modal.showModal();
            notifications.pauseForDialog();
        }
        const focusTarget = trigger?.dataset.projectFocus === "description" ? fields.description :
            trigger?.dataset.projectFocus === "color" ? fields.customColor : fields.name;
        window.requestAnimationFrame(() => { focusTarget?.focus(); if (focusTarget === fields.name)
            focusTarget.select(); });
    }
    function restoreProjectEditor() {
        const content = document.getElementById("content-region");
        if (content?.dataset.projectEditorOpen !== "true")
            return;
        openProjectEditor(null, {
            id: content.dataset.projectEditorId,
            name: content.dataset.projectEditorName,
            description: content.dataset.projectEditorDescription,
            color: content.dataset.projectEditorColor,
            error: content.querySelector(".project-form-message--error")?.textContent.trim() || "",
        });
    }
    document.addEventListener("click", (event) => {
        const picker = document.querySelector("[data-inspector-project-picker]");
        const target = event.target instanceof Element ? event.target : null;
        if (!picker || !picker.matches(":popover-open") || !target)
            return;
        if (picker.contains(target) || target.closest("[data-inspector-project-picker-toggle], [data-project-picker-trigger]"))
            return;
        setInspectorProjectPickerOpen(false);
    }, true);
    document.addEventListener("input", (event) => {
        const search = event.target instanceof HTMLInputElement
            ? event.target.closest("[data-inspector-project-search]")
            : null;
        if (search)
            filterInspectorProjectPicker();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape")
            return;
        const picker = document.querySelector("[data-inspector-project-picker]");
        if (!picker || !picker.matches(":popover-open"))
            return;
        event.preventDefault();
        event.stopPropagation();
        setInspectorProjectPickerOpen(false, { restoreFocus: true });
    });
    document.body.addEventListener("htmx:afterSwap", (event) => {
        if (event.detail.target instanceof Element)
            initializeOpenGalleryFilterPanels(event.detail.target);
        if (event.detail.target?.id === "inspector-content" &&
            activeProjectPickerTrigger && !activeProjectPickerTrigger.isConnected) {
            setInspectorProjectPickerOpen(false);
            activeProjectPickerTrigger = null;
            activeProjectPickerImageId = "";
        }
        if (event.detail.target?.id === "inspector-project-picker-results")
            filterInspectorProjectPicker();
    });
    function showInspectorProjectPickerMessage(picker, text) {
        const results = picker?.querySelector("#inspector-project-picker-results");
        if (!results)
            return;
        let message = results.querySelector(".inspector-project-picker-message");
        if (!message) {
            message = document.createElement("p");
            message.className = "inspector-project-picker-message";
            results.prepend(message);
        }
        message.classList.add("inspector-project-picker-message--error");
        message.setAttribute("role", "alert");
        message.textContent = text;
    }
    function inspectorProjectContextId(urlValue) {
        const url = new URL(urlValue, window.location.origin);
        const projectPageMatch = url.pathname.match(/^\/projects\/([0-9]+)\/?$/);
        if (projectPageMatch)
            return projectPageMatch[1];
        return url.pathname.startsWith("/images/") ? url.searchParams.get("project_id") || "" : "";
    }
    async function updateInspectorProjectMembership(button) {
        const picker = button.closest("[data-inspector-project-picker]");
        const imageId = button.dataset.imageId || "";
        const projectId = button.dataset.projectId || "";
        const action = button.dataset.projectAction || "";
        const actionUrl = button.dataset.actionUrl || "";
        const csrfToken = button.dataset.csrfToken || "";
        if (!picker || !imageId || !projectId || !actionUrl || !csrfToken ||
            picker.dataset.imageId !== imageId || !["add", "remove"].includes(action)) {
            showInspectorProjectPickerMessage(picker, "This project action is missing information. Close and reopen the image viewer, then try again.");
            return;
        }
        if (button.disabled)
            return;
        const requestPageUrl = window.location.href;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        const body = new URLSearchParams({
            _csrf: csrfToken,
            image_id: imageId,
            from_inspector: activeProjectPickerTrigger?.hasAttribute("data-inspector-project-picker-toggle") ? "true" : "false",
            from_project_picker: "true",
        });
        if (action === "add")
            body.set("project_id", projectId);
        try {
            const response = await fetch(actionUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
                    "HX-Request": "true",
                    "HX-Current-URL": requestPageUrl,
                    "Accept": "text/html",
                },
                body: body.toString(),
                credentials: "same-origin",
            });
            const responseText = await response.text();
            if (!response.ok) {
                const errorDocument = new DOMParser().parseFromString(responseText, "text/html");
                const message = errorDocument.body.textContent.trim().slice(0, 240);
                throw new Error(message || "The project could not be updated. Please try again.");
            }
            const responseTemplate = document.createElement("template");
            responseTemplate.innerHTML = responseText;
            const incomingResults = responseTemplate.content.querySelector("#inspector-project-picker-results");
            if (!incomingResults)
                throw new Error("The server did not return the updated project list.");
            const membershipError = incomingResults.querySelector(".inspector-project-picker-message--error");
            if (membershipError) {
                throw new Error(membershipError.textContent.trim() || "The project could not be updated. Please try again.");
            }
            const incomingOption = Array.from(incomingResults.querySelectorAll("[data-inspector-project-option]"))
                .find((row) => row.dataset.projectId === projectId);
            const incomingAction = incomingOption?.querySelector("[data-inspector-project-picker-action]");
            const expectedAction = action === "add" ? "remove" : "add";
            if (incomingAction?.dataset.projectAction !== expectedAction) {
                throw new Error("The server did not confirm the requested project membership change.");
            }
            // Never apply a response to a different image if the user navigated while
            // the request was in flight.
            const activePicker = document.querySelector("[data-inspector-project-picker]");
            const activeResults = activePicker?.querySelector("#inspector-project-picker-results");
            const updateCurrentPicker = Boolean(activePicker && activePicker.dataset.imageId === imageId && activeResults);
            if (updateCurrentPicker && activeResults)
                activeResults.replaceWith(incomingResults);
            const incomingSidebar = responseTemplate.content.querySelector("#project-sidebar-list");
            const currentSidebar = document.getElementById("project-sidebar-list");
            if (incomingSidebar && currentSidebar) {
                incomingSidebar.removeAttribute("hx-swap-oob");
                currentSidebar.replaceWith(incomingSidebar);
                window.htmx?.process(incomingSidebar);
                syncProjectsNavigation();
                refreshProjectColorStylesheet();
            }
            const incomingContent = responseTemplate.content.querySelector('#content-region[hx-swap-oob="outerHTML"]');
            if (incomingContent && inspectorProjectContextId(requestPageUrl) === projectId &&
                inspectorProjectContextId(window.location.href) === projectId) {
                const currentContent = document.getElementById("content-region");
                if (currentContent) {
                    const scrollX = window.scrollX;
                    const scrollY = window.scrollY;
                    disconnectGalleryMasonry(currentContent.querySelector("#gallery-grid"));
                    incomingContent.removeAttribute("hx-swap-oob");
                    currentContent.replaceWith(incomingContent);
                    window.htmx?.process(incomingContent);
                    document.body.dispatchEvent(new CustomEvent("htmx:afterSwap", {
                        bubbles: true,
                        detail: { target: incomingContent },
                    }));
                    window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
                }
            }
            if (updateCurrentPicker && incomingAction) {
                filterInspectorProjectPicker();
                pulseConfirmation(incomingAction);
                incomingAction.focus({ preventScroll: true });
            }
        }
        catch (error) {
            if (picker.isConnected && picker.dataset.imageId === imageId) {
                showInspectorProjectPickerMessage(picker, error instanceof Error ? error.message : "The project could not be updated. Please try again.");
            }
        }
        finally {
            if (button.isConnected) {
                button.disabled = false;
                button.removeAttribute("aria-busy");
            }
        }
    }
    // Use click delegation rather than form submission. These buttons live inside
    // a dialog whose contents are replaced by HTMX; direct click handling avoids
    // nested-form parsing and submit-event interception entirely.
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const actionButton = target?.closest("[data-inspector-project-picker-action]");
        if (!actionButton)
            return;
        event.preventDefault();
        event.stopImmediatePropagation();
        void updateInspectorProjectMembership(actionButton);
    }, true);
    document.addEventListener("toggle", (event) => {
        const picker = event.target;
        if (!(picker instanceof HTMLElement) || !picker.matches("[data-inspector-project-picker]"))
            return;
        const open = picker.matches(":popover-open");
        activeProjectPickerTrigger?.setAttribute("aria-expanded", String(open));
        setProjectPickerCardOpenState(activeProjectPickerTrigger, open);
    }, true);
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const pickerToggle = target?.closest("[data-inspector-project-picker-toggle], [data-project-picker-trigger]");
        if (pickerToggle) {
            const picker = document.querySelector("[data-inspector-project-picker]");
            const isOpen = Boolean(picker?.matches(":popover-open"));
            const isSameTrigger = activeProjectPickerTrigger === pickerToggle;
            if (isOpen && isSameTrigger)
                setInspectorProjectPickerOpen(false);
            else
                setInspectorProjectPickerOpen(true, { focusSearch: true, resetSearch: true }, pickerToggle);
            return;
        }
        const zoomControl = target?.closest("[data-inspector-zoom]");
        if (zoomControl) {
            const zoomAction = zoomControl.dataset.inspectorZoom;
            if (zoomAction === "in" || zoomAction === "out" || zoomAction === "reset") {
                setInspectorZoom(zoomAction);
            }
            return;
        }
        if (target?.closest("[data-close-inspector]"))
            closeInspector();
        const projectsToggle = target?.closest("[data-projects-toggle]");
        if (projectsToggle) {
            const expanded = projectsToggle.getAttribute("aria-expanded") !== "true";
            savedProjectsExpanded = String(expanded);
            try {
                localStorage.setItem("local-design-library-projects-expanded", String(expanded));
            }
            catch (_) { }
            syncProjectsNavigation();
            return;
        }
        const createTrigger = target?.closest("[data-open-project-create]");
        if (createTrigger) {
            if (createTrigger.hasAttribute("data-project-picker-create")) {
                setInspectorProjectPickerOpen(false);
            }
            openProjectEditor(createTrigger);
            return;
        }
        const editTrigger = target?.closest("[data-open-project-editor]");
        if (editTrigger) {
            closeProjectActionPopovers();
            openProjectEditor(editTrigger);
            return;
        }
        if (target?.closest("[data-close-project-editor]")) {
            document.getElementById("project-editor-dialog")?.close();
            return;
        }
        if (target?.closest("[data-open-add-folder]")) {
            const addFolderDialog = document.getElementById("add-folder-dialog");
            if (addFolderDialog && !addFolderDialog.open) {
                addFolderDialog.showModal();
                notifications.pauseForDialog();
            }
            return;
        }
        const closeButton = target?.closest("[data-close-add-folder]");
        if (closeButton) {
            closeButton.closest("dialog")?.close();
            return;
        }
        const addDialog = target?.closest("[data-add-folder-dialog]");
        if (addDialog && target === addDialog && addDialog.open)
            addDialog.close();
    });
    document.addEventListener("toggle", (event) => {
        const popover = event.target;
        if (!(popover instanceof HTMLElement) || !popover.matches("[data-project-popover]"))
            return;
        const open = popover.matches(":popover-open");
        const trigger = Array.from(document.querySelectorAll("[popovertarget]")).find((button) => button.getAttribute("popovertarget") === popover.id);
        trigger?.setAttribute("aria-expanded", String(open));
    }, true);
    const pendingConfirmations = new WeakSet();
    document.addEventListener("submit", async (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-app-confirm"))
            return;
        if (form.dataset.confirmPassed === "true") {
            delete form.dataset.confirmPassed;
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (pendingConfirmations.has(form))
            return;
        const modal = document.getElementById("app-confirm-dialog");
        if (!modal || modal.open)
            return;
        pendingConfirmations.add(form);
        const title = modal.querySelector("#app-confirm-title");
        const message = modal.querySelector("#app-confirm-message");
        const confirmButton = modal.querySelector("[data-confirm-submit]");
        if (title)
            title.textContent = form.dataset.confirmTitle || "Continue?";
        if (message)
            message.textContent = form.dataset.confirmMessage || "Are you sure you want to continue?";
        if (confirmButton)
            confirmButton.textContent = form.dataset.confirmLabel || "Confirm";
        const result = await new Promise((resolve) => {
            modal.addEventListener("close", () => resolve(modal.returnValue), { once: true });
            modal.returnValue = "";
            modal.showModal();
            notifications.pauseForDialog();
        });
        pendingConfirmations.delete(form);
        if (result === "confirm" && form.isConnected) {
            form.dataset.confirmPassed = "true";
            if (event.submitter instanceof HTMLElement && event.submitter.form === form)
                form.requestSubmit(event.submitter);
            else
                form.requestSubmit();
        }
    }, true);
    bindCurrentPage();
    restoreSourceFormFeedback(document);
    restoreProjectEditor();
    function htmxRequestForm(element) {
        if (element instanceof HTMLFormElement)
            return element;
        return element?.closest("form") || null;
    }
    // Capture source-action intent from the native form submit itself. HTMX swap
    // events may identify the settings-panel DIV rather than the originating form.
    document.addEventListener("submit", (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement))
            return;
        if (form.matches(".source-add-form")) {
            pendingAddFolderFocusReturn = document.getElementById("add-folder-dialog")?.open === true;
            pendingSourceActionFocus = null;
            return;
        }
        const action = form.dataset.sourceAction;
        if (action !== "edit" && action !== "visibility" && action !== "remove")
            return;
        const sourceRow = form.closest(".source-row");
        const rowIndex = sourceRow?.parentElement ? Array.from(sourceRow.parentElement.children).indexOf(sourceRow) : -1;
        pendingSourceActionFocus = sourceRow?.dataset.sourceId && rowIndex >= 0
            ? { action, sourceId: sourceRow.dataset.sourceId, rowIndex }
            : null;
    }, true);
    document.body.addEventListener("htmx:afterRequest", (event) => {
        if (event.detail.target?.id === "inspector-content" && !event.detail.successful) {
            pendingInspectorNavigationUrl = null;
        }
        const form = htmxRequestForm(event.detail.elt);
        if (form?.dataset.projectSidebarAction)
            pendingProjectSidebarFocus = null;
        if (!event.detail.successful) {
            pendingAddFolderFocusReturn = false;
            pendingSourceActionFocus = null;
        }
        const pinButton = form?.querySelector("[data-project-pin-toggle]") || null;
        if (pinButton && !event.detail.successful && pendingProjectPinId === pinButton.dataset.projectId) {
            pendingProjectPinId = null;
            pendingProjectSidebarPositions = null;
            pendingProjectPickerPositions = null;
            pendingProjectPickerPinId = null;
            pinButton.classList.remove("is-toggling");
        }
        if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-project-editor-form"))
            return;
        const modal = document.getElementById("project-editor-dialog");
        const feedback = modal?.querySelector("[data-project-editor-feedback]");
        const xhr = event.detail.xhr;
        let errorMessage = "";
        if (xhr?.responseText) {
            const response = new DOMParser().parseFromString(xhr.responseText, "text/html");
            errorMessage = response.querySelector(".project-form-message--error, .project-action-result--error")?.textContent.trim() || "";
        }
        if (errorMessage) {
            if (feedback)
                feedback.textContent = errorMessage;
            form.querySelector('[name="name"]')?.focus();
            return;
        }
        if (event.detail.successful) {
            const fromProjectPicker = form.elements.namedItem("from_project_picker")?.value === "true";
            const imageId = form.elements.namedItem("image_id")?.value || "";
            refreshProjectColorStylesheet();
            if (modal?.open)
                modal.close();
            if (fromProjectPicker) {
                window.requestAnimationFrame(() => {
                    if (activeProjectPickerTrigger?.isConnected &&
                        activeProjectPickerImageId === imageId &&
                        document.querySelector("[data-inspector-project-picker]")?.dataset.imageId === imageId) {
                        setInspectorProjectPickerOpen(true, { focusSearch: true, resetSearch: true }, activeProjectPickerTrigger);
                    }
                });
            }
        }
    });
    document.body.addEventListener("htmx:beforeRequest", (event) => {
        const form = event.detail.elt;
        if (form instanceof HTMLFormElement && form.dataset.projectSidebarAction) {
            pendingProjectSidebarFocus = null;
            const action = form.dataset.projectSidebarAction;
            const root = form.closest("#project-sidebar-list");
            const row = form.closest(".sidebar-project-row");
            const list = row?.parentElement;
            const projectId = form.dataset.projectId;
            const rowIndex = row && list ? Array.from(list.children).indexOf(row) : -1;
            if (root && row && list && projectId && rowIndex >= 0 &&
                (action === "pin" || action === "color" || action === "archive" || action === "restore" || action === "remove")) {
                pendingProjectSidebarFocus = {
                    action,
                    projectId,
                    rowIndex,
                    archived: list.classList.contains("sidebar-project-list--archived"),
                    archivedSectionOpen: root.querySelector("details.sidebar-archived-projects")?.open === true,
                    sidebarPin: form.classList.contains("sidebar-project-pin-form"),
                };
            }
        }
        if (event.detail.target?.id !== "inspector-content")
            return;
        const trigger = event.detail.elt;
        if (trigger instanceof HTMLAnchorElement && trigger.hasAttribute("data-inspector-nav")) {
            pendingInspectorNavigationUrl = trigger.href;
            // Direct /images/:id pages already have a viewer entry but no gallery
            // background entry to preserve.
            if (!inspectorOpenedViaHtmx && dialog?.open && location.pathname.startsWith("/images/")) {
                inspectorOpenedViaHtmx = true;
                inspectorBackgroundUrl = null;
                inspectorViewerUrl = location.href;
            }
            return;
        }
        pendingInspectorNavigationUrl = null;
        inspectorBackgroundUrl = location.href;
        inspectorViewerUrl = trigger instanceof HTMLAnchorElement ? trigger.href : null;
        inspectorSharedImageOrigin = trigger instanceof HTMLAnchorElement
            ? trigger.closest(".image-tile[data-image-id]")?.querySelector(".image-frame img[data-image-reveal-id]") || null
            : null;
    });
    document.body.addEventListener("htmx:beforeSwap", (event) => {
        const target = event.detail.target;
        const form = htmxRequestForm(event.detail.elt);
        if (target?.id === "settings-panel-content") {
            // Fall back to the request element only when it is the actual source form.
            // Otherwise preserve the intent recorded by the native submit listener.
            if (form?.dataset.sourceAction) {
                const sourceRow = form.closest(".source-row");
                const rowIndex = sourceRow?.parentElement ? Array.from(sourceRow.parentElement.children).indexOf(sourceRow) : -1;
                const action = form.dataset.sourceAction;
                if (sourceRow?.dataset.sourceId && rowIndex >= 0 &&
                    (action === "edit" || action === "visibility" || action === "remove")) {
                    pendingSourceActionFocus = { action, sourceId: sourceRow.dataset.sourceId, rowIndex };
                }
            }
            if (form?.matches(".source-add-form")) {
                pendingAddFolderFocusReturn = document.getElementById("add-folder-dialog")?.open === true;
            }
        }
        if (target?.id === "content-region") {
            // A different page is replacing the background. The previous viewer
            // history shortcut must no longer intercept navigation for that page.
            inspectorOpenedViaHtmx = false;
            inspectorBackgroundUrl = null;
            inspectorViewerUrl = null;
            disconnectGalleryCategoryRails(target);
            disconnectGalleryMasonry(target.querySelector("#gallery-grid"));
        }
    });
    document.body.addEventListener("htmx:afterSwap", (event) => {
        const target = event.detail.target;
        if (target?.id === "inspector-content") {
            if (pendingInspectorNavigationUrl) {
                // Replace the current viewer entry rather than pushing another entry:
                // closing the viewer must always return directly to the gallery.
                history.replaceState(history.state, "", pendingInspectorNavigationUrl);
                inspectorViewerUrl = pendingInspectorNavigationUrl;
                pendingInspectorNavigationUrl = null;
            }
            inspectorOpenedViaHtmx = true;
            formatInspectorDates(target);
            enableInspectorZoom(target);
            if (dialog && !dialog.open)
                showInspectorDialog(inspectorSharedImageOrigin);
            if (dialog)
                dialog.scrollTop = 0;
            target.querySelector("[data-inspector-viewport]")?.scrollTo(0, 0);
            target.querySelector(".inspector-details")?.scrollTo(0, 0);
        }
        if (target?.id === "content-region" || target?.id === "project-sidebar-list")
            syncProjectsNavigation();
        if (target?.id === "project-sidebar-list") {
            // outerHTML swaps detach the original target; measure the replacement rows now on screen.
            const projectSidebar = document.getElementById("project-sidebar-list");
            if (projectSidebar) {
                refreshProjectColorStylesheet();
                finishProjectPinMutation(projectSidebar);
                restoreProjectSidebarActionFocus(projectSidebar);
            }
        }
        const sourceRoot = target?.isConnected ? target : (target?.id && document.getElementById(target.id)) || document;
        setupGalleryCategoryRails(sourceRoot);
        setupThumbnailImageReveal(sourceRoot);
        notifications.processSources(sourceRoot);
        if (target?.id === "settings-panel-content") {
            const sourceActionFocus = pendingSourceActionFocus;
            const hasSourceFormError = !!sourceRoot.querySelector("[data-source-form-error]");
            const restoreAddFolderFocus = pendingAddFolderFocusReturn && !hasSourceFormError;
            const sourceRequestStatus = event.detail.xhr?.status ?? 0;
            const sourceRequestSucceeded = sourceRequestStatus >= 200 && sourceRequestStatus < 300;
            pendingSourceActionFocus = null;
            pendingAddFolderFocusReturn = false;
            restoreSourceFormFeedback(sourceRoot);
            if (restoreAddFolderFocus) {
                window.requestAnimationFrame(() => {
                    const addFolderButton = sourceRoot.querySelector("[data-open-add-folder]");
                    addFolderButton?.focus({ preventScroll: true });
                    if (sourceRequestSucceeded)
                        pulseConfirmation(addFolderButton);
                });
            }
            if (sourceActionFocus && !hasSourceFormError) {
                window.requestAnimationFrame(() => {
                    const sourceRows = Array.from(sourceRoot.querySelectorAll(".source-row"));
                    const sourceRow = sourceRows.find((row) => row.dataset.sourceId === sourceActionFocus.sourceId);
                    let focusTarget = null;
                    let pulseTarget = null;
                    if (sourceActionFocus.action === "edit") {
                        focusTarget = sourceRow?.querySelector(".source-edit-form input[name=path]") || null;
                        pulseTarget = sourceRow?.querySelector('.source-edit-form [data-confirmation-pulse]') || null;
                    }
                    else if (sourceActionFocus.action === "visibility") {
                        focusTarget = sourceRow?.querySelector('[data-source-action="visibility"] button[type="submit"]') || null;
                        pulseTarget = focusTarget;
                    }
                    else {
                        const adjacentRow = sourceRows[Math.min(sourceActionFocus.rowIndex, sourceRows.length - 1)];
                        focusTarget = adjacentRow?.querySelector(".source-edit-form input[name=path]") ||
                            sourceRoot.querySelector("[data-open-add-folder]");
                    }
                    focusTarget?.focus({ preventScroll: true });
                    if (sourceRequestSucceeded && sourceActionFocus.action !== "remove")
                        pulseConfirmation(pulseTarget);
                });
            }
        }
        if (target?.id === "gallery-grid") {
            const seen = new Set();
            Array.from(target.children).forEach((tile) => {
                const id = tile.dataset.imageId;
                if (id && seen.has(id))
                    tile.remove();
                else if (id)
                    seen.add(id);
            });
            setupGalleryMasonry(target);
        }
        if (target?.id === "content-region") {
            setupGalleryMasonry(target.querySelector("#gallery-grid"));
        }
        if (target?.id === "settings-panel-content" || target?.id === "content-region") {
            window.setTimeout(() => {
                syncSettingsNavigation();
                if (target.id === "content-region") {
                    pushCleanGalleryUrl();
                    syncFiltersFromLocation({ preserveSearchInput: true });
                    shell.dataset.sidebarOpen = "false";
                    updateSidebarLabel();
                    scheduleGalleryRefresh();
                }
            }, 0);
        }
    });
    document.body.addEventListener("htmx:oobAfterSwap", (event) => {
        if (event.detail.target instanceof HTMLElement && event.detail.target.id === "project-sidebar-list") {
            syncProjectsNavigation();
            const projectSidebar = document.getElementById("project-sidebar-list");
            if (projectSidebar) {
                finishProjectPinMutation(projectSidebar);
                restoreProjectSidebarActionFocus(projectSidebar);
            }
        }
        notifications.processSources(event.detail.target || document);
    });
    // HTMX restores cached body markup with fresh nodes, so reconnect page controls after back navigation.
    document.body.addEventListener("htmx:historyRestore", () => {
        bindCurrentPage();
        // History restoration creates fresh gallery nodes; reconnect the observer
        // so image loads and responsive resizes recalculate their masonry spans.
        setupGalleryMasonry(document.querySelector("#gallery-grid"));
        setupGalleryCategoryRails(document);
        setupThumbnailImageReveal(document);
        restoreProjectEditor();
        syncFiltersFromLocation();
        syncSettingsNavigation();
        updateThemeLabel();
        updateSidebarLabel();
        notifications.processSources(document);
        notifications.updateAges();
        notifications.syncControls();
        scheduleGalleryRefresh();
    });
    mobileQuery.addEventListener("change", () => {
        if (!mobileQuery.matches)
            shell.dataset.sidebarOpen = "false";
        updateSidebarLabel();
    });
    notifications.updateAges();
    updateThemeLabel();
    updateSidebarLabel();
    syncFiltersFromLocation();
    syncSettingsNavigation();
    notifications.processSources(document);
    notifications.syncControls();
    let pendingProjectDrag = null;
    let activeProjectDrag = null;
    function projectGridCards(grid) {
        return Array.from(grid.querySelectorAll("[data-project-image-card]"));
    }
    function clearProjectDropMarkers(grid) {
        grid.querySelectorAll("[data-drop-edge]").forEach((card) => {
            card.classList.remove("is-drop-target--before", "is-drop-target--after");
            delete card.dataset.dropEdge;
        });
    }
    function restoreProjectDrag(state) {
        if (state.mode === "pointer" && state.didMove)
            state.card.dataset.draggedAt = String(Date.now());
        clearProjectDropMarkers(state.grid);
        state.grid.classList.remove("is-dragging");
        state.card.classList.remove("is-drag-source");
        state.original.forEach((card) => state.grid.append(card));
        state.card.focus({ preventScroll: true });
        activeProjectDrag = null;
    }
    function moveProjectCard(state, index) {
        const cards = projectGridCards(state.grid).filter((card) => card !== state.card);
        const targetIndex = Math.max(0, Math.min(index, cards.length));
        if (cards[targetIndex])
            state.grid.insertBefore(state.card, cards[targetIndex]);
        else
            state.grid.append(state.card);
    }
    async function saveProjectImageOrder(state) {
        const grid = state.grid;
        const ids = projectGridCards(grid).map((card) => Number(card.dataset.imageId));
        if (ids.length < 2 || ids.every((id, index) => id === Number(state.original[index]?.dataset.imageId)))
            return;
        grid.dataset.savingOrder = "true";
        try {
            const reorderUrl = grid.dataset.reorderUrl || "";
            const csrfToken = grid.dataset.csrf || "";
            if (!reorderUrl || !csrfToken)
                throw new Error("Image order could not be saved because the project form has expired.");
            const response = await fetch(reorderUrl, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "HX-Request": "true", "HX-Current-URL": location.href },
                body: new URLSearchParams({ _csrf: csrfToken, image_ids: JSON.stringify(ids) }),
                credentials: "same-origin",
            });
            if (!response.ok) {
                let message = "Image order could not be saved.";
                try {
                    message = (await response.json()).error || message;
                }
                catch (_) { }
                throw new Error(message);
            }
            notifications.notify("project-reorder:" + crypto.randomUUID(), "success", "Moodboard order saved.");
        }
        catch (error) {
            state.original.forEach((card) => grid.append(card));
            notifications.notify("project-reorder:" + crypto.randomUUID(), "error", (error instanceof Error ? error.message : "Image order could not be saved.") + " Your previous arrangement was restored.");
        }
        finally {
            delete grid.dataset.savingOrder;
        }
    }
    function finishProjectDrag(state, cancel = false) {
        if (activeProjectDrag !== state)
            return;
        if (cancel) {
            restoreProjectDrag(state);
            notifications.announce("Image order change canceled.");
            return;
        }
        clearProjectDropMarkers(state.grid);
        state.grid.classList.remove("is-dragging");
        state.card.classList.remove("is-drag-source");
        activeProjectDrag = null;
        void saveProjectImageOrder(state);
    }
    function projectDropTarget(state, x, y) {
        const candidates = projectGridCards(state.grid).filter((card) => card !== state.card);
        clearProjectDropMarkers(state.grid);
        if (!candidates.length)
            return null;
        const gap = parseFloat(getComputedStyle(state.grid).columnGap) || 0;
        let nearest = null;
        let distance = Infinity;
        for (let index = 0; index <= candidates.length; index++) {
            const before = index < candidates.length;
            const card = candidates[before ? index : index - 1];
            const rect = card.getBoundingClientRect();
            let markerX = before ? rect.left - gap / 2 : rect.right + gap / 2;
            if (index > 0 && before) {
                const previousRect = candidates[index - 1].getBoundingClientRect();
                const sameRow = Math.abs(previousRect.top - rect.top) < Math.min(previousRect.height, rect.height) / 2;
                if (sameRow)
                    markerX = (previousRect.right + rect.left) / 2;
            }
            const nearestY = Math.max(rect.top + 8, Math.min(y, rect.bottom - 8));
            const nextDistance = Math.hypot(x - markerX, y - nearestY);
            if (nextDistance < distance) {
                nearest = { card, before, markerX };
                distance = nextDistance;
            }
        }
        if (!nearest)
            return null;
        nearest.card.dataset.dropEdge = nearest.before ? "left" : "right";
        nearest.card.classList.add(nearest.before ? "is-drop-target--before" : "is-drop-target--after");
        return nearest;
    }
    function startProjectPointerDrag(state, event) {
        pendingProjectDrag = null;
        activeProjectDrag = state;
        state.didMove = true;
        state.grid.classList.add("is-dragging");
        state.card.classList.add("is-drag-source");
        state.card.focus({ preventScroll: true });
        try {
            state.card.setPointerCapture(event.pointerId);
        }
        catch (_) { }
    }
    document.addEventListener("pointerdown", (event) => {
        const card = event.target instanceof Element ? event.target.closest("[data-project-image-card]") : null;
        const grid = card?.closest("[data-project-image-grid]");
        if (!card || !grid || event.button !== 0 || !event.isPrimary || activeProjectDrag || pendingProjectDrag || grid.dataset.savingOrder === "true")
            return;
        pendingProjectDrag = { grid, card, original: projectGridCards(grid), mode: "pointer", pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, didMove: false, target: null };
    });
    document.addEventListener("pointermove", (event) => {
        let state = activeProjectDrag;
        if (!state && pendingProjectDrag?.pointerId === event.pointerId) {
            const pending = pendingProjectDrag;
            if (Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) < 6)
                return;
            event.preventDefault();
            startProjectPointerDrag(pending, event);
            state = activeProjectDrag;
        }
        if (!state || state.mode !== "pointer" || state.pointerId !== event.pointerId)
            return;
        event.preventDefault();
        if (event.clientY < 56)
            window.scrollBy(0, -12);
        else if (event.clientY > innerHeight - 56)
            window.scrollBy(0, 12);
        state.target = projectDropTarget(state, event.clientX, event.clientY);
    }, { capture: true, passive: false });
    document.addEventListener("pointerup", (event) => {
        if (pendingProjectDrag?.pointerId === event.pointerId) {
            pendingProjectDrag = null;
            return;
        }
        const state = activeProjectDrag;
        if (!state || state.mode !== "pointer" || state.pointerId !== event.pointerId)
            return;
        event.preventDefault();
        state.card.dataset.draggedAt = String(Date.now());
        const rect = state.card.getBoundingClientRect();
        state.target = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom
            ? null : projectDropTarget(state, event.clientX, event.clientY);
        if (state.target) {
            if (state.target.before)
                state.grid.insertBefore(state.card, state.target.card);
            else
                state.grid.insertBefore(state.card, state.target.card.nextSibling);
            state.card.scrollIntoView({ block: "nearest", inline: "nearest" });
            state.card.focus({ preventScroll: true });
        }
        finishProjectDrag(state);
    });
    document.addEventListener("pointercancel", (event) => {
        if (pendingProjectDrag?.pointerId === event.pointerId) {
            pendingProjectDrag = null;
            return;
        }
        const state = activeProjectDrag;
        if (state?.mode === "pointer" && state.pointerId === event.pointerId)
            finishProjectDrag(state, true);
    });
    document.addEventListener("dragstart", (event) => {
        if (event.target instanceof Element && event.target.closest("[data-project-image-grid]"))
            event.preventDefault();
    });
    document.addEventListener("click", (event) => {
        const card = event.target instanceof Element ? event.target.closest("[data-project-image-card]") : null;
        const draggedAt = Number(card?.dataset.draggedAt);
        if (card && draggedAt && Date.now() - draggedAt < 900) {
            delete card.dataset.draggedAt;
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);
    document.addEventListener("keydown", (event) => {
        const card = event.target instanceof Element ? event.target.closest("[data-project-image-card]") : null;
        const focusedCard = card && event.target === card;
        let state = activeProjectDrag;
        if (state?.mode === "pointer" && event.key === "Escape") {
            event.preventDefault();
            try {
                state.card.releasePointerCapture(state.pointerId);
            }
            catch (_) { }
            finishProjectDrag(state, true);
            return;
        }
        const cardGrid = card?.closest("[data-project-image-grid]") || null;
        if (!state && card && focusedCard && gridReady(cardGrid) && (event.key === " " || event.key === "Enter")) {
            event.preventDefault();
            const grid = cardGrid;
            state = { grid, card, original: projectGridCards(grid), mode: "keyboard", target: null };
            activeProjectDrag = state;
            grid.classList.add("is-dragging");
            card.classList.add("is-drag-source");
            notifications.announce("Picked up image. Use the arrow keys to move it, Space to drop, or Escape to cancel.");
            return;
        }
        if (!state || state.mode !== "keyboard" || state.card !== card)
            return;
        if (event.key === "Escape") {
            event.preventDefault();
            finishProjectDrag(state, true);
            return;
        }
        if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            finishProjectDrag(state);
            return;
        }
        const columns = Math.max(1, getComputedStyle(state.grid).gridTemplateColumns.trim().split(/\s+/).length);
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
        if (!delta)
            return;
        event.preventDefault();
        const cards = projectGridCards(state.grid);
        const currentIndex = cards.indexOf(state.card);
        const nextIndex = Math.max(0, Math.min(cards.length - 1, currentIndex + delta));
        if (nextIndex === currentIndex)
            return;
        moveProjectCard(state, cards.indexOf(state.card) + delta);
        state.card.scrollIntoView({ block: "nearest", inline: "nearest" });
        state.card.focus({ preventScroll: true });
        const position = projectGridCards(state.grid).indexOf(state.card) + 1;
        notifications.announce("Image moved to position " + position + " of " + cards.length + ".");
    });
    function gridReady(grid) { return Boolean(grid && grid.dataset.savingOrder !== "true"); }
    let galleryRefreshTimer = null;
    let galleryRefreshInFlight = false;
    function updateGalleryResults(current, incoming) {
        const currentCount = current.querySelector(".result-count strong");
        const incomingCount = incoming.querySelector(".result-count strong");
        if (currentCount && incomingCount)
            currentCount.textContent = incomingCount.textContent;
        const currentResults = current.querySelector("#gallery-results");
        const incomingResults = incoming.querySelector("#gallery-results");
        if (!currentResults || !incomingResults)
            return;
        const currentGrid = currentResults.querySelector("#gallery-grid");
        const incomingGrid = incomingResults.querySelector("#gallery-grid");
        if (!currentGrid && incomingGrid) {
            const nextResults = incomingResults.cloneNode(true);
            currentResults.replaceWith(nextResults);
            const newGrid = nextResults.querySelector("#gallery-grid");
            setupGalleryMasonry(newGrid);
            window.htmx?.process(nextResults);
            if (newGrid) {
                document.body.dispatchEvent(new CustomEvent("htmx:afterSwap", {
                    bubbles: true,
                    detail: { target: newGrid },
                }));
            }
            return;
        }
        if (currentGrid && !incomingGrid) {
            if (incoming.dataset.indexing !== "true") {
                disconnectGalleryMasonry(currentGrid);
                currentResults.replaceWith(incomingResults.cloneNode(true));
            }
            return;
        }
        if (!currentGrid && !incomingGrid) {
            if (incoming.dataset.indexing !== "true")
                currentResults.replaceWith(incomingResults.cloneNode(true));
            return;
        }
        if (!currentGrid || !incomingGrid)
            return;
        const known = new Set(Array.from(currentGrid.children).map((tile) => tile.dataset.imageId));
        const nextTiles = Array.from(incomingGrid.children);
        nextTiles.forEach((nextTile, index) => {
            const id = nextTile.dataset.imageId;
            if (!id || known.has(id))
                return;
            let anchor = null;
            for (let i = index + 1; i < nextTiles.length; i++) {
                const nextId = nextTiles[i].dataset.imageId;
                if (nextId && known.has(nextId)) {
                    anchor = Array.from(currentGrid.children).find((tile) => tile.dataset.imageId === nextId) || null;
                    if (anchor)
                        break;
                }
            }
            if (!anchor)
                anchor = currentGrid.children[nextTiles.length] || null;
            const tile = nextTile.cloneNode(true);
            currentGrid.insertBefore(tile, anchor);
            known.add(id);
            window.htmx?.process(tile);
        });
        const currentPagination = currentResults.querySelector("#gallery-pagination-bar");
        const incomingPagination = incomingResults.querySelector("#gallery-pagination-bar");
        if (currentPagination && incomingPagination) {
            const currentSummary = currentPagination.querySelector("#gallery-pagination-summary");
            const incomingSummary = incomingPagination.querySelector("#gallery-pagination-summary");
            if (currentSummary && incomingSummary)
                currentSummary.replaceWith(incomingSummary.cloneNode(true));
            const currentLinks = currentPagination.querySelector("#gallery-pagination-links");
            const incomingLinks = incomingPagination.querySelector("#gallery-pagination-links");
            if (currentLinks && incomingLinks && currentLinks.outerHTML !== incomingLinks.outerHTML) {
                currentLinks.replaceWith(incomingLinks.cloneNode(true));
                window.htmx?.process(currentPagination);
                document.body.dispatchEvent(new CustomEvent("htmx:oobAfterSwap", {
                    bubbles: true,
                    detail: { target: currentPagination.querySelector("#gallery-pagination-links") },
                }));
            }
            const pageCount = Number(currentPagination.querySelector("#gallery-pagination-links")?.dataset.pageCount || 0);
            currentPagination.hidden = pageCount < 2;
            const paginationNav = currentPagination.querySelector("#gallery-pagination");
            if (paginationNav)
                paginationNav.hidden = pageCount < 2;
        }
        setupGalleryMasonry(currentGrid);
    }
    function scheduleGalleryRefresh(delay = 2000) {
        if (galleryRefreshTimer !== null)
            window.clearTimeout(galleryRefreshTimer);
        const region = document.getElementById("content-region");
        if (region?.dataset.indexing !== "true" || !region.dataset.refreshHref)
            return;
        const href = region.dataset.refreshHref;
        galleryRefreshTimer = window.setTimeout(() => refreshGallery(href), delay);
    }
    async function refreshGallery(href) {
        if (galleryRefreshInFlight) {
            scheduleGalleryRefresh(500);
            return;
        }
        galleryRefreshInFlight = true;
        try {
            const response = await fetch(href, { headers: { "HX-Request": "true" } });
            if (!response.ok)
                throw new Error("Gallery refresh failed");
            const template = document.createElement("template");
            template.innerHTML = await response.text();
            const incoming = template.content.querySelector("#content-region");
            const current = document.getElementById("content-region");
            if (!incoming || !current || current.dataset.indexing !== "true" || current.dataset.refreshHref !== href)
                return;
            const nextStatus = incoming.querySelector("#scan-status");
            const currentStatus = current.querySelector("#scan-status");
            if (nextStatus && currentStatus)
                currentStatus.replaceWith(nextStatus.cloneNode(true));
            current.dataset.indexing = incoming.dataset.indexing;
            current.dataset.refreshHref = incoming.dataset.refreshHref;
            notifications.processSources(current);
            updateGalleryResults(current, incoming);
            scheduleGalleryRefresh();
        }
        catch (_) {
            scheduleGalleryRefresh(5000);
        }
        finally {
            galleryRefreshInFlight = false;
        }
    }
    setupGalleryMasonry(document.querySelector("#gallery-grid"));
    setupGalleryCategoryRails(document);
    setupThumbnailImageReveal(document);
    scheduleGalleryRefresh();
})();
