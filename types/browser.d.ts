import type { InspectorGeometry } from "./domain.ts";

declare global {
  interface Window {
    FolioInspectorGeometry?: InspectorGeometry;
  }
}

export {};
