"use strict";

  const STORAGE_KEY = "folio.grayscale-preview.v1";
  const EDITABLE_TARGETS = "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']";

  function isEditableTarget(target: unknown): boolean {
    return Boolean(target && typeof (target as { closest?: (selector: string) => unknown }).closest === "function"
      && (target as { closest: (selector: string) => unknown }).closest(EDITABLE_TARGETS));
  }

  function shouldStartQuickView(event: { key: string; repeat: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; target: unknown }): boolean {
    return Boolean(
      event &&
      typeof event.key === "string" &&
      event.key.toLowerCase() === "g" &&
      !event.repeat &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !isEditableTarget(event.target)
    );
  }

  function init(): void {
    const buttonElement = document.querySelector<HTMLButtonElement>("[data-grayscale-toggle]");
    if (!buttonElement) return;
    const button: HTMLButtonElement = buttonElement;

    let enabled = false;
    let quickViewActive = false;

    try {
      enabled = window.localStorage.getItem(STORAGE_KEY) === "true";
    } catch (_) {}

    function render() {
      const active = enabled || quickViewActive;
      document.documentElement.dataset.grayscalePreview = String(active);
      button.setAttribute("aria-pressed", String(enabled));
      button.title = quickViewActive
        ? "Quick grayscale preview active · Release G to restore"
        : "Toggle grayscale · Hold G for quick preview";
    }

    function setQuickView(active: boolean): void {
      if (quickViewActive === active) return;
      quickViewActive = active;
      render();
    }

    button.addEventListener("click", () => {
      enabled = !enabled;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(enabled));
      } catch (_) {}
      render();
    });

    document.addEventListener("keydown", (event) => {
      if (!shouldStartQuickView(event)) return;
      setQuickView(true);
    });

    document.addEventListener("keyup", (event) => {
      if (typeof event.key === "string" && event.key.toLowerCase() === "g") {
        setQuickView(false);
      }
    });

    window.addEventListener("blur", () => setQuickView(false));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) setQuickView(false);
    });

    render();
  }

  export { isEditableTarget, shouldStartQuickView };
if (typeof document !== "undefined") init();
