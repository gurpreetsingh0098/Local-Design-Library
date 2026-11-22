(() => {
  let shell = document.getElementById("app-shell");
  if (!shell) return;

  let dialog = document.getElementById("inspector");
  let inspectorOpenedViaHtmx = false;
  let inspectorBackgroundUrl = null;
  let inspectorViewerUrl = null;
  let pendingInspectorNavigationUrl = null;
  let inspectorNavPointer = null;
  let searchInput = document.getElementById("global-search");
  let categoryInput = document.getElementById("search-category");
  let sortInput = document.getElementById("search-sort");
  let themeButton = document.querySelector("[data-theme-toggle]");
  let sidebarButton = document.querySelector("[data-sidebar-toggle]");
  const mobileQuery = window.matchMedia("(max-width: 760px)");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  let savedTheme = null;
  let savedCollapse = null;
  let savedProjectsExpanded = null;
  let pendingProjectPinId = null;
  let projectColorCloseTimer = null;
  try {
    savedTheme = localStorage.getItem("local-design-library-theme");
    savedCollapse = localStorage.getItem("local-design-library-sidebar");
    savedProjectsExpanded = localStorage.getItem("local-design-library-projects-expanded");
  } catch (_) {}

  let notificationToggle = document.querySelector("[data-notification-toggle]");
  const notificationRegion = document.getElementById("notification-region");
  const notificationList = notificationRegion?.querySelector("[data-notification-list]");
  const notificationCount = document.querySelector("[data-notification-count]");
  const notificationEmpty = notificationRegion?.querySelector("[data-notification-empty]");
  const notificationClearAll = notificationRegion?.querySelector("[data-notification-clear-all]");
  const notificationToastStack = document.getElementById("notification-toast-stack");
  const projectColorStylesheet = document.getElementById("project-color-stylesheet");
  const notificationAnnouncer = document.getElementById("notification-announcer");
  const notificationStates = new Map();
  const notificationToasts = new Map();
  let activeScanNotificationId = null;
  let notificationPanelOpenState = false;
  const hasPopover = typeof notificationRegion?.showPopover === "function";
  const hasToastPopover = typeof notificationToastStack?.showPopover === "function";
  if (notificationToastStack) {
    notificationToastStack.dataset.open = "false";
    if (!hasToastPopover) {
      notificationToastStack.removeAttribute("popover");
      notificationToastStack.hidden = true;
    }
  }
  const relativeTimeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (notificationRegion && !hasPopover) notificationRegion.removeAttribute("popover");

  // CSS columns fill each vertical column before moving to the next one.
  // Use row-flowing CSS Grid instead, measuring each card and spanning enough
  // small grid tracks to retain the masonry appearance without reordering the
  // gallery's left-to-right DOM reading order.
  const galleryMasonryObservers = new WeakMap();
  const galleryMasonryFrames = new WeakMap();

  function scheduleGalleryMasonryLayout(grid) {
    if (!grid?.isConnected || galleryMasonryFrames.has(grid)) return;

    const frame = window.requestAnimationFrame(() => {
      galleryMasonryFrames.delete(grid);
      if (!grid.isConnected || !grid.classList.contains("is-masonry")) return;

      const styles = window.getComputedStyle(grid);
      const trackHeight = Number.parseFloat(styles.gridAutoRows);
      const rowGap = Number.parseFloat(styles.rowGap) || 0;
      if (!Number.isFinite(trackHeight) || trackHeight <= 0) return;

      Array.from(grid.children).forEach((tile) => {
        if (!tile.classList.contains("image-tile")) return;
        const height = tile.getBoundingClientRect().height;
        if (!Number.isFinite(height) || height <= 0) return;

        const span = Math.max(1, Math.ceil((height + rowGap) / (trackHeight + rowGap)));
        if (tile.style.getPropertyValue("--gallery-row-span") !== String(span)) {
          tile.style.setProperty("--gallery-row-span", String(span));
        }
      });
    });

    galleryMasonryFrames.set(grid, frame);
  }

  function setupGalleryMasonry(grid) {
    if (!grid) return;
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
      if (!tile.classList.contains("image-tile")) return;
      // A history snapshot can preserve old DOM data attributes after its
      // original ResizeObserver has been discarded. Observe unconditionally:
      // calling observe twice for the same target is safe and idempotent.
      delete tile.dataset.masonryObserved;
      observer.observe(tile);
    });

    scheduleGalleryMasonryLayout(grid);
  }

  function disconnectGalleryMasonry(grid) {
    if (!grid) return;
    galleryMasonryObservers.get(grid)?.disconnect();
    galleryMasonryObservers.delete(grid);

    const frame = galleryMasonryFrames.get(grid);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    galleryMasonryFrames.delete(grid);
  }

  function setNotificationToastStackVisible(visible) {
    if (!notificationToastStack) return;
    const shouldOpen = Boolean(visible) && !notificationPanelIsOpen() && !document.querySelector("dialog[open]");
    notificationToastStack.dataset.open = String(shouldOpen);
    if (hasToastPopover) {
      const isOpen = notificationToastStack.matches(":popover-open");
      if (shouldOpen && !isOpen) notificationToastStack.showPopover();
      else if (!shouldOpen && isOpen) notificationToastStack.hidePopover();
    } else {
      notificationToastStack.hidden = !shouldOpen;
    }
  }

  function flushPendingNotificationToasts() {
    if (notificationPanelIsOpen() || document.querySelector("dialog[open]")) return;
    notificationList?.querySelectorAll("[data-notification-toast-pending]").forEach((entry) => {
      delete entry.dataset.notificationToastPending;
      if (entry.dataset.notificationAnnouncementPending) {
        delete entry.dataset.notificationAnnouncementPending;
        announceNotification(entry.querySelector(".notification-message")?.textContent.trim() || "");
      }
      showNotificationToast(entry, entry.dataset.notificationLevel || "success");
    });
  }

  function pauseNotificationsForDialog() {
    pauseAllNotificationToasts();
    setNotificationToastStackVisible(false);
  }

  function refreshProjectColorStylesheet() {
    if (projectColorStylesheet) projectColorStylesheet.href = "/project-colors.css?v=" + Date.now();
  }

  function notificationPanelIsOpen() {
    return hasPopover ? notificationRegion.matches(":popover-open") : notificationRegion?.dataset.open === "true";
  }

  function syncNotificationControls() {
    if (!notificationRegion) return;
    const panelOpen = notificationPanelIsOpen();
    document.body.dataset.notificationPanelOpen = String(panelOpen);
    const count = notificationList?.children.length || 0;
    if (notificationCount) {
      notificationCount.textContent = count > 9 ? "9+" : String(count);
      notificationCount.hidden = count === 0;
    }
    notificationRegion.dataset.open = String(panelOpen);
    notificationToggle?.setAttribute("aria-expanded", String(panelOpen));
    notificationToggle?.setAttribute("aria-label", count ? "Notifications, " + count + (count === 1 ? " notice" : " notices") : "Notifications");
    if (notificationClearAll) notificationClearAll.disabled = count === 0;
    if (notificationEmpty) notificationEmpty.hidden = count !== 0;
    if (panelOpen !== notificationPanelOpenState) {
      notificationPanelOpenState = panelOpen;
      if (panelOpen) {
        pauseAllNotificationToasts();
        setNotificationToastStackVisible(false);
      } else {
        resumeAllNotificationToasts();
        setNotificationToastStackVisible(Boolean(notificationToastStack?.children.length));
        flushPendingNotificationToasts();
      }
    }
  }

  function setNotificationPanel(open) {
    if (!notificationRegion) return;
    notificationRegion.dataset.open = String(open);
    if (hasPopover) {
      const current = notificationRegion.matches(":popover-open");
      if (open && !current) notificationRegion.showPopover();
      else if (!open && current) notificationRegion.hidePopover();
    }
    syncNotificationControls();
  }

  function relativeNotificationAge(timestamp) {
    const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (seconds < 10) return "Just now";
    if (seconds < 60) return relativeTimeFormatter.format(-seconds, "second");
    if (seconds < 3600) return relativeTimeFormatter.format(-Math.floor(seconds / 60), "minute");
    if (seconds < 86400) return relativeTimeFormatter.format(-Math.floor(seconds / 3600), "hour");
    if (seconds < 604800) return relativeTimeFormatter.format(-Math.floor(seconds / 86400), "day");
    if (seconds < 2629800) return relativeTimeFormatter.format(-Math.floor(seconds / 604800), "week");
    if (seconds < 31557600) return relativeTimeFormatter.format(-Math.floor(seconds / 2629800), "month");
    return relativeTimeFormatter.format(-Math.floor(seconds / 31557600), "year");
  }

  function elapsedNotificationDuration(timestamp) {
    const totalSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (days) return days + "d " + hours + "h";
    if (hours) return hours + "h " + minutes + "m";
    if (minutes) return minutes + "m " + seconds + "s";
    return seconds + "s";
  }

  function updateNotificationAges() {
    document.querySelectorAll("[data-notification-age]").forEach((time) => {
      const timestamp = Number(time.dataset.createdAt);
      if (!timestamp) return;
      const running = time.closest(".notification-entry")?.dataset.notificationLevel === "progress";
      time.classList.toggle("notification-age--running", running);
      if (running) {
        time.removeAttribute("datetime");
        time.title = "Started " + new Date(timestamp).toLocaleString();
        time.textContent = "Running for " + elapsedNotificationDuration(timestamp);
        return;
      }
      time.dateTime = new Date(timestamp).toISOString();
      time.title = new Date(timestamp).toLocaleString();
      time.textContent = relativeNotificationAge(timestamp);
    });
  }

  function announceNotification(message) {
    if (typeof document.ariaNotify === "function") {
      document.ariaNotify(message, { priority: "normal" });
    } else if (notificationAnnouncer) {
      notificationAnnouncer.textContent = "";
      window.requestAnimationFrame(() => { notificationAnnouncer.textContent = message; });
    }
  }

  function removeNotificationToast(id) {
    const record = notificationToasts.get(id);
    if (record && record.timer !== null) window.clearTimeout(record.timer);
    record?.element.remove();
    notificationToasts.delete(id);
    if (!notificationToastStack?.children.length) setNotificationToastStackVisible(false);
  }

  function pauseNotificationToast(id) {
    const record = notificationToasts.get(id);
    if (!record || record.persistent || record.timer === null) return;
    window.clearTimeout(record.timer);
    record.timer = null;
    record.remaining = Math.max(0, record.remaining - (Date.now() - record.startedAt));
    record.element.classList.add("notification-toast--paused");
    if (record.remaining <= 0) removeNotificationToast(id);
  }

  function resumeNotificationToast(id) {
    const record = notificationToasts.get(id);
    if (!record || record.persistent || record.timer !== null || notificationPanelIsOpen() || document.querySelector("dialog[open]")) return;
    if (record.remaining <= 0) { removeNotificationToast(id); return; }
    record.startedAt = Date.now();
    record.element.classList.remove("notification-toast--paused");
    record.timer = window.setTimeout(() => removeNotificationToast(id), record.remaining);
  }

  function pauseAllNotificationToasts() {
    for (const id of notificationToasts.keys()) pauseNotificationToast(id);
  }

  function resumeAllNotificationToasts() {
    for (const id of notificationToasts.keys()) resumeNotificationToast(id);
  }

  function showNotificationToast(entry, level) {
    const id = entry.dataset.notificationId;
    removeNotificationToast(id);
    if (!notificationToastStack || notificationPanelIsOpen()) return;
    if (document.querySelector("dialog[open]")) {
      entry.dataset.notificationToastPending = "true";
      return;
    }
    delete entry.dataset.notificationToastPending;
    const toast = entry.cloneNode(true);
    toast.classList.remove("notification-source");
    toast.classList.add("notification-toast");
    toast.dataset.notificationToast = "true";
    toast.setAttribute("role", "group");
    toast.setAttribute("aria-label", (level === "error" ? "Error" : level === "warning" ? "Warning" : "Status") + " notification");
    if (level !== "progress") {
      const duration = level === "error" || level === "warning" ? 9000 : 5500;
      const countdown = document.createElement("span");
      countdown.className = "notification-toast-countdown";
      countdown.setAttribute("aria-hidden", "true");
      toast.append(countdown);
      notificationToasts.set(id, { element: toast, duration, remaining: duration, startedAt: 0, timer: null, persistent: false });
    } else {
      toast.classList.add("notification-toast--persistent");
      notificationToasts.set(id, { element: toast, duration: 0, remaining: 0, startedAt: 0, timer: null, persistent: true });
    }
    notificationToastStack.prepend(toast);
    setNotificationToastStackVisible(true);
    resumeNotificationToast(id);
  }

  function dismissNotification(entry) {
    if (!entry || !notificationList) return;
    const id = entry.dataset.notificationId;
    const hadFocus = entry.contains(document.activeElement);
    const adjacent = entry.nextElementSibling || entry.previousElementSibling;
    if (entry.hasAttribute("data-notification-toast")) {
      entry.remove();
      removeNotificationToast(id);
      notificationEntryFor(id)?.remove();
    } else {
      entry.remove();
      removeNotificationToast(id);
    }
    syncNotificationControls();
    if (hadFocus) (adjacent?.querySelector("[data-notification-close]") || notificationToggle)?.focus();
  }

  function notificationEntryFor(id) {
    return Array.from(notificationList?.children || []).find((entry) => entry.dataset.notificationId === id) || null;
  }

  function notificationSignature(level, message) {
    return level + "\u0000" + message;
  }

  function publishNotification(source, id, level, message, createdAt = Date.now()) {
    const signature = notificationSignature(level, message);
    if (notificationStates.get(id) === signature) { source.remove(); return false; }
    const existing = notificationEntryFor(id);
    const hadFocus = existing?.contains(document.activeElement);
    source.dataset.notificationId = id;
    source.dataset.notificationLevel = level;
    source.removeAttribute("data-notification-source");
    source.classList.remove("notification-source");
    source.hidden = false;
    source.setAttribute("role", "listitem");
    const age = source.querySelector("[data-notification-age]");
    if (age) age.dataset.createdAt = String(Number(createdAt) || Date.now());
    notificationStates.set(id, signature);
    if (existing) existing.replaceWith(source);
    else notificationList.prepend(source);
    updateNotificationAges();
    syncNotificationControls();
    if (notificationPanelIsOpen()) removeNotificationToast(id);
    else showNotificationToast(source, level);
    if (document.querySelector("dialog[open]")) source.dataset.notificationAnnouncementPending = "true";
    else announceNotification(message);
    if (hadFocus) source.querySelector("[data-notification-close]")?.focus();
    return true;
  }

  function createNotificationSource(id, level, message) {
    const icons = { progress: "sync", success: "check_circle", warning: "warning", error: "error" };
    const entry = document.createElement("article");
    entry.className = "notification-entry notification-source notification--" + level;
    entry.dataset.notificationId = id;
    entry.dataset.notificationLevel = level;
    const iconWrap = document.createElement("span");
    iconWrap.className = "notification-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    const icon = document.createElement("span");
    icon.className = "material-symbols-outlined";
    icon.textContent = icons[level] || "notifications";
    iconWrap.append(icon);
    const copy = document.createElement("div");
    copy.className = "notification-copy";
    const text = document.createElement("p");
    text.className = "notification-message";
    text.textContent = message;
    const age = document.createElement("time");
    age.className = "notification-age";
    age.dataset.notificationAge = "";
    age.dataset.createdAt = String(Date.now());
    copy.append(text, age);
    const close = document.createElement("button");
    close.className = "notification-close";
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss notification");
    close.dataset.notificationClose = "";
    const closeIcon = document.createElement("span");
    closeIcon.className = "material-symbols-outlined";
    closeIcon.setAttribute("aria-hidden", "true");
    closeIcon.textContent = "close";
    close.append(closeIcon);
    entry.append(iconWrap, copy, close);
    return entry;
  }

  function notifyNotification(id, level, message, createdAt) {
    if (!notificationList) return;
    const previous = notificationEntryFor(id);
    const previousStartedAt = Number(previous?.querySelector("[data-notification-age]")?.dataset.createdAt);
    const timestamp = level === "progress" && previous?.dataset.notificationLevel === "progress" && previousStartedAt
      ? previousStartedAt
      : Number(createdAt) || Date.now();
    publishNotification(createNotificationSource(id, level, message), id, level, message, timestamp);
  }

  function updateNotificationEntry(entry, level, message, createdAt = Date.now()) {
    if (!entry) return;
    notifyNotification(entry.dataset.notificationId, level, message, createdAt);
  }

  function finishActiveScan() {
    if (!activeScanNotificationId) return;
    notifyNotification(activeScanNotificationId, "success", "Folder scan complete.");
    activeScanNotificationId = null;
  }

  function processNotificationSources(root = document) {
    if (!notificationRegion || !notificationList) return;
    const contentRegion = root instanceof Element && root.id === "content-region"
      ? root
      : root.querySelector?.("#content-region") || (root === document ? document.getElementById("content-region") : null);
    const indexing = contentRegion?.dataset.indexing === "true";
    const progressSource = contentRegion?.querySelector("[data-scan-progress]");
    const finalScanSource = contentRegion?.querySelector('[data-notification-source][data-notification-origin="scan"]');

    if (indexing && progressSource) {
      if (!activeScanNotificationId) activeScanNotificationId = "scan-progress:" + crypto.randomUUID();
      progressSource.dataset.notificationId = activeScanNotificationId;
    } else if (activeScanNotificationId && contentRegion && !indexing) {
      const finalId = finalScanSource?.dataset.notificationId;
      if (finalScanSource && finalId && !notificationStates.has(finalId)) {
        removeNotificationToast(activeScanNotificationId);
        const progress = notificationEntryFor(activeScanNotificationId);
        if (progress) {
          const signature = notificationStates.get(activeScanNotificationId);
          notificationStates.delete(activeScanNotificationId);
          progress.dataset.notificationId = finalId;
          notificationStates.set(finalId, signature);
        }
      } else {
        finishActiveScan();
      }
      activeScanNotificationId = null;
    }

    const sources = [];
    if (root instanceof Element && root.matches("[data-notification-source]")) sources.push(root);
    sources.push(...root.querySelectorAll("[data-notification-source]"));
    sources.forEach((source) => {
      const message = source.querySelector(".notification-message")?.textContent.trim();
      if (!message) { source.remove(); return; }
      const level = source.dataset.notificationLevel || "success";
      const id = source.dataset.notificationId || "notice:" + crypto.randomUUID();
      publishNotification(source, id, level, message, Number(source.dataset.notificationCreated) || Date.now());
    });
    syncNotificationControls();
  }
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = savedTheme || (prefersDark ? "dark" : "light");
  shell.dataset.sidebarCollapsed = savedCollapse || "false";
  shell.dataset.sidebarOpen = "false";

  function updateThemeLabel() {
    const dark = document.documentElement.dataset.theme === "dark";
    themeButton?.setAttribute("aria-label", dark ? "Switch to light appearance" : "Switch to dark appearance");
    if (themeMeta) themeMeta.content = dark ? "#09090b" : "#ffffff";
  }

  function updateSidebarLabel() {
    if (!sidebarButton) return;
    const open = shell.dataset.sidebarOpen === "true";
    const collapsed = shell.dataset.sidebarCollapsed === "true";
    const label = mobileQuery.matches
      ? (open ? "Close navigation" : "Open navigation")
      : (collapsed ? "Expand navigation" : "Collapse navigation");
    sidebarButton.setAttribute("aria-label", label);
    sidebarButton.title = label;
  }


  function updateCategoryLinks() {
    const current = new URL(location.href);
    const activeCategory = current.searchParams.get("category") || categoryInput?.value || "";
    const query = searchInput ? searchInput.value.trim() : current.searchParams.get("q") || "";
    const requestedSort = current.searchParams.get("sort") || sortInput?.value || "name";
    const sort = ["name", "name_desc", "changed", "size"].includes(requestedSort) ? requestedSort : "name";
    if (categoryInput) categoryInput.value = activeCategory;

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
      link.href = full.pathname + full.search;
      link.setAttribute("hx-get", partial.pathname + partial.search);
      link.setAttribute("hx-push-url", full.pathname + full.search);
      const selected = category === activeCategory;
      link.classList.toggle("is-active", selected);
      if (selected) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function syncFiltersFromLocation({ preserveSearchInput = false } = {}) {
    const current = new URL(location.href);
    // Live-search responses only replace the gallery. While the search box is
    // focused, keep its newer draft instead of rewinding it to a URL that may
    // belong to an earlier in-flight request.
    const keepSearchDraft = preserveSearchInput && searchInput && document.activeElement === searchInput;
    if (searchInput && !keepSearchDraft) searchInput.value = current.searchParams.get("q") || "";
    if (categoryInput) categoryInput.value = current.searchParams.get("category") || "";
    const requestedSort = current.searchParams.get("sort") || "name";
    const sort = ["name", "name_desc", "changed", "size"].includes(requestedSort) ? requestedSort : "name";
    if (sortInput) sortInput.value = sort;
    const sortSelect = document.querySelector("[data-gallery-sort]");
    if (sortSelect) sortSelect.value = sort;
    updateCategoryLinks();
  }

  function syncSettingsNavigation() {
    const settingsLink = document.querySelector(".source-manage");
    const onSettings = location.pathname.startsWith("/settings");
    settingsLink?.classList.toggle("is-active", onSettings);
    if (onSettings) settingsLink?.setAttribute("aria-current", "page");
    else settingsLink?.removeAttribute("aria-current");


    const section = document.getElementById("settings-panel-content")?.dataset.section;
    document.querySelectorAll(".settings-section-link").forEach((link) => {
      const active = link.dataset.settingsSection === section;
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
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
        if (stored !== null) expanded = stored !== "false";
      } catch (_) {}
      list.hidden = !expanded;
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.setAttribute("aria-label", expanded ? "Hide projects" : "Show projects");
      toggle.title = expanded ? "Hide projects" : "Show projects";
      const icon = toggle.querySelector(".material-symbols-outlined");
      if (icon) icon.textContent = expanded ? "expand_more" : "chevron_right";
    }
    const url = new URL(location.href);
    const match = location.pathname.match(/^\/projects\/(\d+)/);
    const activeId = match ? match[1] : (location.pathname.startsWith("/images/") ? url.searchParams.get("project_id") : null);
    document.querySelectorAll("[data-project-sidebar-link]").forEach((link) => {
      const active = Boolean(activeId && link.dataset.projectId === activeId);
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function syncFavoritesNavigation() {
    const currentUrl = new URL(window.location.href);
    const active = currentUrl.pathname === "/favorites" ||
      (currentUrl.pathname.startsWith("/images/") && currentUrl.searchParams.get("favorites_only") === "1");
    document.querySelectorAll("[data-favorites-link]").forEach((link) => {
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function bindCurrentPage() {
    shell = document.getElementById("app-shell");
    dialog = document.getElementById("inspector");
    enableInspectorZoom(dialog);
    searchInput = document.getElementById("global-search");
    categoryInput = document.getElementById("search-category");
    sortInput = document.getElementById("search-sort");
    themeButton = document.querySelector("[data-theme-toggle]");
    sidebarButton = document.querySelector("[data-sidebar-toggle]");
    syncProjectsNavigation();
    syncFavoritesNavigation();

    themeButton?.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      updateThemeLabel();
      try { localStorage.setItem("local-design-library-theme", next); } catch (_) {}
    });

    sidebarButton?.addEventListener("click", () => {
      if (mobileQuery.matches) {
        shell.dataset.sidebarOpen = shell.dataset.sidebarOpen !== "true" ? "true" : "false";
      } else {
        const next = shell.dataset.sidebarCollapsed !== "true";
        shell.dataset.sidebarCollapsed = String(next);
        try { localStorage.setItem("local-design-library-sidebar", String(next)); } catch (_) {}
      }
      updateSidebarLabel();
    });

    document.querySelector("[data-sidebar-close]")?.addEventListener("click", () => {
      shell.dataset.sidebarOpen = "false";
      updateSidebarLabel();
    });

    searchInput?.addEventListener("input", updateCategoryLinks);
    dialog?.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeInspector();
    });
    dialog?.addEventListener("click", (event) => {
      if (event.target === dialog) closeInspector();
    });

    if (dialog?.dataset.openInitially === "true" && !dialog.open) {
      inspectorOpenedViaHtmx = true;
      inspectorBackgroundUrl = null;
      inspectorViewerUrl = location.href;
      dialog.showModal();
      pauseNotificationsForDialog();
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
      dialog.close();
      syncFiltersFromLocation();
      syncSettingsNavigation();
      syncFavoritesNavigation();
      return;
    }
    if (inspectorOpenedViaHtmx && !dialog?.open && inspectorViewerUrl === currentUrl) {
      // Forward back into the same viewer entry while its gallery is still
      // mounted. The inspector content is retained in the dialog.
      event.stopImmediatePropagation();
      dialog.showModal();
      pauseNotificationsForDialog();
      return;
    }
    if (inspectorOpenedViaHtmx && currentUrl !== inspectorBackgroundUrl && currentUrl !== inspectorViewerUrl) {
      inspectorOpenedViaHtmx = false;
      inspectorBackgroundUrl = null;
      inspectorViewerUrl = null;
    }
    syncFiltersFromLocation();
    syncSettingsNavigation();
    syncFavoritesNavigation();
  }, true);

  function syncInspectorNavigationVisibility(previewShell) {
    if (!previewShell || !inspectorNavPointer) {
      if (previewShell) delete previewShell.dataset.navVisible;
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
    const side = window.FolioInspectorGeometry?.navigationSide(
      bounds,
      inspectorNavPointer,
      zoomControls?.getBoundingClientRect(),
    ) || "";
    if (side) previewShell.dataset.navVisible = side;
    else delete previewShell.dataset.navVisible;
  }

  // Track the mouse position independently of the inspector DOM. HTMX replaces
  // the preview shell after image navigation, so the new shell must inherit the
  // current pointer zone without requiring another mouse movement.
  window.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    inspectorNavPointer = { x: event.clientX, y: event.clientY };
    syncInspectorNavigationVisibility(dialog?.querySelector(".inspector-preview-shell"));
  });
  window.addEventListener("blur", () => {
    inspectorNavPointer = null;
    syncInspectorNavigationVisibility(dialog?.querySelector(".inspector-preview-shell"));
  });

  function enableInspectorNavigation(root) {
    const previewShell = root?.querySelector(".inspector-preview-shell");
    if (!previewShell) return;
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

    if (zoomIn) zoomIn.disabled = !available || zoom >= 4;
    if (zoomOut) zoomOut.disabled = !available || zoom <= 1;
    if (fit) fit.disabled = !available || zoom <= 1;
    if (level) level.textContent = Math.round(zoom * 100) + "%";
  }

  function enableInspectorZoom(root) {
    const image = root?.querySelector("[data-inspector-image]");
    const controls = root?.querySelector(".inspector-zoom-controls");
    const viewport = root?.querySelector("[data-inspector-viewport]");
    if (!image || !controls) return;
    enableInspectorPan(root);
    enableInspectorNavigation(root);

    const enable = () => {
      const available = Boolean(image.naturalWidth && image.naturalHeight);
      if (available && viewport) {
        applyInspectorPan(
          viewport,
          image,
          Number(viewport.dataset.panX) || 0,
          Number(viewport.dataset.panY) || 0,
        );
      }
      syncInspectorZoomControls(root);
    };
    if (image.complete) enable();
    else image.addEventListener("load", enable, { once: true });

    // Re-clamp the current pan when the viewer or its available image area resizes.
    if (viewport && typeof ResizeObserver !== "undefined" && viewport.dataset.panResizeBound !== "true") {
      viewport.dataset.panResizeBound = "true";
      const resizeObserver = new ResizeObserver(() => {
        if (!image.naturalWidth) return;
        applyInspectorPan(
          viewport,
          image,
          Number(viewport.dataset.panX) || 0,
          Number(viewport.dataset.panY) || 0,
        );
      });
      resizeObserver.observe(viewport);
    }

    // Keep wheel zoom smooth on both mouse wheels and high-resolution trackpads.
    if (viewport && viewport.dataset.wheelZoomBound !== "true") {
      viewport.dataset.wheelZoomBound = "true";
      let wheelRemainder = 0;
      let wheelDirection = 0;
      viewport.addEventListener("wheel", (event) => {
        if (!image.naturalWidth || !event.deltaY) return;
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
        if (!steps) return;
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
    if (!viewport || !image) return { x: 0, y: 0, canPan: false };
    const geometry = window.FolioInspectorGeometry;
    if (!geometry) return { x: 0, y: 0, canPan: false };

    const zoom = Number(viewport.dataset.zoom) || 1;
    const space = inspectorViewportSpace(viewport);
    const clamped = geometry.clampPan(
      panX,
      panY,
      image.offsetWidth * zoom,
      image.offsetHeight * zoom,
      space.width,
      space.height,
    );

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
    if (!viewport || viewport.dataset.panBound === "true") return;
    viewport.dataset.panBound = "true";

    let drag = null;
    const stop = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      const pointerId = drag.pointerId;
      drag = null;
      delete viewport.dataset.panning;
      if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
    };

    viewport.addEventListener("pointerdown", (event) => {
      if (viewport.dataset.panEnabled !== "true" || !event.isPrimary || event.button !== 0) return;
      if (event.target instanceof Element && event.target.closest("button, a, input, select, textarea")) return;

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
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.preventDefault();
      applyInspectorPan(
        viewport,
        viewport.querySelector("[data-inspector-image]"),
        drag.panX + event.clientX - drag.startX,
        drag.panY + event.clientY - drag.startY,
      );
    });

    viewport.addEventListener("pointerup", stop);
    viewport.addEventListener("pointercancel", stop);
    viewport.addEventListener("lostpointercapture", stop);
  }

  function setInspectorZoom(action, pointerAnchor = null) {
    const viewport = dialog?.querySelector("[data-inspector-viewport]");
    const image = viewport?.querySelector("[data-inspector-image]");
    if (!viewport || !image?.naturalWidth) return;

    const current = Number(viewport.dataset.zoom) || 1;
    const requested = typeof action === "number"
      ? action
      : action === "reset" ? 1 : current + (action === "in" ? 0.25 : -0.25);
    const next = Math.min(4, Math.max(1, Math.round(requested * 4) / 4));
    const geometry = window.FolioInspectorGeometry;
    if (!geometry) return;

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
    const hasPointerAnchor = Number.isFinite(pointerAnchor?.x) && Number.isFinite(pointerAnchor?.y);
    const anchorClientX = hasPointerAnchor
      ? Math.min(clipRight, Math.max(clipLeft, pointerAnchor.x))
      : visibleRight > visibleLeft
        ? (visibleLeft + visibleRight) / 2
        : (clipLeft + clipRight) / 2;
    const anchorClientY = hasPointerAnchor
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
  function closeInspector() {
    if (location.pathname.startsWith("/images/")) {
      if (dialog?.dataset.openInitially === "true") location.assign("/");
      else if (history.length > 1) history.back();
      else location.assign("/");
    } else if (dialog?.open) {
      dialog.close();
    }
  }

  document.addEventListener("keydown", (event) => {
    if (!searchInput) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    const shortcut = (!event.metaKey && !event.ctrlKey && !event.altKey && event.key === "/") || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k");
    if (!shortcut) return;
    event.preventDefault();
    searchInput.focus();
    searchInput.select();
  });


  function selectCustomProjectColor(event) {
    const input = event.target instanceof HTMLInputElement ? event.target.closest("[data-project-color-picker]") : null;
    if (!input) return;
    const custom = input.form?.querySelector('input[name="color"][value="custom"]');
    if (custom) custom.checked = true;
  }
  document.addEventListener("input", selectCustomProjectColor);
  document.addEventListener("change", selectCustomProjectColor);

  function syncProjectCharacterCount(input) {
    const output = input.parentElement?.querySelector("[data-project-character-count-output]");
    if (output) output.textContent = input.value.length + "/" + input.maxLength;
  }

  document.addEventListener("input", (event) => {
    const input = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
      ? event.target.closest("[data-project-character-count]")
      : null;
    if (input) syncProjectCharacterCount(input);
  });

  function closeProjectActionPopovers() {
    window.clearTimeout(projectColorCloseTimer);
    projectColorCloseTimer = null;
    document.querySelectorAll("[data-project-popover]").forEach((popover) => {
      if (popover.matches(":popover-open")) popover.hidePopover();
    });
  }

  function scheduleProjectColorClose(trigger, panel) {
    window.clearTimeout(projectColorCloseTimer);
    projectColorCloseTimer = window.setTimeout(() => {
      if (trigger.matches(":hover") || panel.matches(":hover") ||
          trigger === document.activeElement || panel.contains(document.activeElement)) return;
      if (panel.matches(":popover-open")) panel.hidePopover();
    }, 160);
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const target = event.target instanceof Element ? event.target : null;
    const trigger = target?.closest(".project-change-color-trigger");
    const panel = target?.closest("[data-project-color-popover]");
    if (!trigger && !panel) return;
    window.clearTimeout(projectColorCloseTimer);
    if (trigger) {
      const colorPanel = document.getElementById(trigger.getAttribute("aria-controls"));
      if (colorPanel && !colorPanel.matches(":popover-open")) trigger.click();
    }
  });

  document.addEventListener("pointerout", (event) => {
    if (event.pointerType === "touch") return;
    const target = event.target instanceof Element ? event.target : null;
    const trigger = target?.closest(".project-change-color-trigger");
    const panel = target?.closest("[data-project-color-popover]");
    if (!trigger && !panel) return;
    const colorPanel = panel || document.getElementById(trigger.getAttribute("aria-controls"));
    const colorTrigger = trigger || Array.from(document.querySelectorAll(".project-change-color-trigger"))
      .find((button) => button.getAttribute("aria-controls") === colorPanel?.id);
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (!colorPanel || !colorTrigger ||
        colorPanel.contains(related) || colorTrigger.contains(related)) return;
    scheduleProjectColorClose(colorTrigger, colorPanel);
  });

  document.addEventListener("pointerdown", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest("[data-project-actions]")) closeProjectActionPopovers();
  }, true);

  function animateProjectPin(button) {
    if (!button) return;
    button.classList.remove("is-toggling");
    void button.offsetWidth;
    button.classList.add("is-toggling");
    window.setTimeout(() => button.classList.remove("is-toggling"), 320);
  }

  document.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-project-pin-toggle]") : null;
    if (!button) return;
    pendingProjectPinId = button.dataset.projectId;
    animateProjectPin(button);
  }, true);

  function filterInspectorProjectPicker() {
    const search = document.querySelector("[data-inspector-project-search]");
    const results = document.getElementById("inspector-project-picker-results");
    if (!search || !results) return;

    const query = search.value.trim().toLocaleLowerCase();
    const rows = Array.from(results.querySelectorAll("[data-inspector-project-option]"));
    let visible = 0;
    rows.forEach((row) => {
      const matches = !query || (row.dataset.projectName || "").includes(query);
      row.hidden = !matches;
      if (matches) visible++;
    });

    const noResults = results.querySelector("[data-inspector-project-picker-no-results]");
    if (noResults) noResults.hidden = !rows.length || visible > 0;
  }

  function setInspectorProjectPickerOpen(open, options = {}) {
    const picker = document.querySelector("[data-inspector-project-picker]");
    const trigger = document.querySelector("[data-inspector-project-picker-toggle]");
    const search = picker?.querySelector("[data-inspector-project-search]");
    if (!picker || !trigger) return;

    picker.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (!open) return;

    if (options.resetSearch && search) search.value = "";
    filterInspectorProjectPicker();
    if (options.focusSearch && search) {
      window.requestAnimationFrame(() => {
        if (!picker.hidden) search.focus();
      });
    }
  }

  function openProjectEditor(trigger = null, initial = null) {
    const modal = document.getElementById("project-editor-dialog");
    const form = modal?.querySelector("[data-project-editor-form]");
    if (!modal || !form) return;
    const fields = {
      name: form.elements.namedItem("name"),
      description: form.elements.namedItem("description"),
      color: form.elements.namedItem("color"),
      customColor: form.elements.namedItem("custom_color"),
      imageId: form.querySelector("[data-project-editor-image-id]"),
      fromInspector: form.querySelector("[data-project-editor-from-inspector]"),
      fromPicker: form.querySelector("[data-project-editor-from-picker]"),
    };
    const projectId = trigger?.dataset.projectId || initial?.id || "";
    const inspectorImageId = trigger?.dataset.inspectorImageId || "";
    const isEdit = Boolean(projectId);
    const fromInspector = Boolean(inspectorImageId);
    const fromProjectPicker = Boolean(trigger?.hasAttribute("data-project-picker-create"));
    form.reset();
    fields.name.value = trigger?.dataset.projectName || initial?.name || "";
    fields.description.value = trigger?.dataset.projectDescription || initial?.description || "";
    form.querySelectorAll("[data-project-character-count]").forEach(syncProjectCharacterCount);
    const color = trigger?.dataset.projectColor || initial?.color || "none";
    const focusCustomColor = trigger?.dataset.projectFocus === "color";
    const knownColor = Array.from(fields.color).some((option) => option.value === color);
    fields.color.value = focusCustomColor ? "custom" : knownColor ? color : "custom";
    if ((focusCustomColor || !knownColor) && /^#[0-9a-f]{6}$/i.test(color)) fields.customColor.value = color;
    fields.imageId.value = inspectorImageId;
    fields.fromInspector.value = fromInspector ? "true" : "";
    fields.fromPicker.value = fromProjectPicker ? "true" : "";
    form.action = isEdit ? "/projects/" + encodeURIComponent(projectId) + "/update" : "/projects";
    form.setAttribute("hx-post", form.action);
    form.setAttribute("hx-target", fromInspector ? "#project-add-feedback" : "#content-region");
    form.setAttribute("hx-swap", fromInspector ? "innerHTML" : "outerHTML");
    const kicker = modal.querySelector("[data-project-editor-kicker]");
    const title = modal.querySelector("[data-project-editor-title]");
    const submit = modal.querySelector("[data-project-editor-submit]");
    const feedback = modal.querySelector("[data-project-editor-feedback]");
    if (kicker) kicker.textContent = fromInspector ? "Add to project" : isEdit ? "Project settings" : "Projects";
    if (title) title.textContent = fromInspector ? "Create project" : isEdit ? "Edit project" : "New project";
    if (submit) submit.textContent = fromInspector ? "Create and add" : isEdit ? "Save changes" : "Create project";
    if (feedback) feedback.textContent = initial?.error || "";
    closeProjectActionPopovers();
    window.htmx?.process(form);
    if (!modal.open) {
      modal.showModal();
      pauseNotificationsForDialog();
    }
    const focusTarget = trigger?.dataset.projectFocus === "description" ? fields.description :
      trigger?.dataset.projectFocus === "color" ? fields.customColor : fields.name;
    window.requestAnimationFrame(() => { focusTarget?.focus(); if (focusTarget === fields.name) focusTarget.select(); });
  }

  function restoreProjectEditor() {
    const content = document.getElementById("content-region");
    if (content?.dataset.projectEditorOpen !== "true") return;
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
    if (!picker || picker.hidden || !target) return;
    if (picker.contains(target) || target.closest("[data-inspector-project-picker-toggle]")) return;
    setInspectorProjectPickerOpen(false);
  }, true);

  document.addEventListener("input", (event) => {
    const search = event.target instanceof HTMLInputElement
      ? event.target.closest("[data-inspector-project-search]")
      : null;
    if (search) filterInspectorProjectPicker();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const picker = document.querySelector("[data-inspector-project-picker]");
    const target = event.target instanceof Element ? event.target : null;
    if (!picker || picker.hidden || !target || !picker.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    setInspectorProjectPickerOpen(false);
    document.querySelector("[data-inspector-project-picker-toggle]")?.focus();
  });

  document.body.addEventListener("htmx:afterSwap", (event) => {
    if (event.detail.target?.id === "inspector-project-picker-results") {
      filterInspectorProjectPicker();
    }
  });

  function showInspectorProjectPickerMessage(picker, text) {
    const results = picker?.querySelector("#inspector-project-picker-results");
    if (!results) return;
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
    if (projectPageMatch) return projectPageMatch[1];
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
    if (button.disabled) return;
    const requestPageUrl = window.location.href;

    button.disabled = true;
    button.setAttribute("aria-busy", "true");

    const body = new URLSearchParams({
      _csrf: csrfToken,
      image_id: imageId,
      from_inspector: "true",
      from_project_picker: "true",
    });
    if (action === "add") body.set("project_id", projectId);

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
      if (!incomingResults) throw new Error("The server did not return the updated project list.");

      // Never apply a response to a different image if the user navigated while
      // the request was in flight.
      const activePicker = document.querySelector("[data-inspector-project-picker]");
      const activeResults = activePicker?.querySelector("#inspector-project-picker-results");
      const updateCurrentPicker = Boolean(
        activePicker && activePicker.dataset.imageId === imageId && activeResults,
      );
      if (updateCurrentPicker) activeResults.replaceWith(incomingResults);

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

      if (updateCurrentPicker) {
        filterInspectorProjectPicker();

        const updatedRow = Array.from(incomingResults.querySelectorAll("[data-inspector-project-option]"))
          .find((row) => row.dataset.projectId === projectId);
        updatedRow?.querySelector("[data-inspector-project-picker-action]")?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (picker.isConnected && picker.dataset.imageId === imageId) {
        showInspectorProjectPickerMessage(
          picker,
          error instanceof Error ? error.message : "The project could not be updated. Please try again.",
        );
      }
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }
  }

  async function openFileLocation(button) {
    if (!button || button.disabled) return;
    const actionUrl = button.dataset.actionUrl || "";
    const csrfToken = button.dataset.csrfToken || "";
    const label = button.querySelector("[data-open-location-label]");
    const status = button.parentElement?.querySelector("[data-open-location-status]");
    const originalLabel = label?.textContent || "Open file location";

    if (!actionUrl || !csrfToken) {
      if (status) status.textContent = "This action is not available. Close and reopen the image viewer, then try again.";
      return;
    }

    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    if (label) label.textContent = "Opening location…";
    if (status) status.textContent = "Opening this file in Windows File Explorer…";

    try {
      const response = await fetch(actionUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "Accept": "application/json",
        },
        body: new URLSearchParams({ _csrf: csrfToken }),
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Windows File Explorer could not open this file location.");
      if (status?.isConnected) status.textContent = "File location opened in Windows File Explorer.";
    } catch (error) {
      if (status?.isConnected) {
        status.textContent = error instanceof Error ? error.message : "Windows File Explorer could not open this file location.";
      }
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        if (label) label.textContent = originalLabel;
      }
    }
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest("[data-open-file-location]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    void openFileLocation(button);
  }, true);

  // Use click delegation rather than form submission. These buttons live inside
  // a dialog whose contents are replaced by HTMX; direct click handling avoids
  // nested-form parsing and submit-event interception entirely.
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const actionButton = target?.closest("[data-inspector-project-picker-action]");
    if (!actionButton) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void updateInspectorProjectMembership(actionButton);
  }, true);

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const pickerToggle = target?.closest("[data-inspector-project-picker-toggle]");
    if (pickerToggle) {
      const picker = document.querySelector("[data-inspector-project-picker]");
      setInspectorProjectPickerOpen(Boolean(picker?.hidden), {
        focusSearch: Boolean(picker?.hidden),
        resetSearch: Boolean(picker?.hidden),
      });
      return;
    }
    const zoomControl = target?.closest("[data-inspector-zoom]");
    if (zoomControl) {
      setInspectorZoom(zoomControl.dataset.inspectorZoom);
      return;
    }
    if (target?.closest("[data-close-inspector]")) closeInspector();
    const projectsToggle = target?.closest("[data-projects-toggle]");
    if (projectsToggle) {
      const expanded = projectsToggle.getAttribute("aria-expanded") !== "true";
      savedProjectsExpanded = String(expanded);
      try { localStorage.setItem("local-design-library-projects-expanded", String(expanded)); } catch (_) {}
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
        pauseNotificationsForDialog();
      }
      return;
    }
    const closeButton = target?.closest("[data-close-add-folder]");
    if (closeButton) {
      closeButton.closest("dialog")?.close();
      return;
    }
    const addDialog = target?.closest("[data-add-folder-dialog]");
    if (target === addDialog && addDialog.open) addDialog.close();
  });

  document.addEventListener("toggle", (event) => {
    const popover = event.target;
    if (!(popover instanceof HTMLElement) || !popover.matches("[data-project-popover]")) return;
    const open = popover.matches(":popover-open");
    const trigger = Array.from(document.querySelectorAll("[popovertarget]")).find((button) => button.getAttribute("popovertarget") === popover.id);
    trigger?.setAttribute("aria-expanded", String(open));
  }, true);

  const pendingConfirmations = new WeakSet();
  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-app-confirm")) return;
    if (form.dataset.confirmPassed === "true") { delete form.dataset.confirmPassed; return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pendingConfirmations.has(form)) return;
    const modal = document.getElementById("app-confirm-dialog");
    if (!modal || modal.open) return;
    pendingConfirmations.add(form);
    const title = modal.querySelector("#app-confirm-title");
    const message = modal.querySelector("#app-confirm-message");
    const confirmButton = modal.querySelector("[data-confirm-submit]");
    if (title) title.textContent = form.dataset.confirmTitle || "Continue?";
    if (message) message.textContent = form.dataset.confirmMessage || "Are you sure you want to continue?";
    if (confirmButton) confirmButton.textContent = form.dataset.confirmLabel || "Confirm";
    const result = await new Promise((resolve) => {
      modal.addEventListener("close", () => resolve(modal.returnValue), { once: true });
      modal.returnValue = "";
      modal.showModal();
      pauseNotificationsForDialog();
    });
    pendingConfirmations.delete(form);
    if (result === "confirm" && form.isConnected) {
      form.dataset.confirmPassed = "true";
      if (event.submitter instanceof HTMLElement && event.submitter.form === form) form.requestSubmit(event.submitter);
      else form.requestSubmit();
    }
  }, true);
  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-restart-server")) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const status = form.querySelector("[data-restart-status]");
    if (!button || !status) return;
    button.disabled = true;
    status.textContent = "Restarting server…";
    const restartNotificationId = "server-restart:" + crypto.randomUUID();
    notifyNotification(restartNotificationId, "progress", "Restarting server…");
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams(new FormData(form)),
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The server could not be restarted.");
      status.textContent = "Restarting. This page will reconnect automatically.";
      notifyNotification(restartNotificationId, "progress", "Server restarting. This page will reconnect automatically.");
      const deadline = Date.now() + 60000;
      const reconnect = async () => {
        try {
          const check = await fetch("/settings/server", { cache: "no-store", credentials: "same-origin" });
          if (check.ok) { window.location.reload(); return; }
        } catch (_) {}
        if (Date.now() >= deadline) {
          status.textContent = "The server has not returned yet. Refresh the page in a moment.";
          notifyNotification(restartNotificationId, "error", status.textContent);
          button.disabled = false;
          return;
        }
        window.setTimeout(reconnect, 1200);
      };
      window.setTimeout(reconnect, 1500);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "The server could not be restarted.";
      notifyNotification(restartNotificationId, "error", status.textContent);
      button.disabled = false;
    }
  });

  const selectedImageIds = new Set();
  const MAX_COMPARISON_IMAGES = 4;
  const imageCompareDialog = document.getElementById("image-compare-dialog");
  const imageCompareContent = imageCompareDialog?.querySelector("[data-image-compare-content]");

  imageCompareDialog?.addEventListener("click", (event) => {
    if (event.target === imageCompareDialog) imageCompareDialog.close();
  });
  imageCompareDialog?.addEventListener("close", () => {
    imageCompareContent?.replaceChildren();
  });

  function imageBulkFeedback(message, isError = false) {
    document.querySelectorAll("[data-image-bulk-feedback]").forEach((element) => {
      element.textContent = message;
      element.classList.toggle("is-error", isError);
    });
  }

  function syncImageSelectionUI() {
    document.querySelectorAll("[data-image-select]").forEach((button) => {
      const selected = selectedImageIds.has(Number(button.dataset.imageId));
      button.setAttribute("aria-pressed", String(selected));
      button.classList.toggle("is-selected", selected);
      const icon = button.querySelector(".material-symbols-outlined");
      if (icon) icon.textContent = selected ? "check_box" : "check_box_outline_blank";
      button.closest(".image-tile")?.classList.toggle("is-image-selected", selected);
    });
    document.querySelectorAll("[data-image-bulk-toolbar]").forEach((toolbar) => {
      const count = toolbar.querySelector("[data-image-selected-count]");
      if (count) count.textContent = String(selectedImageIds.size);
      toolbar.hidden = selectedImageIds.size === 0;
      const apply = toolbar.querySelector("[data-apply-image-bulk]");
      if (apply) apply.disabled = selectedImageIds.size === 0;
      const compare = toolbar.querySelector("[data-open-image-compare]");
      if (compare) {
        const canCompare = selectedImageIds.size >= 2 && selectedImageIds.size <= MAX_COMPARISON_IMAGES;
        compare.disabled = !canCompare;
        compare.title = canCompare
          ? "Compare " + selectedImageIds.size + " selected images"
          : "Select between 2 and 4 images to compare";
        compare.setAttribute("aria-label", canCompare
          ? "Compare " + selectedImageIds.size + " selected images"
          : "Select between 2 and 4 images to compare");
      }
    });
  }

  function clearImageSelection() {
    selectedImageIds.clear();
    imageBulkFeedback("");
    syncImageSelectionUI();
  }

  function syncInspectorReviewControls(panel, image) {
    const rating = Math.max(0, Math.min(5, Number(image.rating) || 0));
    panel.querySelectorAll("[data-inspector-rating-value]").forEach((button) => {
      const value = Number(button.dataset.inspectorRatingValue);
      button.classList.toggle("is-active", value > 0 && value <= rating);
      button.setAttribute("aria-pressed", String(value === rating));
    });
    const colorSelect = panel.querySelector("[data-inspector-color-label]");
    if (colorSelect && image.color_label) colorSelect.value = image.color_label;
    const favoriteButton = panel.querySelector("[data-inspector-favorite]");
    if (favoriteButton) {
      const isFavorite = Boolean(image.is_favorite);
      favoriteButton.classList.toggle("is-favorite", isFavorite);
      favoriteButton.setAttribute("aria-pressed", String(isFavorite));
      favoriteButton.setAttribute("aria-label", isFavorite ? "Remove from favorites" : "Add to favorites");
      const icon = favoriteButton.querySelector(".material-symbols-outlined");
      if (icon) icon.textContent = isFavorite ? "favorite" : "favorite_border";
      const label = favoriteButton.querySelector("[data-inspector-favorite-label]");
      if (label) label.textContent = isFavorite ? "Saved to favorites" : "Add to favorites";
    }
  }

  function updateImageMetadataNode(image) {
    const tags = Array.isArray(image.tags) ? image.tags : [];
    const nodes = document.querySelectorAll('[data-image-id="' + String(image.id) + '"]');
    for (const node of nodes) {
      if (node.classList.contains("image-tile") || node.classList.contains("inspector-panel")) {
        node.dataset.rating = String(image.rating);
        node.dataset.colorLabel = image.color_label;
        node.dataset.isFavorite = String(Boolean(image.is_favorite));
      }
      if (node.classList.contains("image-tile")) node.classList.toggle("is-image-favorite", Boolean(image.is_favorite));
      const favoriteButton = node.querySelector("[data-image-favorite], [data-inspector-favorite]");
      if (favoriteButton) {
        const isFavorite = Boolean(image.is_favorite);
        favoriteButton.classList.toggle("is-favorite", isFavorite);
        favoriteButton.setAttribute("aria-pressed", String(isFavorite));
        favoriteButton.setAttribute("aria-label", isFavorite ? "Remove from favorites" : "Add to favorites");
        favoriteButton.title = isFavorite ? "Remove from favorites" : "Add to favorites";
        const favoriteIcon = favoriteButton.querySelector(".material-symbols-outlined");
        if (favoriteIcon) favoriteIcon.textContent = isFavorite ? "favorite" : "favorite_border";
        const favoriteLabel = favoriteButton.querySelector("[data-inspector-favorite-label]");
        if (favoriteLabel) favoriteLabel.textContent = isFavorite ? "Saved to favorites" : "Add to favorites";
      }
      const rating = node.querySelector("[data-image-rating]");
      if (rating) {
        rating.setAttribute("aria-label", image.rating + " out of 5 stars");
        rating.title = image.rating + " out of 5 stars";
        const filled = rating.querySelector("[data-image-rating-filled]");
        const empty = rating.querySelector("[data-image-rating-empty]");
        if (filled) filled.textContent = "★".repeat(image.rating);
        if (empty) empty.textContent = "☆".repeat(5 - image.rating);
      }
      const indicator = node.querySelector("[data-image-label-indicator]");
      if (indicator) {
        indicator.className = "image-label-dot image-label-dot--" + image.color_label;
        indicator.hidden = image.color_label === "none";
        indicator.setAttribute("aria-label", image.color_label + " colour label");
        indicator.title = image.color_label === "none" ? "" : image.color_label + " label";
      }
      const tagList = node.querySelector("[data-image-tag-list]");
      if (tagList) {
        tagList.replaceChildren();
        if (tagList.classList.contains("inspector-image-tags")) {
          tags.forEach((tag) => {
            const item = document.createElement("span");
            item.className = "inspector-tag-item";
            const chip = document.createElement("span");
            chip.className = "image-tag-chip";
            chip.title = tag.name;
            chip.textContent = tag.name;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "inspector-tag-remove";
            remove.dataset.inspectorRemoveTag = "";
            remove.dataset.tagName = tag.name;
            remove.setAttribute("aria-label", "Remove " + tag.name + " tag");
            remove.title = "Remove " + tag.name;
            const icon = document.createElement("span");
            icon.className = "material-symbols-outlined";
            icon.setAttribute("aria-hidden", "true");
            icon.textContent = "close";
            remove.append(icon);
            item.append(chip, remove);
            tagList.append(item);
          });
        } else {
          tags.slice(0, 3).forEach((tag) => {
            const chip = document.createElement("span");
            chip.className = "image-tag-chip";
            chip.title = tag.name;
            chip.textContent = tag.name;
            tagList.append(chip);
          });
          if (tags.length > 3) {
            const overflow = document.createElement("span");
            overflow.className = "image-tag-overflow";
            overflow.textContent = "+" + (tags.length - 3);
            tagList.append(overflow);
          }
        }
        tagList.hidden = tags.length === 0;
      }
      if (node.classList.contains("inspector-panel")) syncInspectorReviewControls(node, image);
    }
  }

  async function refreshInspectorNavigation() {
    const viewerUrl = new URL(window.location.href);
    if (!/^\/images\/\d+\/?$/.test(viewerUrl.pathname)) return false;
    const inspectorContent = document.getElementById("inspector-content");
    const previewShell = inspectorContent?.querySelector(".inspector-preview-shell");
    if (!previewShell) return false;

    const response = await fetch(viewerUrl.pathname + viewerUrl.search, {
      headers: { "HX-Request": "true", "Accept": "text/html" },
      credentials: "same-origin",
    });
    if (!response.ok) throw new Error("Image navigation could not be refreshed.");
    const responseTemplate = document.createElement("template");
    responseTemplate.innerHTML = await response.text();
    const incomingPanel = responseTemplate.content.querySelector(".inspector-panel");
    if (!incomingPanel) throw new Error("Updated image navigation could not be loaded.");

    previewShell.querySelectorAll("[data-inspector-nav]").forEach((link) => link.remove());
    incomingPanel.querySelectorAll("[data-inspector-nav]").forEach((link) => {
      previewShell.append(link.cloneNode(true));
    });
    return true;
  }

  async function refreshInspectorContextGallery() {
    const viewerUrl = new URL(window.location.href);
    if (!/^\/images\/\d+\/?$/.test(viewerUrl.pathname)) return false;
    const collectionId = viewerUrl.searchParams.get("smart_collection_id") || "";
    const isFavoritesContext = viewerUrl.searchParams.get("favorites_only") === "1";
    const galleryUrl = /^\d+$/.test(collectionId)
      ? "/smart-collections/" + collectionId
      : isFavoritesContext ? "/favorites" : "";
    if (!galleryUrl) return false;

    const currentContent = document.getElementById("content-region");
    if (!currentContent) throw new Error("The gallery could not be found.");
    const response = await fetch(galleryUrl, {
      headers: { "HX-Request": "true", "Accept": "text/html" },
      credentials: "same-origin",
    });
    if (!response.ok) throw new Error("The current view could not be refreshed.");
    const responseTemplate = document.createElement("template");
    responseTemplate.innerHTML = await response.text();
    const incomingContent = responseTemplate.content.querySelector("#content-region");
    if (!incomingContent) throw new Error("The updated gallery could not be loaded.");

    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    disconnectGalleryMasonry(currentContent.querySelector("#gallery-grid"));
    currentContent.replaceWith(incomingContent);
    window.htmx?.process(incomingContent);
    document.body.dispatchEvent(new CustomEvent("htmx:afterSwap", {
      bubbles: true,
      detail: { target: incomingContent },
    }));
    window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
    return true;
  }

  async function saveInspectorMetadata(control, changes) {
    const editor = control.closest("[data-inspector-review-editor]");
    const panel = editor?.closest(".inspector-panel");
    const fieldset = editor?.querySelector("[data-inspector-review-controls]");
    const feedback = editor?.querySelector("[data-inspector-review-feedback]");
    const imageId = Number(panel?.dataset.imageId);
    const csrf = shell?.dataset.csrf || "";
    if (!editor || !panel || !fieldset || !Number.isSafeInteger(imageId) || imageId < 1 || !csrf) {
      if (feedback) {
        feedback.textContent = "This review control is unavailable. Close and reopen the image details, then try again.";
        feedback.classList.add("is-error");
      }
      return;
    }
    if (fieldset.disabled) return;

    fieldset.disabled = true;
    if (feedback) {
      feedback.textContent = "Saving…";
      feedback.classList.remove("is-error");
    }
    try {
      const body = new URLSearchParams({
        _csrf: csrf,
        image_ids: JSON.stringify([imageId]),
        rating: changes.rating === undefined ? "" : String(changes.rating),
        color_label: changes.colorLabel || "",
        favorite: changes.favorite === undefined ? "" : changes.favorite ? "1" : "0",
        tag: changes.tag || "",
        tag_action: changes.tagAction || "",
      });
      const response = await fetch("/images/metadata/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "Accept": "application/json" },
        body,
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Image review metadata could not be saved.");
      const updated = (Array.isArray(result.images) ? result.images : [])
        .find((image) => Number(image.id) === imageId);
      if (!updated) throw new Error("The saved image metadata could not be returned. Refresh the gallery and try again.");
      updateImageMetadataNode(updated);
      if (changes.tagAction === "add") {
        const input = editor.querySelector("[data-inspector-tag-input]");
        if (input) input.value = "";
      }
      if (feedback) feedback.textContent = "Saved";
      notifyNotification("image-review:" + crypto.randomUUID(), "success", changes.favorite === undefined ? "Image review metadata updated." : "Favorite status updated.");
      announceNotification(changes.favorite === undefined ? "Image review metadata saved." : "Favorite status updated.");

      if (changes.favorite !== undefined) {
        try {
          await refreshInspectorNavigation();
        } catch (_) {
          if (feedback) feedback.textContent = "Saved, but previous and next image links could not be refreshed.";
        }
      }
      try {
        await refreshInspectorContextGallery();
      } catch (_) {
        if (feedback) {
          feedback.textContent = "Saved, but this view could not be refreshed. Refresh the page to update its matching images.";
          feedback.classList.add("is-error");
        }
      }
    } catch (error) {
      if (panel.isConnected) {
        syncInspectorReviewControls(panel, {
          rating: panel.dataset.rating,
          color_label: panel.dataset.colorLabel,
        });
      }
      if (feedback) {
        feedback.textContent = error instanceof Error ? error.message : "Image review metadata could not be saved.";
        feedback.classList.add("is-error");
      }
    } finally {
      if (fieldset.isConnected) fieldset.disabled = false;
    }
  }

  async function toggleGalleryFavorite(button) {
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;
    const imageId = Number(button.dataset.imageId);
    const isFavorite = button.getAttribute("aria-pressed") !== "true";
    const csrf = shell?.dataset.csrf || "";
    if (!Number.isSafeInteger(imageId) || imageId < 1 || !csrf) return;

    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      const body = new URLSearchParams({
        _csrf: csrf,
        image_ids: JSON.stringify([imageId]),
        favorite: isFavorite ? "1" : "0",
      });
      const response = await fetch("/images/metadata/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "Accept": "application/json" },
        body,
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Favorite status could not be updated.");
      (Array.isArray(result.images) ? result.images : []).forEach(updateImageMetadataNode);

      if (window.location.pathname === "/favorites" && !isFavorite && window.htmx?.ajax) {
        await window.htmx.ajax("GET", "/favorites" + window.location.search, {
          target: "#content-region",
          swap: "outerHTML",
        });
      }
      notifyNotification("favorite:" + crypto.randomUUID(), "success", isFavorite ? "Added to favorites." : "Removed from favorites.");
      announceNotification(isFavorite ? "Added to favorites." : "Removed from favorites.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Favorite status could not be updated.";
      notifyNotification("favorite:" + crypto.randomUUID(), "error", message);
      announceNotification(message);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }
  }

  async function openImageComparison(button) {
    const ids = [...selectedImageIds];
    if (ids.length < 2 || ids.length > MAX_COMPARISON_IMAGES) {
      imageBulkFeedback("Select between 2 and 4 images to compare.", true);
      return;
    }
    if (!imageCompareDialog || !imageCompareContent) {
      imageBulkFeedback("The comparison view is unavailable. Refresh the page and try again.", true);
      return;
    }

    button.disabled = true;
    imageCompareContent.innerHTML = '<div class="image-compare-loading" role="status"><span class="material-symbols-outlined" aria-hidden="true">hourglass_top</span><span>Preparing comparison…</span></div>';
    if (!imageCompareDialog.open) {
      imageCompareDialog.showModal();
      pauseNotificationsForDialog();
    }

    try {
      const query = new URLSearchParams({ ids: ids.join(",") });
      const response = await fetch("/images/compare?" + query.toString(), {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
      });
      const html = await response.text();
      if (!response.ok) throw new Error(html || "The selected images could not be compared.");
      imageCompareContent.innerHTML = html;
      imageCompareContent.querySelector("[data-close-image-compare]")?.focus();
    } catch (error) {
      if (imageCompareDialog.open) imageCompareDialog.close();
      imageBulkFeedback(error instanceof Error ? error.message : "The selected images could not be compared.", true);
      notifyNotification("image-compare:" + crypto.randomUUID(), "error", "The selected images could not be compared.");
    } finally {
      syncImageSelectionUI();
    }
  }

  async function applyImageBulkChanges(button) {
    const toolbar = button.closest("[data-image-bulk-toolbar]");
    const ids = [...selectedImageIds];
    if (!toolbar || !ids.length) return;
    const rating = toolbar.querySelector("[data-bulk-rating]")?.value || "";
    const colorLabel = toolbar.querySelector("[data-bulk-label]")?.value || "";
    const favorite = toolbar.querySelector("[data-bulk-favorite]")?.value || "";
    const tag = toolbar.querySelector("[data-bulk-tag]")?.value.trim() || "";
    const tagAction = toolbar.querySelector("[data-bulk-tag-action]")?.value || "";
    const csrf = shell?.dataset.csrf || "";
    if (!rating && !colorLabel && !favorite && !tagAction) {
      imageBulkFeedback("Choose a rating, colour label, or tag action first.", true);
      return;
    }
    if (tagAction && !tag) {
      imageBulkFeedback("Enter a tag name before choosing the tag action.", true);
      toolbar.querySelector("[data-bulk-tag]")?.focus();
      return;
    }

    const originalLabel = button.textContent;
    button.disabled = true;
    button.classList.add("is-loading");
    imageBulkFeedback("Updating " + ids.length + " image" + (ids.length === 1 ? "" : "s") + "…");
    try {
      const body = new URLSearchParams({
        _csrf: csrf,
        image_ids: JSON.stringify(ids),
        rating,
        color_label: colorLabel,
        favorite,
        tag,
        tag_action: tagAction,
      });
      const response = await fetch("/images/metadata/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "Accept": "application/json" },
        body,
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Image metadata could not be saved.");
      result.images.forEach(updateImageMetadataNode);
      toolbar.querySelector("[data-bulk-rating]").value = "";
      toolbar.querySelector("[data-bulk-label]").value = "";
      toolbar.querySelector("[data-bulk-favorite]").value = "";
      toolbar.querySelector("[data-bulk-tag]").value = "";
      toolbar.querySelector("[data-bulk-tag-action]").value = "";
      const isSmartCollectionView = /^\/smart-collections\/\d+$/.test(window.location.pathname);
      if ((isSmartCollectionView || (window.location.pathname === "/favorites" && favorite === "0")) && window.htmx?.ajax) {
        try {
          const refreshUrl = isSmartCollectionView
            ? window.location.pathname + window.location.search
            : "/favorites" + window.location.search;
          await window.htmx.ajax("GET", refreshUrl, {
            target: "#content-region",
            swap: "outerHTML",
          });
        } catch (_) {
          imageBulkFeedback("Metadata was saved, but this view could not be refreshed. Refresh the page to update its matching images.", true);
        }
      } else {
        imageBulkFeedback("Updated metadata for " + result.images.length + " image" + (result.images.length === 1 ? "" : "s") + ".");
      }
      notifyNotification("image-metadata:" + crypto.randomUUID(), "success", "Image metadata updated.");
      announceNotification("Image metadata updated for " + result.images.length + " images.");
    } catch (error) {
      imageBulkFeedback(error instanceof Error ? error.message : "Image metadata could not be saved.", true);
      notifyNotification("image-metadata:" + crypto.randomUUID(), "error", "Image metadata could not be saved.");
    } finally {
      button.disabled = selectedImageIds.size === 0;
      button.classList.remove("is-loading");
      syncImageSelectionUI();
      if (originalLabel) button.setAttribute("aria-label", "Apply metadata changes");
    }
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const inspectorFavorite = target.closest("[data-inspector-favorite]");
    if (inspectorFavorite) {
      const nextFavorite = inspectorFavorite.getAttribute("aria-pressed") !== "true";
      void saveInspectorMetadata(inspectorFavorite, { favorite: nextFavorite });
      return;
    }
    const galleryFavorite = target.closest("[data-image-favorite]");
    if (galleryFavorite) {
      void toggleGalleryFavorite(galleryFavorite);
      return;
    }
    const inspectorRating = target.closest("[data-inspector-rating-value]");
    if (inspectorRating) {
      void saveInspectorMetadata(inspectorRating, { rating: inspectorRating.dataset.inspectorRatingValue });
      return;
    }
    const inspectorTagRemove = target.closest("[data-inspector-remove-tag]");
    if (inspectorTagRemove) {
      void saveInspectorMetadata(inspectorTagRemove, {
        tagAction: "remove",
        tag: inspectorTagRemove.dataset.tagName || "",
      });
      return;
    }
    const compareButton = target.closest("[data-open-image-compare]");
    if (compareButton) {
      void openImageComparison(compareButton);
      return;
    }
    if (target.closest("[data-close-image-compare]")) {
      imageCompareDialog?.close();
      return;
    }
    const selectButton = target.closest("[data-image-select]");
    if (selectButton) {
      const imageId = Number(selectButton.dataset.imageId);
      if (!Number.isSafeInteger(imageId) || imageId < 1) return;
      if (selectedImageIds.has(imageId)) selectedImageIds.delete(imageId);
      else if (selectedImageIds.size >= 200) {
        imageBulkFeedback("Select no more than 200 images per batch.", true);
        return;
      } else selectedImageIds.add(imageId);
      imageBulkFeedback("");
      syncImageSelectionUI();
      return;
    }
    if (target.closest("[data-select-visible]")) {
      const visibleIds = [...document.querySelectorAll("#gallery-grid .image-tile[data-image-id]")]
        .map((tile) => Number(tile.dataset.imageId))
        .filter((id) => Number.isSafeInteger(id) && id > 0);
      const next = new Set([...selectedImageIds, ...visibleIds]);
      if (next.size > 200) {
        imageBulkFeedback("There are more than 200 loaded images. Select a smaller group.", true);
        return;
      }
      next.forEach((id) => selectedImageIds.add(id));
      imageBulkFeedback("");
      syncImageSelectionUI();
      return;
    }
    if (target.closest("[data-clear-image-selection]")) {
      clearImageSelection();
      return;
    }
    const applyButton = target.closest("[data-apply-image-bulk]");
    if (applyButton) {
      void applyImageBulkChanges(applyButton);
    }
  });

  document.addEventListener("change", (event) => {
    const select = event.target instanceof HTMLSelectElement ? event.target : null;
    if (!select || !select.matches("[data-inspector-color-label]")) return;
    void saveInspectorMetadata(select, { colorLabel: select.value });
  });

  document.addEventListener("submit", (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target.closest("[data-inspector-tag-form]") : null;
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector("[data-inspector-tag-input]");
    const tag = input?.value.trim() || "";
    const feedback = form.closest("[data-inspector-review-editor]")?.querySelector("[data-inspector-review-feedback]");
    if (!tag) {
      if (feedback) {
        feedback.textContent = "Enter a tag name before adding it.";
        feedback.classList.add("is-error");
      }
      input?.focus();
      return;
    }
    void saveInspectorMetadata(form, { tagAction: "add", tag });
  });

  syncImageSelectionUI();

  bindCurrentPage();
  restoreProjectEditor();
  document.addEventListener("click", async (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-browse-folder]") : null;
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;
    const form = button.closest("form");
    const panel = button.closest("[data-add-folder-dialog]");
    const input = form?.querySelector("#new-source-path");
    const csrf = form?.querySelector('input[name="_csrf"]')?.value;
    const status = panel?.querySelector("[data-browse-status]");
    const label = button.querySelector("[data-browse-label]");
    if (!form || !input || !csrf || !status) return;

    event.preventDefault();
    button.disabled = true;
    if (label) label.textContent = "Opening…";
    status.textContent = "Choose a folder in the dialog.";
    try {
      const response = await fetch(button.dataset.browseUrl || "/sources/browse", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({ _csrf: csrf }),
        credentials: "same-origin",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "The folder picker could not be opened.");
      if (result.path) {
        input.value = result.path;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        status.textContent = "Folder selected. Add it to start indexing.";
        input.focus();
      } else {
        status.textContent = "No folder selected.";
      }
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "The folder picker could not be opened.";
    } finally {
      button.disabled = false;
      if (label) label.textContent = "Browse";
    }
  });

  document.body.addEventListener("htmx:afterRequest", (event) => {
    if (event.detail.target?.id === "inspector-content" && !event.detail.successful) {
      pendingInspectorNavigationUrl = null;
    }
    const form = event.detail.elt;
    const pinButton = form instanceof HTMLFormElement ? form.querySelector("[data-project-pin-toggle]") : null;
    if (pinButton && !event.detail.successful && pendingProjectPinId === pinButton.dataset.projectId) {
      pendingProjectPinId = null;
      pinButton.classList.remove("is-toggling");
    }
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute("data-project-editor-form")) return;
    const modal = document.getElementById("project-editor-dialog");
    const feedback = modal?.querySelector("[data-project-editor-feedback]");
    const xhr = event.detail.xhr;
    let errorMessage = "";
    if (xhr?.responseText) {
      const response = new DOMParser().parseFromString(xhr.responseText, "text/html");
      errorMessage = response.querySelector(".project-form-message--error, .project-action-result--error")?.textContent.trim() || "";
    }
    if (errorMessage) {
      if (feedback) feedback.textContent = errorMessage;
      form.querySelector('[name="name"]')?.focus();
      return;
    }
    if (event.detail.successful) {
      const fromProjectPicker = form.elements.namedItem("from_project_picker")?.value === "true";
      const imageId = form.elements.namedItem("image_id")?.value || "";
      refreshProjectColorStylesheet();
      if (modal?.open) modal.close();
      if (fromProjectPicker) {
        window.requestAnimationFrame(() => {
          const inspectorPanel = document.querySelector(".inspector-panel");
          const picker = document.querySelector("[data-inspector-project-picker]");
          if (inspectorPanel?.dataset.imageId === imageId && picker?.dataset.imageId === imageId) {
            setInspectorProjectPickerOpen(true, { focusSearch: true, resetSearch: true });
          }
        });
      }
    }
  });

  document.body.addEventListener("htmx:beforeRequest", (event) => {
    if (event.detail.target?.id !== "inspector-content") return;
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
  });

  document.body.addEventListener("htmx:beforeSwap", (event) => {
    const target = event.detail.target;
    if (target?.id === "content-region") {
      clearImageSelection();
      // A different page is replacing the background. The previous viewer
      // history shortcut must no longer intercept navigation for that page.
      inspectorOpenedViaHtmx = false;
      inspectorBackgroundUrl = null;
      inspectorViewerUrl = null;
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
      enableInspectorZoom(target);
      if (dialog && !dialog.open) { dialog.showModal(); pauseNotificationsForDialog(); }
      if (dialog) dialog.scrollTop = 0;
      target.querySelector("[data-inspector-viewport]")?.scrollTo(0, 0);
      target.querySelector(".inspector-details")?.scrollTo(0, 0);
    }
    if (target?.id === "content-region" || target?.id === "project-sidebar-list") syncProjectsNavigation();
    syncFavoritesNavigation();
    if (target?.id === "project-sidebar-list") refreshProjectColorStylesheet();
    const sourceRoot = target?.isConnected ? target : (target?.id && document.getElementById(target.id)) || document;
    processNotificationSources(sourceRoot);
    if (target?.id === "gallery-grid") {
      const seen = new Set();
      Array.from(target.children).forEach((tile) => {
        const id = tile.dataset.imageId;
        if (id && seen.has(id)) tile.remove();
        else if (id) seen.add(id);
      });
      setupGalleryMasonry(target);
    }
    if (target?.id === "content-region") {
      setupGalleryMasonry(target.querySelector("#gallery-grid"));
      syncImageSelectionUI();
    }
    if (target?.id === "gallery-grid") syncImageSelectionUI();
    if (target?.id === "settings-panel-content" || target?.id === "content-region") {
      window.setTimeout(() => {
        syncSettingsNavigation();
        if (target.id === "content-region") {
          syncFiltersFromLocation({ preserveSearchInput: true });
          shell.dataset.sidebarOpen = "false";
          updateSidebarLabel();
          scheduleGalleryRefresh();
        }
      }, 0);
    }
  });
  document.body.addEventListener("htmx:oobAfterSwap", (event) => {
    if (event.detail.target?.id === "project-sidebar-list") {
      syncProjectsNavigation();
      if (pendingProjectPinId) {
        const button = Array.from(event.detail.target.querySelectorAll("[data-project-pin-toggle]")).find((item) => item.dataset.projectId === pendingProjectPinId);
        animateProjectPin(button);
        pendingProjectPinId = null;
      }
    }
    processNotificationSources(event.detail.target || document);
  });

  // HTMX restores cached body markup with fresh nodes, so reconnect page controls after back navigation.
  document.body.addEventListener("htmx:historyRestore", () => {
    bindCurrentPage();
    // History restoration creates fresh gallery nodes; reconnect the observer
    // so image loads and responsive resizes recalculate their masonry spans.
    setupGalleryMasonry(document.querySelector("#gallery-grid"));
    restoreProjectEditor();
    syncFiltersFromLocation();
    syncSettingsNavigation();
    updateThemeLabel();
    updateSidebarLabel();
    processNotificationSources(document);
    updateNotificationAges();
    syncNotificationControls();
    syncImageSelectionUI();
    scheduleGalleryRefresh();
  });
  mobileQuery.addEventListener("change", updateSidebarLabel);
  notificationRegion?.addEventListener("toggle", syncNotificationControls);
  notificationToastStack?.addEventListener("pointerover", (event) => {
    const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
    if (toast && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget))) pauseNotificationToast(toast.dataset.notificationId);
  });
  notificationToastStack?.addEventListener("pointerout", (event) => {
    const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
    if (toast && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget))) resumeNotificationToast(toast.dataset.notificationId);
  });
  notificationToastStack?.addEventListener("focusin", (event) => {
    const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
    if (toast) pauseNotificationToast(toast.dataset.notificationId);
  });
  notificationToastStack?.addEventListener("focusout", (event) => {
    const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
    if (toast && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget))) resumeNotificationToast(toast.dataset.notificationId);
  });
  notificationToggle?.addEventListener("click", (event) => {
    if (hasPopover) return;
    event.preventDefault();
    setNotificationPanel(!notificationPanelIsOpen());
  });
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const closeButton = target?.closest("[data-notification-close]");
    if (closeButton) dismissNotification(closeButton.closest(".notification-entry"));
    if (target?.closest("[data-notification-clear-all]")) {
      notificationList?.replaceChildren();
      for (const id of notificationToasts.keys()) removeNotificationToast(id);
      syncNotificationControls();
      announceNotification("Notifications cleared.");
    }
  });
  document.addEventListener("close", (event) => {
    if (event.target instanceof HTMLDialogElement && !document.querySelector("dialog[open]")) {
      resumeAllNotificationToasts();
      setNotificationToastStackVisible(Boolean(notificationToastStack?.children.length));
      flushPendingNotificationToasts();
    }
    processNotificationSources(document);
    syncNotificationControls();
  }, true);
  updateNotificationAges();
  window.setInterval(updateNotificationAges, 1000);
  updateThemeLabel();
  updateSidebarLabel();
  syncFiltersFromLocation();
  syncSettingsNavigation();
  processNotificationSources(document);
  syncNotificationControls();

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
    if (state.mode === "pointer" && state.didMove) state.card.dataset.draggedAt = String(Date.now());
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
    if (cards[targetIndex]) state.grid.insertBefore(state.card, cards[targetIndex]);
    else state.grid.append(state.card);
  }

  async function saveProjectImageOrder(state) {
    const grid = state.grid;
    const ids = projectGridCards(grid).map((card) => Number(card.dataset.imageId));
    if (ids.length < 2 || ids.every((id, index) => id === Number(state.original[index]?.dataset.imageId))) return;
    grid.dataset.savingOrder = "true";
    try {
      const response = await fetch(grid.dataset.reorderUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "HX-Request": "true", "HX-Current-URL": location.href },
        body: new URLSearchParams({ _csrf: grid.dataset.csrf, image_ids: JSON.stringify(ids) }),
        credentials: "same-origin",
      });
      if (!response.ok) {
        let message = "Image order could not be saved.";
        try { message = (await response.json()).error || message; } catch (_) {}
        throw new Error(message);
      }
      notifyNotification("project-reorder:" + crypto.randomUUID(), "success", "Moodboard order saved.");
    } catch (error) {
      state.original.forEach((card) => grid.append(card));
      notifyNotification("project-reorder:" + crypto.randomUUID(), "error", (error.message || "Image order could not be saved.") + " Your previous arrangement was restored.");
    } finally {
      delete grid.dataset.savingOrder;
    }
  }

  function finishProjectDrag(state, cancel = false) {
    if (activeProjectDrag !== state) return;
    if (cancel) { restoreProjectDrag(state); announceNotification("Image order change canceled."); return; }
    clearProjectDropMarkers(state.grid);
    state.grid.classList.remove("is-dragging");
    state.card.classList.remove("is-drag-source");
    activeProjectDrag = null;
    void saveProjectImageOrder(state);
  }

  function projectDropTarget(state, x, y) {
    const candidates = projectGridCards(state.grid).filter((card) => card !== state.card);
    clearProjectDropMarkers(state.grid);
    if (!candidates.length) return null;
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
        if (sameRow) markerX = (previousRect.right + rect.left) / 2;
      }
      const nearestY = Math.max(rect.top + 8, Math.min(y, rect.bottom - 8));
      const nextDistance = Math.hypot(x - markerX, y - nearestY);
      if (nextDistance < distance) {
        nearest = { card, before, markerX };
        distance = nextDistance;
      }
    }
    if (!nearest) return null;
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
    try { state.card.setPointerCapture(event.pointerId); } catch (_) {}
  }

  document.addEventListener("pointerdown", (event) => {
    const card = event.target instanceof Element ? event.target.closest("[data-project-image-card]") : null;
    const grid = card?.closest("[data-project-image-grid]");
    if (!card || !grid || event.button !== 0 || !event.isPrimary || activeProjectDrag || pendingProjectDrag || grid.dataset.savingOrder === "true") return;
    pendingProjectDrag = { grid, card, original: projectGridCards(grid), mode: "pointer", pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, didMove: false, target: null };
  });

  document.addEventListener("pointermove", (event) => {
    let state = activeProjectDrag;
    if (!state && pendingProjectDrag?.pointerId === event.pointerId) {
      const pending = pendingProjectDrag;
      if (Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) < 6) return;
      event.preventDefault();
      startProjectPointerDrag(pending, event);
      state = activeProjectDrag;
    }
    if (!state || state.mode !== "pointer" || state.pointerId !== event.pointerId) return;
    event.preventDefault();
    if (event.clientY < 56) window.scrollBy(0, -12);
    else if (event.clientY > innerHeight - 56) window.scrollBy(0, 12);
    state.target = projectDropTarget(state, event.clientX, event.clientY);
  }, { capture: true, passive: false });

  document.addEventListener("pointerup", (event) => {
    if (pendingProjectDrag?.pointerId === event.pointerId) { pendingProjectDrag = null; return; }
    const state = activeProjectDrag;
    if (!state || state.mode !== "pointer" || state.pointerId !== event.pointerId) return;
    event.preventDefault();
    state.card.dataset.draggedAt = String(Date.now());
    const rect = state.card.getBoundingClientRect();
    state.target = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom
      ? null : projectDropTarget(state, event.clientX, event.clientY);
    if (state.target) {
      if (state.target.before) state.grid.insertBefore(state.card, state.target.card);
      else state.grid.insertBefore(state.card, state.target.card.nextSibling);
      state.card.scrollIntoView({ block: "nearest", inline: "nearest" });
      state.card.focus({ preventScroll: true });
    }
    finishProjectDrag(state);
  });

  document.addEventListener("pointercancel", (event) => {
    if (pendingProjectDrag?.pointerId === event.pointerId) { pendingProjectDrag = null; return; }
    const state = activeProjectDrag;
    if (state?.mode === "pointer" && state.pointerId === event.pointerId) finishProjectDrag(state, true);
  });

  document.addEventListener("dragstart", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-project-image-grid]")) event.preventDefault();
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
      try { state.card.releasePointerCapture(state.pointerId); } catch (_) {}
      finishProjectDrag(state, true);
      return;
    }
    if (!state && focusedCard && gridReady(card.closest("[data-project-image-grid]")) && (event.key === " " || event.key === "Enter")) {
      event.preventDefault();
      const grid = card.closest("[data-project-image-grid]");
      state = { grid, card, original: projectGridCards(grid), mode: "keyboard" };
      activeProjectDrag = state;
      grid.classList.add("is-dragging");
      card.classList.add("is-drag-source");
      announceNotification("Picked up image. Use the arrow keys to move it, Space to drop, or Escape to cancel.");
      return;
    }
    if (!state || state.mode !== "keyboard" || state.card !== card) return;
    if (event.key === "Escape") { event.preventDefault(); finishProjectDrag(state, true); return; }
    if (event.key === " " || event.key === "Enter") { event.preventDefault(); finishProjectDrag(state); return; }
    const columns = Math.max(1, getComputedStyle(state.grid).gridTemplateColumns.trim().split(/\s+/).length);
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!delta) return;
    event.preventDefault();
    const cards = projectGridCards(state.grid);
    const currentIndex = cards.indexOf(state.card);
    const nextIndex = Math.max(0, Math.min(cards.length - 1, currentIndex + delta));
    if (nextIndex === currentIndex) return;
    moveProjectCard(state, cards.indexOf(state.card) + delta);
    state.card.scrollIntoView({ block: "nearest", inline: "nearest" });
    state.card.focus({ preventScroll: true });
    const position = projectGridCards(state.grid).indexOf(state.card) + 1;
    announceNotification("Image moved to position " + position + " of " + cards.length + ".");
  });

  function gridReady(grid) { return Boolean(grid && grid.dataset.savingOrder !== "true"); }

  let galleryRefreshTimer = null;
  let galleryRefreshInFlight = false;

  function updateGalleryResults(current, incoming) {
    const currentCount = current.querySelector(".result-count strong");
    const incomingCount = incoming.querySelector(".result-count strong");
    if (currentCount && incomingCount) currentCount.textContent = incomingCount.textContent;

    const currentResults = current.querySelector("#gallery-results");
    const incomingResults = incoming.querySelector("#gallery-results");
    if (!currentResults || !incomingResults) return;
    const currentGrid = currentResults.querySelector("#gallery-grid");
    const incomingGrid = incomingResults.querySelector("#gallery-grid");

    if (!currentGrid && incomingGrid) {
      currentResults.replaceWith(incomingResults.cloneNode(true));
      const newGrid = currentResults.querySelector("#gallery-grid");
      setupGalleryMasonry(newGrid);
      window.htmx?.process(document.getElementById("gallery-results"));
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
      if (incoming.dataset.indexing !== "true") currentResults.replaceWith(incomingResults.cloneNode(true));
      return;
    }

    const known = new Set(Array.from(currentGrid.children, (tile) => tile.dataset.imageId));
    const nextTiles = Array.from(incomingGrid.children);
    nextTiles.forEach((nextTile, index) => {
      const id = nextTile.dataset.imageId;
      if (!id || known.has(id)) return;
      let anchor = null;
      for (let i = index + 1; i < nextTiles.length; i++) {
        const nextId = nextTiles[i].dataset.imageId;
        if (nextId && known.has(nextId)) {
          anchor = Array.from(currentGrid.children).find((tile) => tile.dataset.imageId === nextId) || null;
          if (anchor) break;
        }
      }
      if (!anchor) anchor = currentGrid.children[nextTiles.length] || null;
      const tile = nextTile.cloneNode(true);
      currentGrid.insertBefore(tile, anchor);
      known.add(id);
      window.htmx?.process(tile);
    });

    const currentMore = currentResults.querySelector("#load-more-container");
    const incomingMore = incomingResults.querySelector("#load-more-container");
    if (currentMore && incomingMore && currentMore.innerHTML !== incomingMore.innerHTML) {
      currentMore.replaceWith(incomingMore.cloneNode(true));
      window.htmx?.process(currentResults.querySelector("#load-more-container"));
    }

    setupGalleryMasonry(currentGrid);
  }

  function scheduleGalleryRefresh(delay = 2000) {
    window.clearTimeout(galleryRefreshTimer);
    const region = document.getElementById("content-region");
    if (region?.dataset.indexing !== "true" || !region.dataset.refreshHref) return;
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
      if (!response.ok) throw new Error("Gallery refresh failed");
      const template = document.createElement("template");
      template.innerHTML = await response.text();
      const incoming = template.content.querySelector("#content-region");
      const current = document.getElementById("content-region");
      if (!incoming || !current || current.dataset.indexing !== "true" || current.dataset.refreshHref !== href) return;

      const nextStatus = incoming.querySelector("#scan-status");
      const currentStatus = current.querySelector("#scan-status");
      if (nextStatus && currentStatus) currentStatus.replaceWith(nextStatus.cloneNode(true));
      current.dataset.indexing = incoming.dataset.indexing;
      current.dataset.refreshHref = incoming.dataset.refreshHref;
      processNotificationSources(current);
      updateGalleryResults(current, incoming);
      scheduleGalleryRefresh();
    } catch (_) {
      scheduleGalleryRefresh(5000);
    } finally {
      galleryRefreshInFlight = false;
    }
  }

  setupGalleryMasonry(document.querySelector("#gallery-grid"));
  scheduleGalleryRefresh();
})();
