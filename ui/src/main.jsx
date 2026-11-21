import { createRoot } from "react-dom/client";
import { CategoryFilter } from "./components/category-filter.jsx";
import { DensityControl } from "./components/density-control.jsx";
import { SearchSubmit } from "./components/search-submit.jsx";
import "./index.css";

const mounted = new Map();
const widgets = {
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

  document.querySelectorAll("[data-shadcn-widget]").forEach((element) => {
    if (mounted.has(element)) return;
    const Component = widgets[element.dataset.shadcnWidget];
    if (!Component) return;
    const root = createRoot(element);
    mounted.set(element, root);
    root.render(<Component />);
  });
}

document.addEventListener("htmx:afterSwap", mountWidgets);
document.addEventListener("htmx:historyRestore", mountWidgets);
mountWidgets();