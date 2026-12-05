export type GalleryPaginationItem =
  | { kind: "page"; page: number; current: boolean }
  | { kind: "ellipsis"; key: string };

export function buildGalleryPaginationItems(currentPage: number, pageCount: number): GalleryPaginationItem[] {
  const count = Number.isFinite(pageCount) ? Math.max(0, Math.trunc(pageCount)) : 0;
  if (count <= 1) return [];

  const current = Number.isFinite(currentPage)
    ? Math.min(count, Math.max(1, Math.trunc(currentPage)))
    : 1;
  const pages = count <= 7
    ? Array.from({ length: count }, (_unused, index) => index + 1)
    : current <= 3
      ? [1, 2, 3, 4, count]
      : current >= count - 3
        ? [1, count - 4, count - 3, count - 2, count - 1, count]
        : [1, current - 1, current, current + 1, count];

  const items: GalleryPaginationItem[] = [];
  let previous = 0;
  for (const page of pages) {
    if (page - previous > 1) {
      items.push({ kind: "ellipsis", key: `ellipsis-${previous + 1}-${page - 1}` });
    }
    items.push({ kind: "page", page, current: page === current });
    previous = page;
  }
  return items;
}
