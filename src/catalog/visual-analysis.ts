import * as fs from 'node:fs/promises';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { pool } from '../database/database.ts';
import { imagePathFor } from './scanner.ts';
import { createColorSample } from './image-formats.ts';
import { bucketForOklab, oklabToHex, srgbToOklab } from './color-space.ts';
import type { LockAcquisitionRow, PaletteColorInsertRow, VisualAnalysisCandidateRow } from '../../types/database.ts';
import type { OklabColor } from '../../types/domain.ts';
import type { PaletteColor, PixelSample } from '../../types/image.ts';

const ANALYSIS_VERSION = 1;
const MAX_PALETTE_COLORS = 5;
const configuredBatchSize = Number(process.env.VISUAL_ANALYSIS_BATCH_SIZE || 5);
const ANALYSIS_BATCH_SIZE = Number.isFinite(configuredBatchSize)
  ? Math.min(12, Math.max(1, Math.trunc(configuredBatchSize)))
  : 5;
const ANALYSIS_LOCK = 'local-design-library-visual-analysis';
const STALE_RUNNING_MINUTES = 15;
type WeightedColorPoint = OklabColor & { weight: number; key: string };
type WeightedColorCluster = OklabColor & { weight: number };

const FAILED_RETRY_HOURS = 24;

function labDistanceSquared(left: OklabColor, right: OklabColor): number {
  const dl = left.l - right.l;
  const da = left.a - right.a;
  const db = left.b - right.b;
  return (dl * dl) + (da * da) + (db * db);
}

function colorBinsFromPixels(sample: PixelSample): { points: WeightedColorPoint[]; totalWeight: number } {
  if (!sample || !sample.data || !Number.isInteger(sample.channels)
      || sample.channels < 3 || !Number.isInteger(sample.width) || !Number.isInteger(sample.height)
      || sample.width < 1 || sample.height < 1) {
    throw new TypeError('A valid RGB or RGBA pixel sample is required.');
  }

  const expectedBytes = sample.width * sample.height * sample.channels;
  if (sample.data.length !== expectedBytes) {
    throw new RangeError('The pixel sample length does not match its dimensions.');
  }

  const bins = new Map<string, WeightedColorPoint>();
  let totalWeight = 0;
  for (let offset = 0; offset < sample.data.length; offset += sample.channels) {
    const alpha = sample.channels >= 4 ? sample.data[offset + 3] / 255 : 1;
    if (alpha <= 0) continue;

    const lab = srgbToOklab(sample.data[offset], sample.data[offset + 1], sample.data[offset + 2]);
    const key = [
      Math.round(lab.l * 64),
      Math.round(lab.a * 64),
      Math.round(lab.b * 64),
    ].join(':');
    let bin = bins.get(key);
    if (!bin) {
      bin = { l: 0, a: 0, b: 0, weight: 0, key };
      bins.set(key, bin);
    }
    bin.l += lab.l * alpha;
    bin.a += lab.a * alpha;
    bin.b += lab.b * alpha;
    bin.weight += alpha;
    totalWeight += alpha;
  }

  const points: WeightedColorPoint[] = [];
  for (const bin of bins.values()) {
    points.push({
      l: bin.l / bin.weight,
      a: bin.a / bin.weight,
      b: bin.b / bin.weight,
      weight: bin.weight,
      key: bin.key,
    });
  }
  points.sort((left, right) => right.weight - left.weight || left.key.localeCompare(right.key));
  return { points, totalWeight };
}

