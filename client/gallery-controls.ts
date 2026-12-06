(() => {
  "use strict";

  const COLOR_STORAGE_KEY = "folio.gallery.custom-colour-swatches.v1";
  const MAX_SELECTED_COLORS = 5;
  const MAX_CUSTOM_SWATCHES = 24;
  const COLOR_PATTERN = /^#?([0-9a-f]{6})$/i;
  const SVG_NS = "http://www.w3.org/2000/svg";

  function isSvgPreviewElement(element: Element): element is SVGSVGElement {
    return element.namespaceURI === SVG_NS && element.localName === "svg";
  }

  function isSvgRectElement(element: Element): element is SVGRectElement {
    return element.namespaceURI === SVG_NS && element.localName === "rect";
  }

  function normalizeColor(value: unknown): string {
    const match = String(value || "").trim().match(COLOR_PATTERN);
    return match ? "#" + match[1].toUpperCase() : "";
  }

  function createColorSvg(value: unknown, className: string, viewBox = "0 0 26 26"): SVGSVGElement | null {
    const color = normalizeColor(value);
    if (!color) return null;
    const svg = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    if (className) svg.setAttribute("class", className);
    const [width, height] = viewBox.split(" ").slice(2).map(Number);
    const rect = document.createElementNS(SVG_NS, "rect") as SVGRectElement;
    rect.setAttribute("x", "0.5");
    rect.setAttribute("y", "0.5");
    rect.setAttribute("width", String(Math.max(0, width - 1)));
    rect.setAttribute("height", String(Math.max(0, height - 1)));
    rect.setAttribute("rx", width <= 14 ? "2" : "3");
    rect.setAttribute("fill", color);
    svg.append(rect);
    return svg;
  }

  function loadCustomColors(): string[] {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(COLOR_STORAGE_KEY) || "[]");
      if (!Array.isArray(saved)) return [];
      const colors = (saved as unknown[])
        .map(normalizeColor)
        .filter((color): color is string => color.length > 0);
      return Array.from(new Set(colors)).slice(0, MAX_CUSTOM_SWATCHES);
    } catch {
      return [];
    }
  }

  function saveCustomColors(colors: string[], status: HTMLElement | null): boolean {
    try {
      window.localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify(colors));
      return true;
    } catch {
      if (status) status.textContent = "This browser could not save custom swatches.";
      return false;
    }
  }

  function getSelectedColors(selection: HTMLElement): string[] {
    return Array.from(selection.querySelectorAll<HTMLInputElement>("[data-gallery-selected-color]"))
      .map((input) => normalizeColor(input.value))
      .filter(Boolean);
  }

  function initColorPicker(picker: HTMLElement): void {
    if (!(picker instanceof HTMLElement) || picker.dataset.colorControlsReady === "true") return;

    const selection = picker.querySelector<HTMLElement>("[data-gallery-color-selection]");
    const selectedList = picker.querySelector<HTMLElement>("[data-gallery-selected-swatches]");
    const selectedCount = picker.querySelector<HTMLElement>("[data-gallery-color-count]");
    const customGroup = picker.querySelector<HTMLElement>("[data-gallery-custom-swatch-group]");
    const customSwatches = picker.querySelector<HTMLElement>("[data-gallery-custom-swatches]");
    const nativeInput = picker.querySelector<HTMLInputElement>("[data-gallery-color-native]");
    const hexInput = picker.querySelector<HTMLInputElement>("[data-gallery-color-hex]");
    const previewCandidate = picker.querySelector("[data-gallery-color-preview]");
    const preview = previewCandidate && isSvgPreviewElement(previewCandidate) ? previewCandidate : null;
    const clearButton = picker.querySelector<HTMLButtonElement>("[data-gallery-color-clear]");
    const addButton = picker.querySelector<HTMLButtonElement>("[data-gallery-color-add]");
    const status = picker.querySelector<HTMLElement>("[data-gallery-color-status]");
    const toleranceInput = picker.querySelector<HTMLInputElement>("[data-gallery-color-tolerance]");
    const toleranceOutput = picker.querySelector<HTMLOutputElement>("[data-gallery-color-tolerance-value]");

    if (!selection || !selectedList || !customGroup || !customSwatches ||
        !nativeInput || !hexInput || !preview || !clearButton || !addButton) return;
    picker.dataset.colorControlsReady = "true";

    const announce = (message: string): void => {
      if (status) status.textContent = message;
    };
    const selectedInputs = (): HTMLInputElement[] => Array.from(selection.querySelectorAll<HTMLInputElement>("[data-gallery-selected-color]"));

    const updatePreview = (value: unknown): void => {
      const color = normalizeColor(value) || "#808080";
      const rectCandidate = preview.querySelector("rect");
      const rect = rectCandidate && isSvgRectElement(rectCandidate) ? rectCandidate : null;
      if (!rect) {
        const svg = createColorSvg(color, "gallery-color-preview-fill");
        if (svg) preview.replaceChildren(svg);
        return;
      }
      rect.setAttribute("fill", color);
    };

    const renderSelectedColors = (): void => {
      const colors = getSelectedColors(selection);
      const selected = new Set(colors);
      picker.querySelectorAll<HTMLElement>("[data-gallery-color-swatch]").forEach((button) => {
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

    const toggleSelectedColor = (value: unknown): void => {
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

    const renderCustomSwatches = (): void => {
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

    const updateAddButton = (): void => {
      const color = normalizeColor(hexInput.value);
      const alreadySaved = color && loadCustomColors().includes(color);
      addButton.disabled = !color || Boolean(alreadySaved);
    };

    const syncFromHex = (normalize = false): void => {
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

    const syncFromNativePicker = (): void => {
      const color = normalizeColor(nativeInput.value) || "#808080";
      hexInput.value = color;
      hexInput.removeAttribute("aria-invalid");
      updatePreview(color);
      updateAddButton();
    };

    const resetEditor = (focus = false): void => {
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
      const updateTolerance = (): void => {
        toleranceOutput.value = toleranceInput.value;
        toleranceOutput.textContent = toleranceInput.value;
      };
      toleranceInput.addEventListener("input", updateTolerance);
      toleranceInput.addEventListener("change", updateTolerance);
      updateTolerance();
    }

    picker.addEventListener("click", (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const removeSelected = target.closest<HTMLElement>("[data-gallery-remove-selected-color]");
      if (removeSelected && picker.contains(removeSelected)) {
        const color = normalizeColor(removeSelected.dataset.galleryRemoveSelectedColor);
        selectedInputs().filter((input) => normalizeColor(input.value) === color).forEach((input) => input.remove());
        renderSelectedColors();
        announce("");
        return;
      }

      const removeCustom = target.closest<HTMLElement>("[data-gallery-remove-custom-swatch]");
      if (removeCustom && picker.contains(removeCustom)) {
        const color = normalizeColor(removeCustom.dataset.galleryRemoveCustomSwatch);
        const remaining = loadCustomColors().filter((value) => value !== color);
        if (!saveCustomColors(remaining, status)) return;
        renderCustomSwatches();
        announce("Removed " + color + " from Your swatches.");
        return;
      }

      const swatch = target.closest<HTMLElement>("[data-gallery-color-swatch]");
      if (swatch && picker.contains(swatch)) {
        toggleSelectedColor(swatch.dataset.galleryColorSwatch);
        return;
      }

      const clear = target.closest<HTMLElement>("[data-gallery-color-clear]");
      if (clear && picker.contains(clear)) {
        resetEditor(true);
        announce("");
        return;
      }

      const add = target.closest<HTMLElement>("[data-gallery-color-add]");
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

    // The gallery colour editor lives inside the outer Filters disclosure.
    // Do not bind its input focus to that disclosure: opening Filters must not
    // move focus or summon the mobile keyboard before the user chooses Colour.
    // Expanding the panel is not a request to start editing a colour value.
    // The HEX field remains in normal tab order and focuses only on explicit user action.

    renderSelectedColors();
    renderCustomSwatches();
    syncFromHex(true);
    if (!hexInput.value.trim()) updatePreview("#808080");
  }

  function initColorPickers(root: Document | Element = document): void {
    if (root instanceof HTMLElement && root.matches("[data-gallery-color-picker]")) initColorPicker(root);
    root.querySelectorAll?.<HTMLElement>("[data-gallery-color-picker]").forEach(initColorPicker);
  }

  function init(): void {
    // Remove the legacy saved-filter value once; filters now live only in the
    // current gallery markup and are never restored after a full page load.
    try { window.localStorage.removeItem("folio.gallery.last-gallery-state.v1"); } catch {}
    initColorPickers(document);
    document.addEventListener("htmx:afterSwap", () => {
      initColorPickers(document);
      window.requestAnimationFrame(() => initColorPickers(document));
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();

export {};
