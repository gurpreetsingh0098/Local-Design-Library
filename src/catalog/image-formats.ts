import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import type { Metadata } from 'sharp';
import type { PreviewFailure, ImageDimensions } from '../../types/domain.ts';
import type { ColorSample, ImageInspection } from '../../types/image.ts';
type SharpInputOptions = NonNullable<Parameters<typeof sharp>[1]>;
type SharpRawResult = {
  data: Buffer;
  info: { width: number; height: number; channels: number };
};
import { decodeBmp, parseBmpHeader } from './bmp-decoder.ts';
import { withSharpOperationLimit } from './sharp-operation-limit.ts';

const MAX_IMAGE_PIXELS = 50_000_000;
const MAX_VECTOR_SOURCE_BYTES = 16 * 1024 * 1024;
const MAX_EXPANDED_SVG_BYTES = 32 * 1024 * 1024;
const MAX_BMP_SOURCE_BYTES = 256 * 1024 * 1024;
const MAX_AI_SOURCE_BYTES = 64 * 1024 * 1024;
const SHARP_THREADS_PER_OPERATION = 1;

// Limit per-image libvips threads as well as the number of active decode pipelines.
sharp.concurrency(SHARP_THREADS_PER_OPERATION);

const FORMAT_REGISTRY = Object.freeze({
  jpg: { mimeType: 'image/jpeg', renderer: 'sharp', preview: true },
  jpeg: { mimeType: 'image/jpeg', renderer: 'sharp', preview: true },
  jpe: { mimeType: 'image/jpeg', renderer: 'sharp', preview: true },
  jfif: { mimeType: 'image/jpeg', renderer: 'sharp', preview: true },
  png: { mimeType: 'image/png', renderer: 'sharp', preview: true },
  webp: { mimeType: 'image/webp', renderer: 'sharp', preview: true },
  gif: { mimeType: 'image/gif', renderer: 'sharp', preview: true },
  avif: { mimeType: 'image/avif', renderer: 'sharp', preview: true },
  tif: { mimeType: 'image/tiff', renderer: 'sharp', preview: true },
  tiff: { mimeType: 'image/tiff', renderer: 'sharp', preview: true },
  bmp: { mimeType: 'image/bmp', renderer: 'bmp', preview: true },
  dib: { mimeType: 'application/octet-stream', renderer: 'bmp', preview: true },
  rle: { mimeType: 'application/octet-stream', renderer: 'bmp', preview: true },
  svg: { mimeType: 'image/svg+xml', renderer: 'svg', preview: true },
  svgz: { mimeType: 'application/gzip', renderer: 'svgz', preview: true },
  ai: { mimeType: 'application/postscript', renderer: 'illustrator-pdf', preview: 'conditional' },
  ait: { mimeType: 'application/postscript', renderer: 'illustrator-pdf', preview: 'conditional' },
});

type FormatExtension = keyof typeof FORMAT_REGISTRY;
type FormatInfo = (typeof FORMAT_REGISTRY)[FormatExtension];

const DISCOVERABLE_EXTENSIONS: ReadonlySet<string> = new Set(Object.keys(FORMAT_REGISTRY));

function normalizeExtension(extension: string): string {
  return String(extension || '').trim().toLowerCase().replace(/^\./, '');
}

function getFormatInfo(extension: string): FormatInfo | null {
  const key = normalizeExtension(extension);
  return Object.hasOwn(FORMAT_REGISTRY, key) ? FORMAT_REGISTRY[key as FormatExtension] : null;
}

function isDiscoverableExtension(extension: string): boolean {
  return DISCOVERABLE_EXTENSIONS.has(normalizeExtension(extension));
}

function mimeTypeForExtension(extension: string): string {
  return getFormatInfo(extension)?.mimeType || 'application/octet-stream';
}

function formatError(code: string, message: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function checkDimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
      || width < 1 || height < 1 || width * height > MAX_IMAGE_PIXELS) {
    throw formatError('PREVIEW_LIMIT', 'The image dimensions exceed the preview safety limit.');
  }
}