function extractPaletteFromPixels(sample: PixelSample, maxColors = MAX_PALETTE_COLORS): PaletteColor[] {
  const { points, totalWeight } = colorBinsFromPixels(sample);
  if (!points.length || totalWeight <= 0) return [];

  const limit = Math.min(MAX_PALETTE_COLORS, Math.max(1, Math.trunc(maxColors)), points.length);
  const centers: OklabColor[] = [{ l: points[0].l, a: points[0].a, b: points[0].b }];

  while (centers.length < limit) {
    let bestPoint: WeightedColorPoint | null = null;
    let bestDistance = 0;
    let bestScore = -1;
    for (const point of points) {
      let nearestDistance = Infinity;
      for (const center of centers) {
        nearestDistance = Math.min(nearestDistance, labDistanceSquared(point, center));
      }
      const score = nearestDistance * Math.sqrt(point.weight);
      if (score > bestScore || (score === bestScore && point.key < (bestPoint?.key || ''))) {
        bestPoint = point;
        bestDistance = nearestDistance;
        bestScore = score;
      }
    }
    if (!bestPoint || bestDistance < 0.0001) break;
    centers.push({ l: bestPoint.l, a: bestPoint.a, b: bestPoint.b });
  }

  let clusters: WeightedColorCluster[] = [];
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const sums: WeightedColorCluster[] = centers.map(() => ({ l: 0, a: 0, b: 0, weight: 0 }));
    for (const point of points) {
      let closest = 0;
      let distance = Infinity;
      for (let index = 0; index < centers.length; index += 1) {
        const candidate = labDistanceSquared(point, centers[index]);
        if (candidate < distance) {
          closest = index;
          distance = candidate;
        }
      }
      const sum = sums[closest];
      sum.l += point.l * point.weight;
      sum.a += point.a * point.weight;
      sum.b += point.b * point.weight;
      sum.weight += point.weight;
    }

    let largestShift = 0;
    const nextCenters = sums.map((sum, index) => {
      if (!sum.weight) return centers[index];
      const next = {
        l: sum.l / sum.weight,
        a: sum.a / sum.weight,
        b: sum.b / sum.weight,
      };
      largestShift = Math.max(largestShift, labDistanceSquared(next, centers[index]));
      return next;
    });
    centers.splice(0, centers.length, ...nextCenters);
    clusters = sums;
    if (largestShift < 1e-10) break;
  }

  return clusters
    .filter((cluster) => cluster.weight > 0)
    .map((cluster) => {
      const lab = {
        l: cluster.l / cluster.weight,
        a: cluster.a / cluster.weight,
        b: cluster.b / cluster.weight,
      };
      return {
        colorHex: oklabToHex(lab),
        okL: Number(lab.l.toFixed(6)),
        okA: Number(lab.a.toFixed(6)),
        okB: Number(lab.b.toFixed(6)),
        coverageBp: Math.round((cluster.weight / totalWeight) * 10000),
        bucketId: bucketForOklab(lab),
        weight: cluster.weight,
      };
    })
    .sort((left, right) => right.weight - left.weight || left.colorHex.localeCompare(right.colorHex))
    .slice(0, limit)
    .map(({ weight, ...color }, index) => ({ colorRank: index + 1, ...color }));
}

function safeAnalysisError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'UNSAFE_VECTOR') return 'This vector file contains active or external content.';
  if (code === 'INVALID_VECTOR') return 'This vector file is invalid.';
  if (code === 'PREVIEW_LIMIT') return 'The file exceeds the visual-analysis safety limit.';
  if (code === 'PREVIEW_UNSUPPORTED') return 'No compatible renderer is available for this file.';
  if (code === 'ANALYSIS_EMPTY') return 'The file did not contain visible pixels to analyse.';
  return 'Folio could not decode this file for colour analysis.';
}

async function hasPendingVisualAnalysis(connection: PoolConnection): Promise<boolean> {
  const [rows] = await connection.execute<RowDataPacket[]>(
    'SELECT 1 FROM images i JOIN sources s ON s.id = i.source_id AND s.visible = 1 ' +
    'LEFT JOIN image_visual_analysis a ON a.image_id = i.id ' +
    'WHERE a.image_id IS NULL OR a.source_modified_ns <> i.modified_ns ' +
    'OR a.source_size_bytes <> i.size_bytes OR a.analysis_version <> ? ' +
    "OR a.status = 'pending' " +
    "OR (a.status = 'running' AND a.updated_at < CURRENT_TIMESTAMP() - INTERVAL " + STALE_RUNNING_MINUTES + " MINUTE) " +
    "OR (a.status = 'failed' AND a.updated_at < CURRENT_TIMESTAMP() - INTERVAL " + FAILED_RETRY_HOURS + " HOUR) LIMIT 1",
    [ANALYSIS_VERSION],
  );
  return rows.length > 0;
}

