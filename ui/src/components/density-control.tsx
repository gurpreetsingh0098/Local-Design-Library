import { useEffect, useState, type ReactElement } from "react";
import type { GalleryDensity } from "../../../types/domain";
import { Button } from "./ui/button";

const STORAGE_KEY = "local-design-library-density";
const DENSITIES = [
  { value: "roomy", label: "Roomy", description: "Larger images" },
  { value: "comfortable", label: "Balanced", description: "Balanced image size" },
  { value: "compact", label: "Compact", description: "Show more images" },
] as const;
const ICON_TILES = {
  roomy: [[1, 1, 8, 18], [11, 1, 8, 18]],
  comfortable: [[1, 1, 8, 8], [11, 1, 8, 8], [1, 11, 8, 8], [11, 11, 8, 8]],
  compact: [[1, 1, 5, 5], [8, 1, 5, 5], [15, 1, 5, 5], [1, 8, 5, 5], [8, 8, 5, 5], [15, 8, 5, 5], [1, 15, 5, 5], [8, 15, 5, 5], [15, 15, 5, 5]],
};

interface DensityIconProps { value: GalleryDensity }

function DensityIcon({ value }: DensityIconProps): ReactElement {
  return (
    <svg className="density-icon" viewBox="0 0 21 21" fill="currentColor" aria-hidden="true">
      {ICON_TILES[value].map(([x, y, width, height]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={width} height={height} rx="1.5" />
      ))}
    </svg>
  );
}

function isGalleryDensity(value: string | null): value is GalleryDensity {
  return value === "roomy" || value === "comfortable" || value === "compact";
}

function readDensity(): GalleryDensity {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isGalleryDensity(saved)) return saved;
  } catch {}
  return "comfortable";
}

export function DensityControl(): ReactElement {
  const [density, setDensity] = useState<GalleryDensity>(readDensity);

  useEffect(() => {
    const toolbar = document.querySelector<HTMLElement>(".gallery-density[role=toolbar]");
    if (!toolbar || "focusGroup" in HTMLElement.prototype) return;
    const controls = Array.from(toolbar.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    if (!controls.length) return;
    let activeIndex = 0;
    const setActive = (index: number): void => {
      activeIndex = index;
      controls.forEach((control, itemIndex) => { control.tabIndex = itemIndex === activeIndex ? 0 : -1; });
    };
    const onFocusIn = (event: FocusEvent): void => {
      if (!(event.target instanceof HTMLButtonElement)) return;
      const index = controls.indexOf(event.target);
      if (index !== -1) setActive(index);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      let nextIndex: number;
      if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = controls.length - 1;
      else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const direction = getComputedStyle(toolbar).direction === "rtl" ? -1 : 1;
        nextIndex = (activeIndex + (event.key === "ArrowRight" ? direction : -direction) + controls.length) % controls.length;
      } else return;
      event.preventDefault();
      controls[nextIndex].focus();
    };
    setActive(0);
    toolbar.addEventListener("focusin", onFocusIn);
    toolbar.addEventListener("keydown", onKeyDown);
    return () => {
      toolbar.removeEventListener("focusin", onFocusIn);
      toolbar.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    const grid = document.querySelector<HTMLElement>("#gallery-grid, [data-project-image-grid]");
    if (grid) grid.dataset.density = density;
    try {
      localStorage.setItem(STORAGE_KEY, density);
    } catch {}
  }, [density]);

  return (
    <div
      className="gallery-density"
      role="toolbar"
      focusgroup="toolbar wrap"
      aria-label="Image density"
      data-selected-index={DENSITIES.findIndex((item) => item.value === density)}
    >
      <span className="density-selection-indicator" aria-hidden="true" />
      {DENSITIES.map(({ value, label, description }) => (
        <Button
          aria-label={`${label}: ${description}`}
          aria-pressed={density === value}
          className="density-button"
          key={value}
          onClick={() => setDensity(value)}
          size="sm"
          title={`${label}: ${description}`}
          variant="ghost"
        >
          <DensityIcon value={value} />
          <span className="density-label">{label}</span>
        </Button>
      ))}
    </div>
  );
}