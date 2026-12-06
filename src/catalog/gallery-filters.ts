import { hexToOklab, normalizeHexColor } from './color-space.ts';
import type {
  GalleryFileType,
  GalleryQuery,
  NormalizedGalleryFilters,
  GallerySqlWhere,
  ImageOrientation,
  RatioPreset,
  SerializedGalleryFilters,
  SerializedQuickGalleryFilters,
} from '../../types/domain.ts';

const ORIENTATIONS = new Set<Exclude<ImageOrientation, ''>>(['landscape', 'portrait', 'square', 'panorama']);
const FILE_TYPES: Readonly<Record<GalleryFileType, readonly string[]>> = Object.freeze({
  raster: ['JPG', 'JPEG', 'JPE', 'JFIF', 'PNG', 'WEBP', 'GIF', 'AVIF', 'TIF', 'TIFF', 'BMP', 'DIB', 'RLE'],
  vector: ['SVG', 'SVGZ'],
  illustrator: ['AI', 'AIT'],
});
const FORMATS: readonly string[] = Object.freeze(Object.values(FILE_TYPES).flat().sort());
const MAX_FILTER_COLORS = 5;
const DEFAULT_COLOR_TOLERANCE = '8';
const DEFAULT_GALLERY_COLOR_PALETTE = Object.freeze([
  "#111827", "#6B7280", "#D1D5DB", "#FFFFFF",
  "#DC2626", "#F97316", "#EAB308", "#16A34A",
  "#0D9488", "#2563EB", "#7C3AED", "#DB2777",
]);
const RATIO_PRESETS: Readonly<Record<RatioPreset, number>> = Object.freeze({
  '1:1': 1, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9,
  '3:4': 3 / 4, '2:3': 2 / 3, '9:16': 9 / 16,
});

function valuesFor(query: GalleryQuery, key: string): string[] {
  const value = query?.[key];
  if (value === undefined || value === null || value === '') return [];
  return (Array.isArray(value) ? value : [value])
    .filter((item) => typeof item === 'string' || typeof item === 'number')
    .map(String);
}
function firstValue(query: GalleryQuery, key: string): string { return valuesFor(query, key)[0] || ''; }
function unique<T>(values: T[]): T[] { return [...new Set(values)]; }

