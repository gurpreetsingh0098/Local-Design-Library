export type InspectorNavigationDirection = "previous" | "next";

export interface InspectorNavigationModifiers {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

export function inspectorNavigationDirection(
  key: string,
  modifiers: InspectorNavigationModifiers = {},
): InspectorNavigationDirection | null {
  if (
    modifiers.altKey ||
    modifiers.ctrlKey ||
    modifiers.metaKey ||
    modifiers.shiftKey ||
    modifiers.isComposing ||
    modifiers.defaultPrevented
  ) {
    return null;
  }

  if (key === "ArrowLeft") return "previous";
  if (key === "ArrowRight") return "next";
  return null;
}