function dimensionsFromMetadata(metadata: Metadata): ImageDimensions {
  const rotated = [5, 6, 7, 8].includes(metadata.orientation ?? 0);
  const width = Math.max(0, Math.trunc(rotated ? metadata.height || 0 : metadata.width || 0));
  const height = Math.max(0, Math.trunc(rotated ? metadata.width || 0 : metadata.height || 0));
  if (width && height) checkDimensions(width, height);
  return { width, height };
}

async function readPrefix(filePath: string, byteCount = 2048): Promise<Buffer> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(byteCount);
    const result = await handle.read(buffer, 0, byteCount, 0);
    return buffer.subarray(0, result.bytesRead);
  } finally {
    await handle.close();
  }
}

async function readBmpDimensions(filePath: string): Promise<ImageDimensions> {
  const prefix = await readPrefix(filePath, 138);
  const header = parseBmpHeader(prefix);
  return { width: header.width, height: header.height };
}

async function readSvgBuffer(filePath: string, compressed: boolean): Promise<Buffer> {
  const stat = await fs.stat(filePath);
  if (stat.size < 1 || stat.size > MAX_VECTOR_SOURCE_BYTES) {
    throw formatError('PREVIEW_LIMIT', 'The vector file exceeds the preview input limit.');
  }
  const source = await fs.readFile(filePath);
  let svg = source;
  if (compressed) {
    try {
      svg = gunzipSync(source, { maxOutputLength: MAX_EXPANDED_SVG_BYTES });
    } catch {
      throw formatError('INVALID_VECTOR', 'The compressed SVG file could not be safely decompressed.');
    }
  }
  if (svg.length > MAX_EXPANDED_SVG_BYTES) {
    throw formatError('PREVIEW_LIMIT', 'The expanded SVG file exceeds the preview input limit.');
  }
  assertSafeSvg(svg);
  return svg;
}

