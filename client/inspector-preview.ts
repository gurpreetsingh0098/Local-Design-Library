export type InspectorPreviewState = "loading" | "available" | "failed";

export function inspectorPreviewState(
  image: Pick<HTMLImageElement, "complete" | "naturalWidth" | "naturalHeight">,
): InspectorPreviewState {
  if (!image.complete) return "loading";
  return image.naturalWidth > 0 && image.naturalHeight > 0 ? "available" : "failed";
}