async function analyseOneImage(connection: PoolConnection, image: VisualAnalysisCandidateRow): Promise<boolean> {
  await connection.execute(
    'INSERT INTO image_visual_analysis ' +
    '(image_id, source_modified_ns, source_size_bytes, analysis_version, status, analyzed_at, last_error) ' +
    "VALUES (?, ?, ?, ?, 'running', NULL, '') " +
    'ON DUPLICATE KEY UPDATE source_modified_ns = VALUES(source_modified_ns), ' +
    'source_size_bytes = VALUES(source_size_bytes), analysis_version = VALUES(analysis_version), ' +
    "status = 'running', analyzed_at = NULL, last_error = ''",
    [image.id, image.modified_ns, image.size_bytes, ANALYSIS_VERSION],
  );
  await connection.execute('DELETE FROM image_palette_colors WHERE image_id = ?', [image.id]);

  try {
    const imagePath = await imagePathFor(image.source_path, image.relative_path);
    const stat = await fs.stat(imagePath, { bigint: true });
    if (stat.size.toString() !== String(image.size_bytes) || stat.mtimeNs.toString() !== String(image.modified_ns)) {
      const changed = new Error('Image changed after the last library scan.') as Error & { code: string };
      changed.code = 'SOURCE_CHANGED';
      throw changed;
    }

    const sample = await createColorSample(imagePath);
    const palette = extractPaletteFromPixels(sample);
    if (!palette.length) {
      const empty = new Error('No visible pixels were present.') as Error & { code: string };
      empty.code = 'ANALYSIS_EMPTY';
      throw empty;
    }

    const rows: PaletteColorInsertRow[] = palette.map((color): PaletteColorInsertRow => [
      image.id, color.colorRank, color.colorHex, color.okL, color.okA,
      color.okB, color.coverageBp, color.bucketId,
    ]);
    await connection.query(
      'INSERT INTO image_palette_colors ' +
      '(image_id, color_rank, color_hex, ok_l, ok_a, ok_b, coverage_bp, bucket_id) VALUES ?',
      [rows],
    );
    await connection.execute(
      "UPDATE image_visual_analysis SET status = 'complete', analyzed_at = UTC_TIMESTAMP(), last_error = '' WHERE image_id = ?",
      [image.id],
    );
    return true;
  } catch (error) {
    await connection.execute(
      "UPDATE image_visual_analysis SET status = 'failed', analyzed_at = UTC_TIMESTAMP(), last_error = ? WHERE image_id = ?",
      [safeAnalysisError(error), image.id],
    );
    return false;
  }
}

async function runOneVisualAnalysisBatch({
  batchSize = ANALYSIS_BATCH_SIZE,
  shouldStop = () => false,
}: { batchSize?: number; shouldStop?: () => boolean } = {}): Promise<{ worked: boolean; more: boolean; processed: number }> {
  const limit = Math.min(12, Math.max(1, Math.trunc(Number(batchSize) || ANALYSIS_BATCH_SIZE)));
  const connection = await pool.getConnection();
  let locked = false;
  let processed = 0;
  try {
    const [lockRows] = await connection.execute<LockAcquisitionRow[]>('SELECT GET_LOCK(?, 0) AS acquired', [ANALYSIS_LOCK]);
    locked = Number(lockRows[0]?.acquired) === 1;
    if (!locked) return { worked: false, more: true, processed: 0 };

    const [images] = await connection.execute<VisualAnalysisCandidateRow[]>(
      'SELECT i.id, i.relative_path, i.extension, i.size_bytes, i.modified_ns, s.path AS source_path ' +
      'FROM images i JOIN sources s ON s.id = i.source_id AND s.visible = 1 ' +
      'LEFT JOIN image_visual_analysis a ON a.image_id = i.id ' +
      'WHERE a.image_id IS NULL OR a.source_modified_ns <> i.modified_ns ' +
      'OR a.source_size_bytes <> i.size_bytes OR a.analysis_version <> ? ' +
      "OR a.status = 'pending' " +
      "OR (a.status = 'running' AND a.updated_at < CURRENT_TIMESTAMP() - INTERVAL " + STALE_RUNNING_MINUTES + " MINUTE) " +
      "OR (a.status = 'failed' AND a.updated_at < CURRENT_TIMESTAMP() - INTERVAL " + FAILED_RETRY_HOURS + " HOUR) " +
      "ORDER BY CASE WHEN a.image_id IS NULL THEN 0 WHEN a.status = 'pending' THEN 1 ELSE 2 END, i.id LIMIT ?",
      [ANALYSIS_VERSION, limit],
    );

    for (const image of images) {
      if (shouldStop()) break;
      await analyseOneImage(connection, image);
      processed += 1;
    }

    return {
      worked: processed > 0,
      more: await hasPendingVisualAnalysis(connection),
      processed,
    };
  } finally {
    if (locked) {
      try { await connection.execute('SELECT RELEASE_LOCK(?)', [ANALYSIS_LOCK]); } catch {}
    }
    connection.release();
  }
}

export {
  ANALYSIS_VERSION,
  MAX_PALETTE_COLORS,
  bucketForOklab,
  extractPaletteFromPixels,
  oklabToHex,
  runOneVisualAnalysisBatch,
  safeAnalysisError,
  srgbToOklab,
};
