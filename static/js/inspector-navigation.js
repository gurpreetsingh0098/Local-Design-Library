export function inspectorNavigationDirection(key, modifiers = {}) {
    if (modifiers.altKey ||
        modifiers.ctrlKey ||
        modifiers.metaKey ||
        modifiers.shiftKey ||
        modifiers.isComposing ||
        modifiers.defaultPrevented ||
        modifiers.repeat) {
        return null;
    }
    if (key === "ArrowLeft")
        return "previous";
    if (key === "ArrowRight")
        return "next";
    return null;
}
