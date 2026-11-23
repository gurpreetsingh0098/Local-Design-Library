import { createRoot, type Root } from "react-dom/client";
import type { ComponentType } from "react";
import { CategoryFilter } from "./components/category-filter.tsx";
import { DensityControl } from "./components/density-control.tsx";
import { SearchSubmit } from "./components/search-submit.tsx";
import "./index.css";

const mounted = new Map<HTMLElement, Root>();
const widgets: Record<string, ComponentType> = {
  "category-filter": CategoryFilter,
  "density-control": DensityControl,
  "search-submit": SearchSubmit,
};

function mountWidgets() {
  for (const [element, root] of mounted) {
    if (!element.isConnected) {
      root.unmount();
      mounted.delete(element);
    }
  }

  document.querySelectorAll<HTMLElement>("[data-shadcn-widget]").forEach((element) => {
    if (mounted.has(element)) return;
    const Component = widgets[element.dataset.shadcnWidget ?? ""];
    if (!Component) return;
    const root = createRoot(element);
    mounted.set(element, root);
    root.render(<Component />);
  });
}

document.addEventListener("htmx:afterSwap", mountWidgets);
document.addEventListener("htmx:historyRestore", mountWidgets);
mountWidgets();