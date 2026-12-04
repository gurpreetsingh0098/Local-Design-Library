import React, { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import "@awesome.me/webawesome/dist/styles/webawesome.css";
import "@awesome.me/webawesome/dist/components/button/button.js";
import "@awesome.me/webawesome/dist/components/input/input.js";
import "@awesome.me/webawesome/dist/components/icon/icon.js";
import "@awesome.me/webawesome/dist/components/dropdown/dropdown.js";
import "@awesome.me/webawesome/dist/components/popover/popover.js";
import "@awesome.me/webawesome/dist/components/dialog/dialog.js";
import "@awesome.me/webawesome/dist/components/progress-bar/progress-bar.js";
import "@awesome.me/webawesome/dist/components/toast/toast.js";
import "@awesome.me/webawesome/dist/components/details/details.js";
import "@awesome.me/webawesome/dist/components/tab-group/tab-group.js";
import "@awesome.me/webawesome/dist/components/animation/animation.js";
import "./poc.css";

type WaInputHost = HTMLElement & { value: string };
type WaDialogHost = HTMLElement & { open: boolean };
type WaToastHost = HTMLElement & {
  create: (message: string, options?: { variant?: string; duration?: number }) => Promise<HTMLElement>;
};

function ReactIsland() {
  const [value, setValue] = useState("React 19 custom element");
  const [clicks, setClicks] = useState(0);
  const handleInput = (event: Event) => {
    setValue((event.currentTarget as WaInputHost).value);
  };

  return (
    <div className="poc-stack" data-testid="react-controls">
      <wa-button
        id="react-button"
        className="folio-button"
        appearance="filled"
        variant="brand"
        type="button"
        onClick={() => setClicks((current) => current + 1)}
      >
        React clicks: {clicks}
      </wa-button>
      <wa-input
        id="react-input"
        label="React island input"
        value={value}
        onInput={handleInput}
      />
      <output id="react-output" aria-live="polite">{value}</output>
    </div>
  );
}

const roots = new Map<HTMLElement, Root>();

function mountReactIslands(): void {
  for (const [element, root] of roots) {
    if (!element.isConnected) {
      root.unmount();
      roots.delete(element);
    }
  }

  document.querySelectorAll<HTMLElement>("[data-react-island]").forEach((element) => {
    if (roots.has(element)) return;
    const root = createRoot(element);
    roots.set(element, root);
    root.render(<ReactIsland />);
  });
}

function bindFixtureInteractions(): void {
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;

    if (event.target.closest("#nunjucks-button")) {
      const output = document.querySelector<HTMLOutputElement>("#nunjucks-clicks");
      if (output) output.value = String(Number(output.value || "0") + 1);
    }

    if (event.target.closest("#htmx-button")) {
      const output = document.querySelector<HTMLOutputElement>("#htmx-clicks");
      if (output) output.value = String(Number(output.value || "0") + 1);
    }

    if (event.target.closest("#dialog-open")) {
      const dialog = document.querySelector<WaDialogHost>("#poc-dialog");
      if (dialog) dialog.open = true;
    }

    if (event.target.closest("#motion-exit-trigger")) {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const exitAnimation = document.querySelector<HTMLElement>("#poc-exit-animation");
      if (exitAnimation && !reduceMotion) exitAnimation.setAttribute("play", "");
    }

    if (event.target.closest("#toast-trigger")) {
      const toast = document.querySelector<WaToastHost>("#poc-toast");
      void toast?.create("Fixture operation completed", { variant: "success", duration: 1800 }).then(() => {
        const announcer = document.querySelector<HTMLElement>("#toast-announcer");
        if (announcer) announcer.textContent = "Fixture operation completed";
      });
    }

    if (event.target.closest("#theme-toggle")) {
      const root = document.documentElement;
      const dark = root.classList.contains("wa-dark");
      root.classList.toggle("wa-dark", !dark);
      root.classList.toggle("wa-light", dark);
      const toggle = document.querySelector("#theme-toggle");
      if (toggle) toggle.textContent = dark ? "Use dark theme" : "Use light theme";
    }
  });

  const animation = document.querySelector<HTMLElement>("#poc-animation");
  const exitAnimation = document.querySelector<HTMLElement>("#poc-exit-animation");

  for (const [element, startedAttribute, finishedAttribute] of [
    [animation, "data-started", "data-finished"],
    [exitAnimation, "data-started", "data-finished"],
  ] as const) {
    element?.addEventListener("wa-start", () => element.setAttribute(startedAttribute, ""));
    element?.addEventListener("wa-finish", () => element.setAttribute(finishedAttribute, ""));
  }
  if (animation) {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) animation.removeAttribute("play");
    else animation.setAttribute("play", "");
  }
}

bindFixtureInteractions();
mountReactIslands();
document.addEventListener("htmx:afterSwap", mountReactIslands);
document.addEventListener("htmx:historyRestore", mountReactIslands);
