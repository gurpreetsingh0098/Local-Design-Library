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
  count: number | string;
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
