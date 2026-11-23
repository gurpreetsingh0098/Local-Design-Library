export type Density = "roomy" | "comfortable" | "compact";
export type Orientation = "landscape" | "portrait" | "square" | "panorama";
export type GalleryColorMatch = "any" | "all";
export type SortOrder = "name" | "name_desc" | "changed" | "size";

export interface Oklab {
  L: number;
  a: number;
  b: number;
}

export interface GalleryFilters {
  readonly __normalizedGalleryFilters: true;
  orientation: Orientation | "";
  ratioPreset: string;
  ratioMin: string;
  ratioMax: string;
  minWidth: number | null;
  maxWidth: number | null;
  minHeight: number | null;
  maxHeight: number | null;
  fileTypes: string[];
  formats: string[];
  minSizeMb: string;
  maxSizeMb: string;
  modifiedFrom: string;
  modifiedTo: string;
  sourceIds: number[];
  sourceFilterActive: boolean;
  colors: string[];
  colorMatch: GalleryColorMatch;
  colorTolerance: string;
  errors: string[];
}

export type QueryValue = string | number | boolean | null | undefined;
export type GalleryQueryValue = QueryValue | QueryValue[];

export interface SqlWhere {
  conditions: string[];
  values: Array<string | number | bigint>;
}

export interface ImageRecord {
  id: number | string;
  source_id: number;
  source_path?: string;
  relative_path: string;
  file_name: string;
  category: string;
  extension: string;
  size_bytes: string | number;
  modified_ns: string | number;
  width: number;
  height: number;
  mime_type?: string;
  preview_status?: "pending" | "ready" | "failed" | string;
  preview_error?: string;
}

export interface ProjectRecord {
  id: number;
  name: string;
  description: string;
  color: string;
  is_pinned: boolean;
  is_archived: boolean;
  sort_order: number;
  image_count?: number;
  available_image_count?: number;
}

export interface SourceRecord {
  id: number;
  path: string;
  visible: boolean | number;
}

export interface ScanBatchResult {
  worked: boolean;
  more: boolean;
  processed?: number;
  warnings?: number;
}

export interface VisualAnalysisBatchResult {
  worked: boolean;
  more: boolean;
  processed: number;
}

export interface PixelSample {
  data: Uint8Array;
  width: number;
  height: number;
  channels: number;
}

export interface InspectorGeometryBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface InspectorPoint {
  x: number;
  y: number;
}

export interface ZoomAnchorOptions {
  currentZoom: number;
  nextZoom: number;
  anchorX: number;
  anchorY: number;
  centerX: number;
  centerY: number;
  panX: number;
  panY: number;
  imageWidth: number;
  imageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface InspectorPanResult {
  x: number;
  y: number;
  maxX: number;
  maxY: number;
  canPan: boolean;
}

export interface InspectorGeometry {
  clampPan(
    panX: number, panY: number, imageWidth: number, imageHeight: number,
    viewportWidth: number, viewportHeight: number,
  ): InspectorPanResult;
  navigationSide(
    viewerBounds: InspectorGeometryBounds,
    point: InspectorPoint,
    blockedBounds?: InspectorGeometryBounds | null,
  ): "" | "previous" | "next";
  panLimits(
    imageWidth: number, imageHeight: number, viewportWidth: number, viewportHeight: number,
  ): { x: number; y: number };
  preserveZoomAnchor(options: ZoomAnchorOptions): InspectorPanResult;
}
