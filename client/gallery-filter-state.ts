export const galleryFilterParameterNames = [
  "orientation", "ratio_preset", "ratio_min", "ratio_max",
  "min_width", "max_width", "min_height", "max_height",
  "file_type", "format", "min_size_mb", "max_size_mb",
  "modified_from", "modified_to", "source_id", "color", "color_match", "color_tolerance",
] as const;

const galleryFilterParameterSet = new Set<string>(galleryFilterParameterNames);

export function galleryFilterParamsFromFormData(formData: FormData | null): URLSearchParams {
  const params = new URLSearchParams();
  formData?.forEach((value, name) => {
    const text = String(value);
    if (galleryFilterParameterSet.has(name) && text !== "") params.append(name, text);
  });
  return params;
}

export function appendGalleryFilterParams(target: URLSearchParams, filters: URLSearchParams): void {
  for (const name of galleryFilterParameterNames) {
    filters.getAll(name).forEach((value) => target.append(name, value));
  }
}

export function cleanGalleryLocation(location: URL): string {
  const target = new URL(location.href);
  galleryFilterParameterNames.forEach((name) => target.searchParams.delete(name));
  return target.pathname + target.search + target.hash;
}
