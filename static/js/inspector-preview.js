export function inspectorPreviewState(image) {
    if (!image.complete)
        return "loading";
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? "available" : "failed";
}
