import type { RowDataPacket } from 'mysql2/promise';

// mysql2 is configured with supportBigNumbers + bigNumberStrings, so BIGINT
// and DECIMAL columns are returned as exact decimal strings.
export type DatabaseBigInt = string;
export type DatabaseDecimal = string;

export type ScanStatus = "pending" | "running" | "complete" | "hidden" | "error";

export interface ColumnDefinitionRow extends RowDataPacket {
  Field: string;
}

export interface SourceCountRow extends RowDataPacket {
  count: DatabaseBigInt;
}

export interface CatalogCountsRow extends RowDataPacket {
  sources: DatabaseBigInt;
  images: DatabaseBigInt;
}

export interface SourcePathRow extends RowDataPacket {
  path: string;
}

export interface ScanQueueRow extends RowDataPacket {
  relative_path: string;
  relative_path_hash: string;
  file_name: string;
  category: string;
  extension: string;
  size_bytes: DatabaseBigInt;
  modified_ns: DatabaseBigInt;
}

export interface ActiveScanRow extends RowDataPacket {
  source_id: number;
  scan_id: string;
  status: ScanStatus;
  path: string;
}

export interface ScanCheckpointRow extends RowDataPacket {
  queue_built: number;
}

export interface ScanProgressRow extends RowDataPacket {
  status: ScanStatus;
  processed: number;
  discovered: number;
  queue_built: number;
}

export interface ScanWarningRow extends RowDataPacket {
  warning: number;
}

export interface LockAcquisitionRow extends RowDataPacket {
  acquired: number | null;
}

export interface VisualAnalysisCandidateRow extends RowDataPacket {
  id: DatabaseBigInt;
  relative_path: string;
  extension: string;
  size_bytes: DatabaseBigInt;
  modified_ns: DatabaseBigInt;
  source_path: string;
}

export type ScanQueueInsertRow = [
  sourceId: number,
  scanId: string,
  relativePath: string,
  relativePathHash: string,
  fileName: string,
  category: string,
  extension: string,
  sizeBytes: DatabaseBigInt,
  modifiedNs: DatabaseBigInt,
];

export type IndexedImageInsertRow = [
  sourceId: number,
  relativePath: string,
  relativePathHash: string,
  fileName: string,
  category: string,
  extension: string,
  sizeBytes: DatabaseBigInt,
  modifiedNs: DatabaseBigInt,
  scanId: string,
  width: number,
  height: number,
  mimeType: string,
  previewStatus: "pending" | "unsupported" | "failed",
  previewError: string,
];

export type PaletteColorInsertRow = [
  imageId: DatabaseBigInt,
  colorRank: number,
  colorHex: string,
  okL: number,
  okA: number,
  okB: number,
  coverageBp: number,
  bucketId: number,
];

export interface SourceIdRow extends RowDataPacket {
  id: number;
}

export interface SourceSummaryRow extends RowDataPacket {
  id: number;
  path: string;
  visible: number;
  image_count: DatabaseBigInt;
}

export interface ScanCountRow extends RowDataPacket {
  running: DatabaseBigInt;
}

export interface ScanNoticeRow extends RowDataPacket {
  scan_id: string;
  last_error: string;
  warning_at?: DatabaseDecimal;
  error_at?: DatabaseDecimal;
}

export interface GalleryCategoryCountRow extends RowDataPacket {
  category: string;
  count: DatabaseBigInt;
}

export interface ProjectColorRow extends RowDataPacket {
  id: number;
  color: string;
}

export interface ImageRecordRow extends RowDataPacket {
  id: DatabaseBigInt;
  source_id: number;
  source_path: string;
  relative_path: string;
  file_name: string;
  category: string;
  extension: string;
  size_bytes: DatabaseBigInt;
  modified_ns: DatabaseBigInt;
  width: number;
  height: number;
  mime_type?: string;
  preview_status?: "pending" | "unsupported" | "failed";
  preview_error?: string;
}

export interface GalleryImageRow extends ImageRecordRow {
  mime_type: string;
  preview_status: "pending" | "unsupported" | "failed";
  preview_error: string;
}

export interface SourcePathVisibilityRow extends RowDataPacket {
  path: string;
  visible: number;
}

export interface SourceVisibilityRow extends RowDataPacket {
  visible: number;
}

export interface ProjectImageIdRow extends RowDataPacket {
  image_id: DatabaseBigInt;
}

export interface ImageIdRow extends RowDataPacket {
  id: DatabaseBigInt;
}

export interface ProjectChoiceRow extends RowDataPacket {
  id: number;
  name: string;
  color: string;
  included_image_id: DatabaseBigInt | null;
}

export interface SourceRecord {
  id: number;
  path: string;
  visible: boolean;
  image_count: number;
  available: boolean;
}

export interface ProjectCardRow extends RowDataPacket {
  id: number;
  name: string;
  description: string;
  color: string;
  is_pinned: number;
  is_archived: number;
  sort_order: number;
  image_count: DatabaseBigInt;
  available_image_count: DatabaseBigInt;
}

export interface ProjectCategoryCountRow extends RowDataPacket {
  category: string;
  matches: DatabaseBigInt;
}

export interface ProjectExistsRow extends RowDataPacket {
  id: number;
  name: string;
  description: string;
  color: string;
  is_pinned: number;
  is_archived: number;
}

export interface ProjectNextSortOrderRow extends RowDataPacket {
  next_order: number;
}

export interface ProjectSidebarRow extends RowDataPacket {
  id: number;
  name: string;
  description: string;
  color: string;
  is_pinned: number;
  is_archived: number;
}

export interface ProjectArchiveStateRow extends RowDataPacket {
  is_archived: number;
}

export interface ProjectImageOrderRow extends RowDataPacket {
  image_id: DatabaseBigInt;
  sort_order: number;
  visible: number;
}


export interface CaptureRow extends RowDataPacket {
  id: DatabaseBigInt;
  provider: 'instagram' | 'threads' | 'youtube';
  canonical_id: string;
  canonical_url: string;
  status: 'pending' | 'ready' | 'unavailable' | 'error';
  captured_at: Date;
  captured_label: string;
}