function assertSafeSvg(buffer: Buffer): void {
  const source = buffer.toString('utf8');
  if (!/<svg(?:\s|\/?>)/i.test(source)) {
    throw formatError('INVALID_VECTOR', 'The file does not contain a valid SVG document.');
  }
  if (/<!DOCTYPE|<!ENTITY|<script\b|<foreignObject\b|@import\b|\bon[a-z]+\s*=/i.test(source)) {
    throw formatError('UNSAFE_VECTOR', 'This SVG contains active or externally loaded content and was not rendered.');
  }

  const hrefPattern = /\b(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  for (const match of source.matchAll(hrefPattern)) {
    const value = match[1] || match[2] || match[3] || '';
    if (!value.startsWith('#') && !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) {
      throw formatError('UNSAFE_VECTOR', 'This SVG references an external resource and was not rendered.');
    }
  }

  const urlPattern = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
  for (const match of source.matchAll(urlPattern)) {
    const value = String(match[2] || '').trim();
    if (!value.startsWith('#') && !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) {
      throw formatError('UNSAFE_VECTOR', 'This SVG references an external resource and was not rendered.');
    }
  }
}

async function readIllustratorPdf(filePath: string): Promise<Buffer> {
  const stat = await fs.stat(filePath);
  if (stat.size < 5 || stat.size > MAX_AI_SOURCE_BYTES) {
    throw formatError('PREVIEW_UNSUPPORTED', 'This Illustrator document is too large for the available PDF preview path.');
  }
  const buffer = await fs.readFile(filePath);
  const signature = buffer.indexOf(Buffer.from('%PDF-'));
  if (signature < 0 || signature > 1024) {
    throw formatError('PREVIEW_UNSUPPORTED', 'This Illustrator document does not contain a PDF-compatible preview.');
  }
  return signature === 0 ? buffer : buffer.subarray(signature);
}

function previewFailureState(error: unknown, extension: string): PreviewFailure {
  const ext = normalizeExtension(extension);
  const code = (error as { code?: string } | null)?.code;
  if (code === 'PREVIEW_UNSUPPORTED' || ext === 'ai' || ext === 'ait') {
    return {
      status: 'unsupported',
      message: ext === 'ai' || ext === 'ait'
        ? 'No compatible PDF preview is available for this Illustrator document.'
        : 'This file type does not have an available preview renderer.',
    };
  }
  if (code === 'PREVIEW_LIMIT') {
    return { status: 'failed', message: 'This file exceeds the preview size or dimension limit.' };
  }
  if (code === 'UNSAFE_VECTOR') {
    return { status: 'failed', message: 'This SVG contains external or active content and was not rendered.' };
  }
  return { status: 'failed', message: 'Folio could not generate a preview for this file.' };
}

async function inspectForIndex(filePath: string, extension: string): Promise<ImageInspection> {
  const ext = normalizeExtension(extension);
  const info = getFormatInfo(ext);
  if (!info) throw formatError('UNSUPPORTED_FORMAT', 'The file extension is not registered.');

  if (info.renderer === 'illustrator-pdf') {
    const prefix = await readPrefix(filePath, 2048);
    const signature = prefix.indexOf(Buffer.from('%PDF-'));
    if (signature < 0 || signature > 1024) {
      return {
        width: 0,
        height: 0,
        previewStatus: 'unsupported',
        previewError: 'No compatible PDF preview is available for this Illustrator document.',
      };
    }
    return { width: 0, height: 0, previewStatus: 'pending', previewError: '' };
  }

  if (info.renderer === 'bmp') {
    const dimensions = await readBmpDimensions(filePath);
    checkDimensions(dimensions.width, dimensions.height);
    return { ...dimensions, previewStatus: 'pending', previewError: '' };
  }

  let input: string | Buffer = filePath;
  let options: SharpInputOptions = { failOn: 'warning', limitInputPixels: MAX_IMAGE_PIXELS };
  if (info.renderer === 'svg' || info.renderer === 'svgz') {
    input = await readSvgBuffer(filePath, info.renderer === 'svgz');
    options = { ...options, density: 96 };
  } else if (ext === 'tif' || ext === 'tiff') {
    options = { ...options, page: 0, pages: 1 };
  }

  const metadata = await withSharpOperationLimit(() => sharp(input, options).metadata());
  const dimensions = dimensionsFromMetadata(metadata);
  return { ...dimensions, previewStatus: 'pending', previewError: '' };
}

async function createThumbnail(sourceFile: string, targetFile: string): Promise<void> {
  const ext = normalizeExtension(path.extname(sourceFile));
  const info = getFormatInfo(ext);
  if (!info || !info.preview) {
    throw formatError('PREVIEW_UNSUPPORTED', 'No preview renderer is registered for this format.');
  }

  let image;
  if (info.renderer === 'bmp') {
    const stat = await fs.stat(sourceFile);
    if (stat.size < 26 || stat.size > MAX_BMP_SOURCE_BYTES) {
      throw formatError('PREVIEW_LIMIT', 'The BMP file exceeds the preview input limit.');
    }
    const decoded = decodeBmp(await fs.readFile(sourceFile));
    checkDimensions(decoded.width, decoded.height);
    image = sharp(decoded.data, {
      raw: { width: decoded.width, height: decoded.height, channels: decoded.channels as 3 | 4 },
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  } else if (info.renderer === 'svg' || info.renderer === 'svgz') {
    const svg = await readSvgBuffer(sourceFile, info.renderer === 'svgz');
    const svgOptions: SharpInputOptions = { failOn: 'warning', density: 96, limitInputPixels: MAX_IMAGE_PIXELS };
    const svgMetadata = await withSharpOperationLimit(() => sharp(svg, svgOptions).metadata());
    const svgDimensions = dimensionsFromMetadata(svgMetadata);
    if (!svgDimensions.width || !svgDimensions.height) {
      throw formatError('INVALID_VECTOR', 'This SVG does not declare usable dimensions.');
    }
    image = sharp(svg, svgOptions);
  } else if (info.renderer === 'illustrator-pdf') {
    const pdf = await readIllustratorPdf(sourceFile);
    try {
      image = sharp(pdf, { failOn: 'warning', page: 0, pages: 1, limitInputPixels: MAX_IMAGE_PIXELS });
    } catch {
      throw formatError('PREVIEW_UNSUPPORTED', 'The available image engine cannot render this Illustrator PDF preview.');
    }
  } else if (ext === 'tif' || ext === 'tiff') {
    image = sharp(sourceFile, {
      failOn: 'warning',
      page: 0,
      pages: 1,
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  } else {
    image = sharp(sourceFile, { failOn: 'warning', limitInputPixels: MAX_IMAGE_PIXELS });
  }

  await withSharpOperationLimit(() => image
    .rotate()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80, effort: 4 })
    .toFile(targetFile));
}


async function createColorSample(sourceFile: string): Promise<ColorSample> {
  const ext = normalizeExtension(path.extname(sourceFile));
  const info = getFormatInfo(ext);
  if (!info || !info.preview) {
    throw formatError('PREVIEW_UNSUPPORTED', 'No safe renderer is registered for this format.');
  }

  let image;
  if (info.renderer === 'bmp') {
    const stat = await fs.stat(sourceFile);
    if (stat.size < 26 || stat.size > MAX_BMP_SOURCE_BYTES) {
      throw formatError('PREVIEW_LIMIT', 'The BMP file exceeds the analysis input limit.');
    }
    const decoded = decodeBmp(await fs.readFile(sourceFile));
    checkDimensions(decoded.width, decoded.height);
    image = sharp(decoded.data, {
      raw: { width: decoded.width, height: decoded.height, channels: decoded.channels as 3 | 4 },
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  } else if (info.renderer === 'svg' || info.renderer === 'svgz') {
    const svg = await readSvgBuffer(sourceFile, info.renderer === 'svgz');
    image = sharp(svg, {
      failOn: 'warning',
      density: 96,
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  } else if (info.renderer === 'illustrator-pdf') {
    const pdf = await readIllustratorPdf(sourceFile);
    image = sharp(pdf, {
      failOn: 'warning',
      page: 0,
      pages: 1,
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  } else if (ext === 'tif' || ext === 'tiff') {
    image = sharp(sourceFile, {
      failOn: 'warning',
      page: 0,
      pages: 1,
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  } else {
    image = sharp(sourceFile, {
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
  }

  const result = await withSharpOperationLimit<SharpRawResult>(() => image
    .rotate()
    .resize({ width: 96, height: 96, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true }));

  if (!result.info.width || !result.info.height || result.info.channels !== 4) {
    throw formatError('ANALYSIS_EMPTY', 'The image did not produce a usable colour sample.');
  }

  return {
    data: result.data,
    width: result.info.width,
    height: result.info.height,
    channels: result.info.channels,
  };
}

function escapeXml(value: unknown): string {
  const entities: Record<string, string> = {
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;',
    "'": '&apos;',
  };
  return String(value || '').replace(/[<>&"']/g, (character) => entities[character] ?? character);
}

function renderUnavailablePreview(extension: string, message: string): Buffer {
  const label = escapeXml(normalizeExtension(extension).toUpperCase() || 'FILE');
  const description = escapeXml(message || 'Preview unavailable');
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">',
    '<rect width="640" height="480" fill="#f4f5f7"/>',
    '<rect x="238" y="90" width="164" height="184" rx="18" fill="#ffffff" stroke="#d7dce3" stroke-width="3"/>',
    '<path d="M278 145h84M278 174h84M278 203h54" stroke="#aab2bf" stroke-width="9" stroke-linecap="round"/>',
    '<rect x="268" y="300" width="104" height="36" rx="18" fill="#e4e8ee"/>',
    '<text x="320" y="325" fill="#4b5563" font-family="Arial,sans-serif" font-size="18" font-weight="700" text-anchor="middle">' + label + '</text>',
    '<text x="320" y="382" fill="#374151" font-family="Arial,sans-serif" font-size="22" font-weight="600" text-anchor="middle">Preview unavailable</text>',
    '<text x="320" y="412" fill="#6b7280" font-family="Arial,sans-serif" font-size="13" text-anchor="middle">' + description + '</text>',
    '</svg>',
  ].join('');
  return Buffer.from(svg, 'utf8');
}

export {
  DISCOVERABLE_EXTENSIONS,
  getFormatInfo,
  isDiscoverableExtension,
  mimeTypeForExtension,
  inspectForIndex,
  createThumbnail,
  createColorSample,
  previewFailureState,
  renderUnavailablePreview,
  assertSafeSvg,
};
