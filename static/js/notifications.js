/// <reference path="./browser-globals.d.ts" />
export function notificationLevelFromData(value) {
    return value === "progress" || value === "success" || value === "warning" || value === "error"
        ? value
        : "success";
}
export function notificationSignature(level, message) {
    return level + "\u0000" + message;
}
export function syncNotificationProgressTargets(snapshot, targets) {
    const hasValue = snapshot.determinate && Number.isFinite(snapshot.value);
    const value = hasValue ? String(Math.max(0, Math.min(100, snapshot.value))) : null;
    targets.forEach((entry) => {
        const progress = entry.querySelector("[data-notification-progress]");
        if (!progress)
            return;
        if (value !== null)
            progress.setAttribute("value", value);
        else
            progress.removeAttribute("value");
        progress.setAttribute("aria-valuetext", snapshot.label);
        progress.dataset.mode = hasValue ? "determinate" : "indeterminate";
        const label = entry.querySelector("[data-notification-progress-label]");
        if (label)
            label.textContent = snapshot.label;
    });
}
export function initNotifications(openAnchoredPopover) {
    const notificationToggle = document.querySelector("[data-notification-toggle]");
    const notificationRegion = document.getElementById("notification-region");
    const notificationList = notificationRegion?.querySelector("[data-notification-list]");
    const notificationCount = document.querySelector("[data-notification-count]");
    const notificationEmpty = notificationRegion?.querySelector("[data-notification-empty]");
    const notificationClearAll = notificationRegion?.querySelector("[data-notification-clear-all]");
    const notificationToastStack = document.getElementById("notification-toast-stack");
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
    if (notificationRegion && !hasPopover)
        notificationRegion.removeAttribute("popover");
    const relativeTimeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    function setNotificationToastStackVisible(visible) {
        if (!notificationToastStack)
            return;
        const shouldOpen = Boolean(visible) && !notificationPanelIsOpen() && !document.querySelector("dialog[open]");
        notificationToastStack.dataset.open = String(shouldOpen);
        if (hasToastPopover) {
            const isOpen = notificationToastStack.matches(":popover-open");
            if (shouldOpen && !isOpen)
                notificationToastStack.showPopover();
            else if (!shouldOpen && isOpen)
                notificationToastStack.hidePopover();
        }
        else {
            notificationToastStack.hidden = !shouldOpen;
        }
    }
    function flushPendingNotificationToasts() {
        if (notificationPanelIsOpen() || document.querySelector("dialog[open]"))
            return;
        notificationList?.querySelectorAll("[data-notification-toast-pending]").forEach((entry) => {
            delete entry.dataset.notificationToastPending;
            if (entry.dataset.notificationAnnouncementPending) {
                delete entry.dataset.notificationAnnouncementPending;
                announceNotification(entry.querySelector(".notification-message")?.textContent.trim() || "");
            }
            showNotificationToast(entry, notificationLevelFromData(entry.dataset.notificationLevel));
        });
    }
    function pauseNotificationsForDialog() {
        pauseAllNotificationToasts();
        setNotificationToastStackVisible(false);
    }
    function notificationPanelIsOpen() {
        if (!notificationRegion)
            return false;
        return hasPopover ? notificationRegion.matches(":popover-open") : notificationRegion.dataset.open === "true";
    }
    function syncNotificationControls() {
        if (!notificationRegion)
            return;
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
        if (notificationClearAll)
            notificationClearAll.disabled = count === 0;
        if (notificationEmpty)
            notificationEmpty.hidden = count !== 0;
        if (panelOpen !== notificationPanelOpenState) {
            notificationPanelOpenState = panelOpen;
            if (panelOpen) {
                pauseAllNotificationToasts();
                setNotificationToastStackVisible(false);
            }
            else {
                resumeAllNotificationToasts();
                setNotificationToastStackVisible(Boolean(notificationToastStack?.children.length));
                flushPendingNotificationToasts();
            }
        }
    }
    function setNotificationPanel(open, source) {
        if (!notificationRegion)
            return;
        notificationRegion.dataset.open = String(open);
        if (hasPopover) {
            const current = notificationRegion.matches(":popover-open");
            if (open && !current) {
                if (source && openAnchoredPopover)
                    openAnchoredPopover(notificationRegion, source);
                else
                    notificationRegion.showPopover();
            }
            else if (!open && current)
                notificationRegion.hidePopover();
        }
        syncNotificationControls();
    }
    function relativeNotificationAge(timestamp) {
        const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
        if (seconds < 10)
            return "Just now";
        if (seconds < 60)
            return relativeTimeFormatter.format(-seconds, "second");
        if (seconds < 3600)
            return relativeTimeFormatter.format(-Math.floor(seconds / 60), "minute");
        if (seconds < 86400)
            return relativeTimeFormatter.format(-Math.floor(seconds / 3600), "hour");
        if (seconds < 604800)
            return relativeTimeFormatter.format(-Math.floor(seconds / 86400), "day");
        if (seconds < 2629800)
            return relativeTimeFormatter.format(-Math.floor(seconds / 604800), "week");
        if (seconds < 31557600)
            return relativeTimeFormatter.format(-Math.floor(seconds / 2629800), "month");
        return relativeTimeFormatter.format(-Math.floor(seconds / 31557600), "year");
    }
    function elapsedNotificationDuration(timestamp) {
        const totalSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
        const days = Math.floor(totalSeconds / 86400);
        const hours = Math.floor((totalSeconds % 86400) / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        if (days)
            return days + "d " + hours + "h";
        if (hours)
            return hours + "h " + minutes + "m";
        if (minutes)
            return minutes + "m " + seconds + "s";
        return seconds + "s";
    }
    function updateNotificationAges() {
        document.querySelectorAll("[data-notification-age]").forEach((time) => {
            const timestamp = Number(time.dataset.createdAt);
            if (!timestamp)
                return;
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
        }
        else if (notificationAnnouncer) {
            notificationAnnouncer.textContent = "";
            window.requestAnimationFrame(() => { notificationAnnouncer.textContent = message; });
        }
    }
    function removeNotificationToast(id) {
        const record = notificationToasts.get(id);
        if (record && record.timer !== null)
            window.clearTimeout(record.timer);
        record?.element.remove();
        notificationToasts.delete(id);
        if (!notificationToastStack?.children.length)
            setNotificationToastStackVisible(false);
    }
    function pauseNotificationToast(id) {
        const record = notificationToasts.get(id);
        if (!record || record.persistent || record.timer === null)
            return;
        window.clearTimeout(record.timer);
        record.timer = null;
        record.remaining = Math.max(0, record.remaining - (Date.now() - record.startedAt));
        record.element.classList.add("notification-toast--paused");
        if (record.remaining <= 0)
            removeNotificationToast(id);
    }
    function resumeNotificationToast(id) {
        const record = notificationToasts.get(id);
        if (!record || record.persistent || record.timer !== null || notificationPanelIsOpen() || document.querySelector("dialog[open]"))
            return;
        if (record.remaining <= 0) {
            removeNotificationToast(id);
            return;
        }
        record.startedAt = Date.now();
        record.element.classList.remove("notification-toast--paused");
        record.timer = window.setTimeout(() => removeNotificationToast(id), record.remaining);
    }
    function pauseAllNotificationToasts() {
        for (const id of notificationToasts.keys())
            pauseNotificationToast(id);
    }
    function resumeAllNotificationToasts() {
        for (const id of notificationToasts.keys())
            resumeNotificationToast(id);
    }
    function showNotificationToast(entry, level) {
        const id = entry.dataset.notificationId || "";
        if (!id)
            return;
        removeNotificationToast(id);
        if (!notificationToastStack || notificationPanelIsOpen())
            return;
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
        }
        else {
            toast.classList.add("notification-toast--persistent");
            notificationToasts.set(id, { element: toast, duration: 0, remaining: 0, startedAt: 0, timer: null, persistent: true });
        }
        notificationToastStack.prepend(toast);
        setNotificationToastStackVisible(true);
        resumeNotificationToast(id);
    }
    function dismissNotification(entry) {
        if (!entry || !notificationList)
            return;
        const id = entry.dataset.notificationId || "";
        if (!id)
            return;
        const hadFocus = entry.contains(document.activeElement);
        const adjacent = entry.nextElementSibling || entry.previousElementSibling;
        if (entry.hasAttribute("data-notification-toast")) {
            entry.remove();
            removeNotificationToast(id);
            notificationEntryFor(id)?.remove();
        }
        else {
            entry.remove();
            removeNotificationToast(id);
        }
        syncNotificationControls();
        if (hadFocus)
            (adjacent?.querySelector("[data-notification-close]") || notificationToggle)?.focus();
    }
    function notificationEntryFor(id) {
        return Array.from(notificationList?.children || []).find((entry) => entry.dataset.notificationId === id) || null;
    }
    function syncNotificationProgress(id, source) {
        const targets = [
            ...[notificationEntryFor(id)].filter((entry) => Boolean(entry)),
            ...(Array.from(notificationToastStack?.querySelectorAll("[data-notification-toast]") || [])
                .filter((entry) => entry.dataset.notificationId === id)),
        ];
        syncNotificationProgressTargets({
            determinate: source.dataset.notificationProgressDeterminate === "true",
            value: Number(source.dataset.notificationProgressValue),
            label: source.querySelector("[data-notification-progress-label]")?.textContent?.trim() || "",
        }, targets);
    }
    function publishNotification(source, id, level, message, createdAt = Date.now()) {
        if (!notificationList) {
            source.remove();
            return false;
        }
        const signature = notificationSignature(level, message);
        if (notificationStates.get(id) === signature) {
            source.remove();
            return false;
        }
        const existing = notificationEntryFor(id);
        const hadFocus = existing?.contains(document.activeElement);
        source.dataset.notificationId = id;
        source.dataset.notificationLevel = level;
        source.removeAttribute("data-notification-source");
        source.classList.remove("notification-source");
        source.hidden = false;
        source.setAttribute("role", "listitem");
        const age = source.querySelector("[data-notification-age]");
        if (age)
            age.dataset.createdAt = String(Number(createdAt) || Date.now());
        notificationStates.set(id, signature);
        if (existing)
            existing.replaceWith(source);
        else
            notificationList.prepend(source);
        updateNotificationAges();
        syncNotificationControls();
        if (notificationPanelIsOpen())
            removeNotificationToast(id);
        else
            showNotificationToast(source, level);
        if (document.querySelector("dialog[open]"))
            source.dataset.notificationAnnouncementPending = "true";
        else
            announceNotification(message);
        if (hadFocus)
            source.querySelector("[data-notification-close]")?.focus();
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
    function notifyNotification(id, level, message, createdAt = Date.now()) {
        if (!notificationList)
            return;
        const previous = notificationEntryFor(id);
        const previousStartedAt = Number(previous?.querySelector("[data-notification-age]")?.dataset.createdAt);
        const timestamp = level === "progress" && previous?.dataset.notificationLevel === "progress" && previousStartedAt
            ? previousStartedAt
            : Number(createdAt) || Date.now();
        publishNotification(createNotificationSource(id, level, message), id, level, message, timestamp);
    }
    function finishActiveScan() {
        if (!activeScanNotificationId)
            return;
        notifyNotification(activeScanNotificationId, "success", "Folder scan complete.");
        activeScanNotificationId = null;
    }
    function processNotificationSources(root = document) {
        if (!notificationRegion || !notificationList)
            return;
        const contentRegion = root instanceof Element && root.id === "content-region"
            ? root
            : root.querySelector?.("#content-region") || (root === document ? document.getElementById("content-region") : null);
        const indexing = contentRegion?.dataset.indexing === "true";
        const progressSource = contentRegion?.querySelector("[data-scan-progress]");
        const finalScanSource = contentRegion?.querySelector('[data-notification-source][data-notification-origin="scan"]');
        if (indexing && progressSource) {
            if (!activeScanNotificationId)
                activeScanNotificationId = "scan-progress:" + crypto.randomUUID();
            progressSource.dataset.notificationId = activeScanNotificationId;
        }
        else if (activeScanNotificationId && contentRegion && !indexing) {
            const finalId = finalScanSource?.dataset.notificationId;
            if (finalScanSource && finalId && !notificationStates.has(finalId)) {
                removeNotificationToast(activeScanNotificationId);
                const progress = notificationEntryFor(activeScanNotificationId);
                if (progress) {
                    const signature = notificationStates.get(activeScanNotificationId);
                    notificationStates.delete(activeScanNotificationId);
                    progress.dataset.notificationId = finalId;
                    if (signature !== undefined)
                        notificationStates.set(finalId, signature);
                }
            }
            else {
                finishActiveScan();
            }
            activeScanNotificationId = null;
        }
        const sources = [];
        if (root instanceof HTMLElement && root.matches("[data-notification-source]"))
            sources.push(root);
        sources.push(...root.querySelectorAll("[data-notification-source]"));
        sources.forEach((source) => {
            const message = source.querySelector(".notification-message")?.textContent.trim();
            if (!message) {
                source.remove();
                return;
            }
            const level = notificationLevelFromData(source.dataset.notificationLevel);
            const id = source.dataset.notificationId || "notice:" + crypto.randomUUID();
            publishNotification(source, id, level, message, Number(source.dataset.notificationCreated) || Date.now());
            if (level === "progress" && source.hasAttribute("data-scan-progress")) {
                syncNotificationProgress(id, source);
            }
        });
        syncNotificationControls();
    }
    notificationRegion?.addEventListener("toggle", syncNotificationControls);
    notificationToastStack?.addEventListener("pointerover", (event) => {
        const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
        if (toast && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget)))
            pauseNotificationToast(toast.dataset.notificationId || "");
    });
    notificationToastStack?.addEventListener("pointerout", (event) => {
        const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
        if (toast && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget)))
            resumeNotificationToast(toast.dataset.notificationId || "");
    });
    notificationToastStack?.addEventListener("focusin", (event) => {
        const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
        if (toast)
            pauseNotificationToast(toast.dataset.notificationId || "");
    });
    notificationToastStack?.addEventListener("focusout", (event) => {
        const toast = event.target instanceof Element ? event.target.closest("[data-notification-toast]") : null;
        if (toast && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget)))
            resumeNotificationToast(toast.dataset.notificationId || "");
    });
    let notificationToggleWasOpenOnPointerDown = null;
    if (notificationToggle) {
        notificationToggle.addEventListener("pointerdown", () => {
            notificationToggleWasOpenOnPointerDown = notificationPanelIsOpen();
        }, true);
        notificationToggle.addEventListener("click", (event) => {
            event.preventDefault();
            const wasOpen = event.detail > 0 && notificationToggleWasOpenOnPointerDown !== null
                ? notificationToggleWasOpenOnPointerDown
                : notificationPanelIsOpen();
            notificationToggleWasOpenOnPointerDown = null;
            setNotificationPanel(!wasOpen, notificationToggle);
        });
    }
    document.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const closeButton = target?.closest("[data-notification-close]");
        if (closeButton)
            dismissNotification(closeButton.closest(".notification-entry"));
        if (target?.closest("[data-notification-clear-all]")) {
            const clearAllHadFocus = event.detail === 0 && document.activeElement === notificationClearAll;
            notificationList?.replaceChildren();
            for (const id of notificationToasts.keys())
                removeNotificationToast(id);
            syncNotificationControls();
            if (clearAllHadFocus)
                notificationEmpty?.focus({ preventScroll: true });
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
    window.setInterval(updateNotificationAges, 1000);
    return {
        processSources: processNotificationSources,
        updateAges: updateNotificationAges,
        syncControls: syncNotificationControls,
        pauseForDialog: pauseNotificationsForDialog,
        notify: notifyNotification,
        announce: announceNotification,
    };
}
