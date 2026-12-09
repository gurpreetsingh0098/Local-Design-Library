import "@awesome.me/webawesome/dist/styles/webawesome.css";
import "@awesome.me/webawesome/dist/components/button/button.js";
import { createRoot, type Root } from "react-dom/client";
import type { ComponentType } from "react";
import { CategoryFilter } from "./components/category-filter";
import { DensityControl } from "./components/density-control";
import { SearchSubmit } from "./components/search-submit";
import "./index.css";

const mounted = new Map<HTMLElement, Root>();
type WidgetComponent = ComponentType<Record<string, never>>;

const widgets: Record<string, WidgetComponent> = {
  "category-filter": CategoryFilter,
  "density-control": DensityControl,
  "search-submit": SearchSubmit,
};

function mountWidgets(): void {
  for (const [element, root] of mounted) {
    if (!element.isConnected) {
      root.unmount();
      mounted.delete(element);
    }
  }

  document.querySelectorAll<HTMLElement>("[data-shadcn-widget]").forEach((element) => {
    if (mounted.has(element)) return;
    const widgetName = element.dataset.shadcnWidget;
    if (!widgetName) return;
    const Component = widgets[widgetName];
    if (!Component) return;
    const root = createRoot(element);
    mounted.set(element, root);
    root.render(<Component />);
  });
}

document.addEventListener("htmx:afterSwap", mountWidgets);
document.addEventListener("htmx:historyRestore", mountWidgets);
mountWidgets();