function parseInteger(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number | null {
  if (!/^\d+$/.test(String(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
}
function parseDecimal(value: unknown, min = 0, max = 1000000000): number | null {
  const text = String(value);
  if (!/^\d+(?:\.\d{1,3})?$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) && number >= min && number <= max ? Number(number.toFixed(3)) : null;
}
function parseDate(value: unknown): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return '';
  const date = new Date(String(value) + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? String(value) : '';
}

function normalizeGalleryFilters(query: GalleryQuery = {}, availableSourceIds: number[] = []): NormalizedGalleryFilters {
  if ((query as Partial<NormalizedGalleryFilters>).__normalizedGalleryFilters === true) return query as unknown as NormalizedGalleryFilters;
  const errors: string[] = [];
  const orientationValue = firstValue(query, 'orientation');
  const ratioValue = firstValue(query, 'ratio_preset');
  const orientation = (ORIENTATIONS.has(orientationValue as Exclude<ImageOrientation, ''>) ? orientationValue : '') as NormalizedGalleryFilters['orientation'];
  const ratioPreset = Object.hasOwn(RATIO_PRESETS, ratioValue) ? ratioValue as RatioPreset : '';
  if (orientationValue && !orientation) errors.push('The orientation filter was invalid and has been cleared.');
  if (ratioValue && !ratioPreset) errors.push('The aspect-ratio preset was invalid and has been cleared.');

  const readInteger = (key: string, label: string): number | null => {
    const raw = firstValue(query, key);
    if (!raw) return null;
    const value = parseInteger(raw, 1, 1000000);
    if (value === null) errors.push(label + ' must be a whole number between 1 and 1,000,000.');
    return value;
  };
  const readDecimal = (key: string, label: string, min = 0): string => {
    const raw = firstValue(query, key);
    if (!raw) return '';
    const value = parseDecimal(raw, min);
    if (value === null) errors.push(label + ' is not a valid number.');
    return value === null ? '' : String(value);
  };

  let minWidth = readInteger('min_width', 'Minimum width');
  let maxWidth = readInteger('max_width', 'Maximum width');
  let minHeight = readInteger('min_height', 'Minimum height');
  let maxHeight = readInteger('max_height', 'Maximum height');
  let minSizeMb = readDecimal('min_size_mb', 'Minimum file size');
  let maxSizeMb = readDecimal('max_size_mb', 'Maximum file size');
  let ratioMin = readDecimal('ratio_min', 'Minimum aspect ratio', 0.001);
  let ratioMax = readDecimal('ratio_max', 'Maximum aspect ratio', 0.001);

  if (minWidth !== null && maxWidth !== null && minWidth > maxWidth) {
    errors.push('Minimum width cannot be greater than maximum width.');
    minWidth = null; maxWidth = null;
  }
  if (minHeight !== null && maxHeight !== null && minHeight > maxHeight) {
    errors.push('Minimum height cannot be greater than maximum height.');
    minHeight = null; maxHeight = null;
  }
  if (ratioMin && ratioMax && Number(ratioMin) > Number(ratioMax)) {
    errors.push('Minimum aspect ratio cannot be greater than maximum aspect ratio.');
    ratioMin = ''; ratioMax = '';
  }
  if (minSizeMb !== '' && maxSizeMb !== '' && Number(minSizeMb) > Number(maxSizeMb)) {
    errors.push('Minimum file size cannot be greater than maximum file size.');
    minSizeMb = ''; maxSizeMb = '';
  }

  const fileTypes = unique(valuesFor(query, 'file_type').filter((value): value is GalleryFileType => Object.hasOwn(FILE_TYPES, value)));
  const formats = unique(valuesFor(query, 'format').map((value) => value.toUpperCase()).filter((value) => FORMATS.includes(value))) as string[];
  const rawSources = valuesFor(query, 'source_id');
  const available = new Set(availableSourceIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0));
  const sourceIds = unique(rawSources.map((value) => parseInteger(value, 1, 2147483647))
    .filter((id): id is number => id !== null && available.has(id)));
  if (rawSources.length && !sourceIds.length) errors.push('The selected source folders are no longer available; the source filter has been cleared.');

  const fromRaw = firstValue(query, 'modified_from');
  const toRaw = firstValue(query, 'modified_to');
  const modifiedFrom = parseDate(fromRaw);
  const modifiedTo = parseDate(toRaw);
  if (fromRaw && !modifiedFrom) errors.push('The start date is invalid.');
  if (toRaw && !modifiedTo) errors.push('The end date is invalid.');
  let safeFrom = modifiedFrom;
  let safeTo = modifiedTo;
  if (safeFrom && safeTo && safeFrom > safeTo) {
    errors.push('The start date cannot be after the end date.');
    safeFrom = ''; safeTo = '';
  }

  const rawColors = valuesFor(query, 'color');
  const colors = unique(rawColors.map(normalizeHexColor).filter((color): color is string => Boolean(color)));
  if (rawColors.some((value) => !normalizeHexColor(value))) {
    errors.push('Colours must use a six-digit HEX value, such as #A1B2C3.');
  }
  if (colors.length > MAX_FILTER_COLORS) {
    errors.push('Choose no more than five colours.');
    colors.length = MAX_FILTER_COLORS;
  }
  const colorMatchRaw = firstValue(query, 'color_match');
  const colorMatch: NormalizedGalleryFilters['colorMatch'] = colorMatchRaw === 'all' ? 'all' : 'any';
  if (colors.length && colorMatchRaw && !['any', 'all'].includes(colorMatchRaw)) {
    errors.push('The colour matching mode was invalid and has been reset to Any.');
  }
  const toleranceRaw = firstValue(query, 'color_tolerance');
  const parsedTolerance = toleranceRaw ? parseDecimal(toleranceRaw, 0, 30) : Number(DEFAULT_COLOR_TOLERANCE);
  if (colors.length && toleranceRaw && parsedTolerance === null) {
    errors.push('Colour similarity tolerance must be between 0 and 30.');
  }
  const colorTolerance = String(parsedTolerance === null ? Number(DEFAULT_COLOR_TOLERANCE) : parsedTolerance);

  return {
    __normalizedGalleryFilters: true, orientation, ratioPreset, ratioMin, ratioMax,
    minWidth, maxWidth, minHeight, maxHeight, fileTypes, formats,
    minSizeMb, maxSizeMb, modifiedFrom: safeFrom, modifiedTo: safeTo,
    sourceIds, sourceFilterActive: rawSources.length > 0 && sourceIds.length > 0,
    colors, colorMatch, colorTolerance,
    errors: unique(errors),
  };
}

function megabytesToBytes(value: string | null | undefined): string | null {
  if (value === '' || value === null || value === undefined) return null;
  const [wholeText, fractionText = ''] = String(value).split('.');
  return (BigInt(wholeText || '0') * 1048576n
    + (BigInt((fractionText + '000').slice(0, 3)) * 1048576n) / 1000n).toString();
}
function dateToNanoseconds(value: string, nextDay = false): string {
  const [year, month, day] = value.split('-').map(Number);
  return (BigInt(Date.UTC(year, month - 1, day + (nextDay ? 1 : 0))) * 1000000n).toString();
}

function buildGalleryFilterWhere(filters: NormalizedGalleryFilters): GallerySqlWhere {
  const conditions: string[] = [];
  const values: Array<string | number> = [];
  if (filters.orientation === 'portrait') conditions.push('i.width > 0 AND i.height > 0 AND i.width / i.height < 0.95');
  if (filters.orientation === 'square') conditions.push('i.width > 0 AND i.height > 0 AND i.width / i.height BETWEEN 0.95 AND 1.05');
  if (filters.orientation === 'landscape') conditions.push('i.width > 0 AND i.height > 0 AND i.width / i.height > 1.05 AND i.width / i.height < 2');
  if (filters.orientation === 'panorama') conditions.push('i.width > 0 AND i.height > 0 AND i.width / i.height >= 2');

  const preset = filters.ratioPreset ? RATIO_PRESETS[filters.ratioPreset] : null;
  const lows = [preset ? preset * 0.98 : null, filters.ratioMin ? Number(filters.ratioMin) : null].filter((value): value is number => value !== null);
  const highs = [preset ? preset * 1.02 : null, filters.ratioMax ? Number(filters.ratioMax) : null].filter((value): value is number => value !== null);
  if (lows.length || highs.length) {
    conditions.push('i.width > 0 AND i.height > 0');
    if (lows.length) { conditions.push('(i.width / i.height) >= ?'); values.push(Math.max(...lows)); }
    if (highs.length) { conditions.push('(i.width / i.height) <= ?'); values.push(Math.min(...highs)); }
  }

  for (const [column, value, operator] of [
    ['i.width', filters.minWidth, '>='], ['i.width', filters.maxWidth, '<='],
    ['i.height', filters.minHeight, '>='], ['i.height', filters.maxHeight, '<='],
  ] as const) {
    if (value !== null) { conditions.push(column + ' ' + operator + ' ?'); values.push(value); }
  }
  if (filters.fileTypes.length) {
    const extensions = unique(filters.fileTypes.flatMap((type) => FILE_TYPES[type]));
    conditions.push('i.extension IN (' + extensions.map(() => '?').join(',') + ')');
    values.push(...extensions);
  }
  if (filters.formats.length) {
    conditions.push('i.extension IN (' + filters.formats.map(() => '?').join(',') + ')');
    values.push(...filters.formats);
  }

  const minBytes = megabytesToBytes(filters.minSizeMb);
  const maxBytes = megabytesToBytes(filters.maxSizeMb);
  if (minBytes !== null) { conditions.push('i.size_bytes >= ?'); values.push(minBytes); }
  if (maxBytes !== null) { conditions.push('i.size_bytes <= ?'); values.push(maxBytes); }
  if (filters.colors.length) {
    const tolerance = (Number(filters.colorTolerance) / 100) ** 2;
    const expressions = filters.colors.map((hex) => {
      const lab = hexToOklab(hex);
      values.push(lab.l, lab.a, lab.b, tolerance);
      return '(POW(pc.ok_l - ?, 2) + POW(pc.ok_a - ?, 2) + POW(pc.ok_b - ?, 2) <= ?)';
    });
    if (filters.colorMatch === 'all') {
      for (const expression of expressions) {
        conditions.push('EXISTS (SELECT 1 FROM image_palette_colors pc WHERE pc.image_id = i.id AND ' + expression + ')');
      }
    } else {
      conditions.push('EXISTS (SELECT 1 FROM image_palette_colors pc WHERE pc.image_id = i.id AND (' + expressions.join(' OR ') + '))');
    }
  }
  if (filters.modifiedFrom) { conditions.push('i.modified_ns >= ?'); values.push(dateToNanoseconds(filters.modifiedFrom)); }
  if (filters.modifiedTo) { conditions.push('i.modified_ns < ?'); values.push(dateToNanoseconds(filters.modifiedTo, true)); }
  return { conditions, values };
}

function serializeGalleryFilters(filters: NormalizedGalleryFilters): SerializedGalleryFilters {
  return {
    orientation: filters.orientation || '', ratio_preset: filters.ratioPreset || '',
    ratio_min: filters.ratioMin || '', ratio_max: filters.ratioMax || '',
    min_width: filters.minWidth ?? '', max_width: filters.maxWidth ?? '',
    min_height: filters.minHeight ?? '', max_height: filters.maxHeight ?? '',
    file_type: filters.fileTypes || [], format: filters.formats || [],
    min_size_mb: filters.minSizeMb || '', max_size_mb: filters.maxSizeMb || '',
    modified_from: filters.modifiedFrom || '', modified_to: filters.modifiedTo || '',
    source_id: filters.sourceFilterActive ? filters.sourceIds : [],
    color: filters.colors || [],
    color_match: filters.colors?.length ? filters.colorMatch : '',
    color_tolerance: filters.colors?.length ? filters.colorTolerance : '',
  };
}
// Keep the quick controls intact when clearing only the advanced filter panel.
function serializeQuickGalleryFilters(filters: NormalizedGalleryFilters): SerializedQuickGalleryFilters {
  const state = serializeGalleryFilters(filters);
  return {
    orientation: state.orientation,
    file_type: state.file_type,
    color: state.color,
    color_match: state.color_match,
    color_tolerance: state.color_tolerance,
  };
}

function countActiveGalleryFilters(filters: NormalizedGalleryFilters): number {
  return [
    filters.orientation, filters.ratioPreset || filters.ratioMin || filters.ratioMax,
    filters.minWidth !== null || filters.maxWidth !== null || filters.minHeight !== null || filters.maxHeight !== null,
    filters.fileTypes.length, filters.formats.length, filters.minSizeMb || filters.maxSizeMb,
    filters.modifiedFrom || filters.modifiedTo, filters.sourceFilterActive, filters.colors.length,
  ].filter(Boolean).length;
}

export {
  FILE_TYPES, FORMATS, ORIENTATIONS, RATIO_PRESETS, MAX_FILTER_COLORS, DEFAULT_COLOR_TOLERANCE, DEFAULT_GALLERY_COLOR_PALETTE,
  buildGalleryFilterWhere, countActiveGalleryFilters, normalizeGalleryFilters, serializeGalleryFilters,
  serializeQuickGalleryFilters,
};
