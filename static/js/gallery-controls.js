(() => {
  "use strict";

  const COLOR_STORAGE_KEY = "folio.gallery.custom-colour-swatches.v1";
  const GALLERY_STATE_KEY = "folio.gallery.last-gallery-state.v1";
  const CLEARED_STATE = "__cleared__";
  const MAX_SELECTED_COLORS = 5;
  const MAX_CUSTOM_SWATCHES = 24;
  const COLOR_PATTERN = /^#?([0-9a-f]{6})$/i;
  const FILTER_KEYS = [
    "orientation", "ratio_preset", "ratio_min", "ratio_max",
    "min_width", "max_width", "min_height", "max_height",
    "file_type", "format", "min_size_mb", "max_size_mb",
    "modified_from", "modified_to", "source_id", "color",
    "color_match", "color_tolerance",
  ];
  const PERSISTED_KEYS = ["q", "category", "sort", ...FILTER_KEYS];
  const SVG_NS = "http://www.w3.org/2000/svg";

  function normalizeColor(value) {
    const match = String(value || "").trim().match(COLOR_PATTERN);
    return match ? "#" + match[1].toUpperCase() : "";
  }

  function createColorSvg(value, className, viewBox = "0 0 26 26") {
    const color = normalizeColor(value);
    if (!color) return null;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    if (className) svg.setAttribute("class", className);
    const [width, height] = viewBox.split(" ").slice(2).map(Number);
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", "0.5");
    rect.setAttribute("y", "0.5");
    rect.setAttribute("width", String(Math.max(0, width - 1)));
    rect.setAttribute("height", String(Math.max(0, height - 1)));
    rect.setAttribute("rx", width <= 14 ? "2" : "3");
    rect.setAttribute("fill", color);
    svg.append(rect);
    return svg;
  }

  function loadCustomColors() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(COLOR_STORAGE_KEY) || "[]");
      return Array.isArray(saved)
        ? Array.from(new Set(saved.map(normalizeColor).filter(Boolean))).slice(0, MAX_CUSTOM_SWATCHES)
        : [];
    } catch {
      return [];
    }
  }

  function saveCustomColors(colors, status) {
    try {
      window.localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify(colors));
      return true;
    } catch {
      if (status) status.textContent = "This browser could not save custom swatches.";
      return false;
    }
  }

  function getSelectedColors(selection) {
    return Array.from(selection.querySelectorAll("[data-gallery-selected-color]"))
      .map((input) => normalizeColor(input.value))
      .filter(Boolean);
  }

  function initColorPicker(picker) {
    if (!(picker instanceof HTMLElement) || picker.dataset.colorControlsReady === "true") return;

    const selection = picker.querySelector("[data-gallery-color-selection]");
    const selectedList = picker.querySelector("[data-gallery-selected-swatches]");
    const selectedCount = picker.querySelector("[data-gallery-color-count]");
    const customGroup = picker.querySelector("[data-gallery-custom-swatch-group]");
    const customSwatches = picker.querySelector("[data-gallery-custom-swatches]");
    const nativeInput = picker.querySelector("[data-gallery-color-native]");
    const hexInput = picker.querySelector("[data-gallery-color-hex]");
    const preview = picker.querySelector("[data-gallery-color-preview]");
    const clearButton = picker.querySelector("[data-gallery-color-clear]");
    const addButton = picker.querySelector("[data-gallery-color-add]");
    const status = picker.querySelector("[data-gallery-color-status]");
    const toleranceInput = picker.querySelector("[data-gallery-color-tolerance]");
    const toleranceOutput = picker.querySelector("[data-gallery-color-tolerance-value]");

    if (!selection || !selectedList || !customGroup || !customSwatches ||
        !nativeInput || !hexInput || !preview || !clearButton || !addButton) return;
    picker.dataset.colorControlsReady = "true";

    const announce = (message) => {
      if (status) status.textContent = message;
    };
    const selectedInputs = () => Array.from(selection.querySelectorAll("[data-gallery-selected-color]"));

    const updatePreview = (value) => {
      const color = normalizeColor(value) || "#808080";
      let rect = preview.querySelector("rect");
      if (!rect) {
        const svg = createColorSvg(color, "gallery-color-preview-fill");
        if (svg) preview.replaceChildren(svg);
        return;
      }
      rect.setAttribute("fill", color);
    };

    const renderSelectedColors = () => {
      const colors = getSelectedColors(selection);
      const selected = new Set(colors);
      picker.querySelectorAll("[data-gallery-color-swatch]").forEach((button) => {
        const value = normalizeColor(button.dataset.galleryColorSwatch);
        button.setAttribute("aria-pressed", String(selected.has(value)));
      });
      selectedList.replaceChildren();
      selectedList.hidden = colors.length === 0;
      colors.forEach((color) => {
        const item = document.createElement("span");
        item.className = "gallery-color-selected-item";
        const swatch = createColorSvg(color, "gallery-color-selected-swatch", "0 0 30 24");
        if (swatch) item.append(swatch);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "gallery-color-selected-remove";
        remove.dataset.galleryRemoveSelectedColor = color;
        remove.setAttribute("aria-label", "Remove selected colour " + color);
        remove.title = "Remove " + color;
        remove.textContent = "×";
        item.append(remove);
        selectedList.append(item);
      });
      if (selectedCount) selectedCount.textContent = String(colors.length);
    };

    const toggleSelectedColor = (value) => {
      const color = normalizeColor(value);
      if (!color) return;
      const existing = selectedInputs().find((input) => normalizeColor(input.value) === color);
      if (existing) {
        existing.remove();
        renderSelectedColors();
        announce("");
        return;
      }
      if (selectedInputs().length >= MAX_SELECTED_COLORS) {
        announce("You can select up to five colours.");
        return;
      }
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "color";
      input.value = color;
      input.dataset.gallerySelectedColor = "";
      selection.append(input);
      renderSelectedColors();
      announce("");
    };

    const renderCustomSwatches = () => {
      const colors = loadCustomColors();
      customSwatches.replaceChildren();
      customGroup.hidden = colors.length === 0;
      colors.forEach((color) => {
        const item = document.createElement("span");
        item.className = "gallery-color-custom-item";
        const swatch = document.createElement("button");
        swatch.type = "button";
        swatch.className = "gallery-color-swatch";
        swatch.dataset.galleryColorSwatch = color;
        swatch.setAttribute("aria-label", "Select custom colour " + color);
        swatch.title = "Select " + color;
        swatch.setAttribute("aria-pressed", "false");
        const fill = createColorSvg(color, "gallery-color-swatch-fill");
        if (fill) swatch.append(fill);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "gallery-color-custom-remove";
        remove.dataset.galleryRemoveCustomSwatch = color;
        remove.setAttribute("aria-label", "Remove custom swatch " + color);
        remove.title = "Remove swatch";
        remove.textContent = "×";
        item.append(swatch, remove);
        customSwatches.append(item);
      });
      renderSelectedColors();
    };

    const updateAddButton = () => {
      const color = normalizeColor(hexInput.value);
      const alreadySaved = color && loadCustomColors().includes(color);
      addButton.disabled = !color || Boolean(alreadySaved);
    };

    const syncFromHex = (normalize = false) => {
      const raw = hexInput.value.trim();
      const color = normalizeColor(raw);
      if (!raw) {
        hexInput.removeAttribute("aria-invalid");
        nativeInput.value = "#808080";
        updatePreview("#808080");
        updateAddButton();
        return;
      }
      if (!color) {
        hexInput.setAttribute("aria-invalid", "true");
        updateAddButton();
        return;
      }
      hexInput.removeAttribute("aria-invalid");
      if (normalize) hexInput.value = color;
      nativeInput.value = color;
      updatePreview(color);
      updateAddButton();
    };

    const syncFromNativePicker = () => {
      const color = normalizeColor(nativeInput.value) || "#808080";
      hexInput.value = color;
      hexInput.removeAttribute("aria-invalid");
      updatePreview(color);
      updateAddButton();
    };

    const resetEditor = (focus = false) => {
      hexInput.value = "";
      hexInput.removeAttribute("aria-invalid");
      nativeInput.value = "#808080";
      updatePreview("#808080");
      updateAddButton();
      if (focus) hexInput.focus();
    };

    hexInput.addEventListener("input", () => syncFromHex(false));
    hexInput.addEventListener("change", () => syncFromHex(true));
    nativeInput.addEventListener("input", syncFromNativePicker);
    nativeInput.addEventListener("change", syncFromNativePicker);

    if (toleranceInput && toleranceOutput) {
      const updateTolerance = () => {
        toleranceOutput.value = toleranceInput.value;
        toleranceOutput.textContent = toleranceInput.value;
      };
      toleranceInput.addEventListener("input", updateTolerance);
      toleranceInput.addEventListener("change", updateTolerance);
      updateTolerance();
    }

    picker.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const removeSelected = target.closest("[data-gallery-remove-selected-color]");
      if (removeSelected && picker.contains(removeSelected)) {
        const color = normalizeColor(removeSelected.dataset.galleryRemoveSelectedColor);
        selectedInputs().filter((input) => normalizeColor(input.value) === color).forEach((input) => input.remove());
        renderSelectedColors();
        announce("");
        return;
      }

      const removeCustom = target.closest("[data-gallery-remove-custom-swatch]");
      if (removeCustom && picker.contains(removeCustom)) {
        const color = normalizeColor(removeCustom.dataset.galleryRemoveCustomSwatch);
        const remaining = loadCustomColors().filter((value) => value !== color);
        if (!saveCustomColors(remaining, status)) return;
        renderCustomSwatches();
        announce("Removed " + color + " from Your swatches.");
        return;
      }

      const swatch = target.closest("[data-gallery-color-swatch]");
      if (swatch && picker.contains(swatch)) {
        toggleSelectedColor(swatch.dataset.galleryColorSwatch);
        return;
      }

      const clear = target.closest("[data-gallery-color-clear]");
      if (clear && picker.contains(clear)) {
        resetEditor(true);
        announce("");
        return;
      }

      const add = target.closest("[data-gallery-color-add]");
      if (add && picker.contains(add)) {
        const color = normalizeColor(hexInput.value);
        if (!color) {
          hexInput.setAttribute("aria-invalid", "true");
          hexInput.focus();
          announce("Enter a valid six-digit HEX colour.");
          return;
        }
        const colors = loadCustomColors();
        if (colors.includes(color)) {
          updateAddButton();
          announce(color + " is already in Your swatches.");
          return;
        }
        if (colors.length >= MAX_CUSTOM_SWATCHES) {
          announce("Your swatches are full. Remove one before adding another.");
          return;
        }
        colors.push(color);
        if (!saveCustomColors(colors, status)) return;
        renderCustomSwatches();
        resetEditor(true);
        announce("Added " + color + " to Your swatches.");
      }
    });

    const disclosure = picker.closest("details");
    if (disclosure && disclosure.dataset.colorFocusReady !== "true") {
      disclosure.dataset.colorFocusReady = "true";
      disclosure.addEventListener("toggle", () => {
        if (disclosure.open) window.requestAnimationFrame(() => hexInput.focus({ preventScroll: true }));
      });
    }

    renderSelectedColors();
    renderCustomSwatches();
    syncFromHex(true);
    if (!hexInput.value.trim()) updatePreview("#808080");
  }

  function initColorPickers(root = document) {
    if (root.matches?.("[data-gallery-color-picker]")) initColorPicker(root);
    root.querySelectorAll?.("[data-gallery-color-picker]").forEach(initColorPicker);
  }

  function readStoredGalleryState() {
    try {
      const value = window.localStorage.getItem(GALLERY_STATE_KEY);
      return value && value !== CLEARED_STATE ? value : "";
    } catch {
      return "";
    }
  }

  function writeStoredGalleryState(value) {
    try {
      window.localStorage.setItem(GALLERY_STATE_KEY, value || CLEARED_STATE);
    } catch {}
  }

  function isGalleryPath(pathname = window.location.pathname) {
    return pathname === "/" || pathname === "/gallery";
  }

  function serializeGalleryLocation(url = new URL(window.location.href)) {
    const params = new URLSearchParams();
    for (const key of PERSISTED_KEYS) {
      url.searchParams.getAll(key).forEach((value) => {
        if (value !== "") params.append(key, value);
      });
    }
    return params.toString();
  }

  function rememberGalleryLocation() {
    if (!isGalleryPath()) return;
    const url = new URL(window.location.href);
    if (url.search) writeStoredGalleryState(serializeGalleryLocation(url));
  }

  function restoreGalleryLocation() {
    if (!isGalleryPath() || window.location.search) return;
    const saved = readStoredGalleryState();
    if (saved) {
      window.location.replace(window.location.pathname + "?" + saved + window.location.hash);
      return true;
    }
    return false;
  }

  function clearRememberedGalleryState(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("[data-clear-gallery-state]")) writeStoredGalleryState(CLEARED_STATE);
  }

  function applyStoredFiltersToOtherPageNavigation() {
    if (isGalleryPath()) return;
    const saved = readStoredGalleryState();
    if (!saved) return;
    const savedParams = new URLSearchParams(saved);
    const filterAndSortKeys = ["category", "sort", ...FILTER_KEYS];

    const searchForm = document.querySelector(".search-form");
    if (searchForm) {
      const categoryControl = searchForm.querySelector("#search-category");
      const sortControl = searchForm.querySelector("#search-sort");
      if (categoryControl && savedParams.has("category")) {
        categoryControl.value = savedParams.get("category");
      }
      if (sortControl && savedParams.has("sort")) {
        sortControl.value = savedParams.get("sort");
      }
      searchForm.querySelectorAll("[data-persisted-gallery-state]").forEach((input) => input.remove());
      for (const key of FILTER_KEYS) {
        savedParams.getAll(key).forEach((value) => {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = key;
          input.value = value;
          input.dataset.persistedGalleryState = "true";
          searchForm.append(input);
        });
      }
    }

    document.querySelectorAll(".category-link").forEach((link) => {
      const full = new URL(link.href, window.location.origin);
      const partial = new URL("/gallery", window.location.origin);
      const nextCategory = full.searchParams.get("category") || "";
      for (const key of filterAndSortKeys) {
        full.searchParams.delete(key);
        partial.searchParams.delete(key);
        savedParams.getAll(key).forEach((value) => {
          if (key !== "category" || !nextCategory) {
            full.searchParams.append(key, value);
            partial.searchParams.append(key, value);
          }
        });
      }
      if (nextCategory) {
        full.searchParams.set("category", nextCategory);
        partial.searchParams.set("category", nextCategory);
      }
      link.href = full.pathname + full.search;
      link.setAttribute("hx-get", partial.pathname + partial.search);
      link.setAttribute("hx-push-url", full.pathname + full.search);
    });
  }

  function init() {
    if (restoreGalleryLocation()) return;
    initColorPickers(document);
    applyStoredFiltersToOtherPageNavigation();

    document.addEventListener("click", clearRememberedGalleryState, true);
    // Category links replace #content-region with outerHTML. HTMX may expose
    // the removed target in event.detail.target, so initialize against the live
    // document to bind the newly inserted colour controls every time.
    document.addEventListener("htmx:afterSwap", () => {
      initColorPickers(document);
      window.requestAnimationFrame(() => {
        initColorPickers(document);
        rememberGalleryLocation();
        applyStoredFiltersToOtherPageNavigation();
      });
    });
    document.body?.addEventListener("htmx:pushedIntoHistory", () => {
      window.requestAnimationFrame(rememberGalleryLocation);
    });
    document.body?.addEventListener("htmx:historyRestore", () => {
      initColorPickers(document);
      rememberGalleryLocation();
      applyStoredFiltersToOtherPageNavigation();
    });
    window.addEventListener("popstate", () => {
      window.requestAnimationFrame(() => {
        rememberGalleryLocation();
        applyStoredFiltersToOtherPageNavigation();
      });
    });
    window.addEventListener("pagehide", rememberGalleryLocation);
    rememberGalleryLocation();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
