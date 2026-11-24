type GalleryDensity = "roomy" | "comfortable" | "compact";

function isGalleryDensity(value: string | null): value is GalleryDensity {
  return value === "roomy" || value === "comfortable" || value === "compact";
}

(() => {
  let density: GalleryDensity = "comfortable";
  try {
    const saved = localStorage.getItem("local-design-library-density");
    if (isGalleryDensity(saved)) density = saved;
  } catch (_) {}
  document.documentElement.dataset.galleryDensity = density;
})();
