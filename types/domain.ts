export type ImageOrientation = "" | "landscape" | "portrait" | "square" | "panorama";
export type GalleryFileType = "raster" | "vector" | "illustrator";
export type RatioPreset = "1:1" | "4:3" | "3:2" | "16:9" | "3:4" | "2:3" | "9:16";
export type ColorMatchMode = "any" | "all";
export type GalleryDensity = "roomy" | "comfortable" | "compact";
export type GallerySortOrder = "name" | "name_desc" | "changed" | "size";
export type GalleryQuery = Record<string, unknown>;

export interface NormalizedGalleryFilters {
  __normalizedGalleryFilters: true;
  orientation: ImageOrientation;
  ratioPreset: RatioPreset | "";
  ratioMin: string;
  ratioMax: string;
  minWidth: number | null;
  maxWidth: number | null;
  minHeight: number | null;
  maxHeight: number | null;
  fileTypes: GalleryFileType[];
  formats: string[];
  minSizeMb: string;
  maxSizeMb: string;
  modifiedFrom: string;
  modifiedTo: string;
  sourceIds: number[];
  sourceFilterActive: boolean;
  colors: string[];
  colorMatch: ColorMatchMode;
  colorTolerance: string;
  errors: string[];
}

export interface SerializedGalleryFilters {
  orientation: ImageOrientation;
  ratio_preset: RatioPreset | "";
  ratio_min: string;
  ratio_max: string;
  min_width: number | "";
  max_width: number | "";
  min_height: number | "";
  max_height: number | "";
  file_type: GalleryFileType[];
  format: string[];
  min_size_mb: string;
  max_size_mb: string;
  modified_from: string;
  modified_to: string;
  source_id: number[];
  color: string[];
  color_match: ColorMatchMode | "";
  color_tolerance: string;
}

export type SerializedQuickGalleryFilters = Pick<
  SerializedGalleryFilters,
  "orientation" | "file_type" | "color" | "color_match" | "color_tolerance"
>;

export interface GallerySqlWhere { conditions: string[]; values: Array<string | number> }
export interface ImageSearchResult { condition: string; whereValues: string[]; orderBy: string; orderValues: string[] }
export interface OklabColor { l: number; a: number; b: number }
export interface BmpHeader {
  width: number; height: number; topDown: boolean; bitsPerPixel: number;
  compression: number; dibSize: number; pixelOffset: number; colorsUsed: number;
}
export interface ScannerBatchResult { worked: boolean; more: boolean; processed?: number }
export interface ImageDimensions { width: number; height: number }
export interface PreviewFailure { status: "unsupported" | "failed"; message: string }
export interface ProjectSummary {
  id: number; name: string; description: string; color: string;
  is_pinned: boolean; is_archived: boolean; sort_order: number;
  image_count: number; available_image_count: number;
}
