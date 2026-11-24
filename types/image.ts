import type { ImageDimensions } from "./domain.ts";

export type PreviewStatus = "pending" | "unsupported" | "failed";

export interface ImageInspection extends ImageDimensions {
  previewStatus: "pending" | "unsupported";
  previewError: string;
}

export interface PixelSample {
  data: Buffer;
  width: number;
  height: number;
  channels: 3 | 4;
}

export interface ColorSample extends PixelSample {
  channels: 4;
}

export interface PaletteColor {
  colorRank: number;
  colorHex: string;
  okL: number;
  okA: number;
  okB: number;
  coverageBp: number;
  bucketId: number;
}
