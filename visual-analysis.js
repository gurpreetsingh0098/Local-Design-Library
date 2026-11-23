'use strict';

const fs = require('node:fs/promises');
const { pool } = require('./database');
const { imagePathFor } = require('./scanner');
const { createColorSample } = require('./image-formats');

const ANALYSIS_VERSION = 1;
const MAX_PALETTE_COLORS = 5;
const configuredBatchSize = Number(process.env.VISUAL_ANALYSIS_BATCH_SIZE || 5);
const ANALYSIS_BATCH_SIZE = Number.isFinite(configuredBatchSize)
  ? Math.min(12, Math.max(1, Math.trunc(configuredBatchSize)))
  : 5;
const ANALYSIS_LOCK = 'local-design-library-visual-analysis';
const STALE_RUNNING_MINUTES = 15;
const FAILED_RETRY_HOURS = 24;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function srgbToLinear(value) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value) {
  const bounded = clamp(value, 0, 1);
  return bounded <= 0.0031308
    ? 12.92 * bounded
    : 1.055 * (bounded ** (1 / 2.4)) - 0.055;
}

function srgbToOklab(red, green, blue) {
  const r = srgbToLinear(clamp(red, 0, 255) / 255);
  const g = srgbToLinear(clamp(green, 0, 255) / 255);
  const b = srgbToLinear(clamp(blue, 0, 255) / 255);

  const l = (0.4122214708 * r) + (0.5363325363 * g) + (0.0514459929 * b);
  const m = (0.2119034982 * r) + (0.6806995451 * g) + (0.1073969566 * b);
  const s = (0.0883024619 * r) + (0.2817188376 * g) + (0.6299787005 * b);

  const lRoot = Math.cbrt(l);
  const mRoot = Math.cbrt(m);
  const sRoot = Math.cbrt(s);

  return {
    l: (0.2104542553 * lRoot) + (0.7936177850 * mRoot) - (0.0040720468 * sRoot),
    a: (1.9779984951 * lRoot) - (2.4285922050 * mRoot) + (0.4505937099 * sRoot),
    b: (0.0259040371 * lRoot) + (0.7827717662 * mRoot) - (0.8086757660 * sRoot),
  };
}

function oklabToHex(lab) {
  const lRoot = lab.l + (0.3963377774 * lab.a) + (0.2158037573 * lab.b);
  const mRoot = lab.l - (0.1055613458 * lab.a) - (0.0638541728 * lab.b);
  const sRoot = lab.l - (0.0894841775 * lab.a) - (1.2914855480 * lab.b);

  const l = lRoot ** 3;
  const m = mRoot ** 3;
  const s = sRoot ** 3;

  const red = linearToSrgb((4.0767416621 * l) - (3.3077115913 * m) + (0.2309699292 * s));
  const green = linearToSrgb((-1.2684380046 * l) + (2.6097574011 * m) - (0.3413193965 * s));
  const blue = linearToSrgb((-0.0041960863 * l) - (0.7034186147 * m) + (1.7076147010 * s));

  return '#' + [red, green, blue]
    .map((channel) => Math.round(clamp(channel, 0, 1) * 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function bucketForOklab(lab) {
  const lBin = Math.min(15, Math.floor(clamp(lab.l, 0, 1 - Number.EPSILON) * 16));
  const aBin = Math.min(15, Math.floor(clamp((lab.a + 0.4) / 0.8, 0, 1 - Number.EPSILON) * 16));
  const bBin = Math.min(15, Math.floor(clamp((lab.b + 0.4) / 0.8, 0, 1 - Number.EPSILON) * 16));
  return (lBin * 256) + (aBin * 16) + bBin;
}

function labDistanceSquared(left, right) {
  const dl = left.l - right.l;
  const da = left.a - right.a;
  const db = left.b - right.b;
  return (dl * dl) + (da * da) + (db * db);
}

function colorBinsFromPixels(sample) {
  if (!sample || !sample.data || !Number.isInteger(sample.channels)
      || sample.channels < 3 || !Number.isInteger(sample.width) || !Number.isInteger(sample.height)
      || sample.width < 1 || sample.height < 1) {
    throw new TypeError('A valid RGB or RGBA pixel sample is required.');
  }

  const expectedBytes = sample.width * sample.height * sample.channels;
  if (sample.data.length !== expectedBytes) {
    throw new RangeError('The pixel sample length does not match its dimensions.');
  }

  const bins = new Map();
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

  const points = [];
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

function extractPaletteFromPixels(sample, maxColors = MAX_PALETTE_COLORS) {
  const { points, totalWeight } = colorBinsFromPixels(sample);
  if (!points.length || totalWeight <= 0) return [];

  const limit = Math.min(MAX_PALETTE_COLORS, Math.max(1, Math.trunc(maxColors)), points.length);
  const centers = [{ l: points[0].l, a: points[0].a, b: points[0].b }];

  while (centers.length < limit) {
    let bestPoint = null;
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

  let clusters = [];
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const sums = centers.map(() => ({ l: 0, a: 0, b: 0, weight: 0 }));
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

function safeAnalysisError(error) {
  if (error?.code === 'UNSAFE_VECTOR') return 'This vector file contains active or external content.';
  if (error?.code === 'INVALID_VECTOR') return 'This vector file is invalid.';
  if (error?.code === 'PREVIEW_LIMIT') return 'The file exceeds the visual-analysis safety limit.';
  if (error?.code === 'PREVIEW_UNSUPPORTED') return 'No compatible renderer is available for this file.';
  if (error?.code === 'ANALYSIS_EMPTY') return 'The file did not contain visible pixels to analyse.';
  return 'Folio could not decode this file for colour analysis.';
}

async function hasPendingVisualAnalysis(connection) {
  const [rows] = await connection.execute(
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

async function analyseOneImage(connection, image) {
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
      const changed = new Error('Image changed after the last library scan.');
      changed.code = 'SOURCE_CHANGED';
      throw changed;
    }

    const sample = await createColorSample(imagePath);
    const palette = extractPaletteFromPixels(sample);
    if (!palette.length) {
      const empty = new Error('No visible pixels were present.');
      empty.code = 'ANALYSIS_EMPTY';
      throw empty;
    }

    const rows = palette.map((color) => [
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

async function runOneVisualAnalysisBatch({ batchSize = ANALYSIS_BATCH_SIZE } = {}) {
  const limit = Math.min(12, Math.max(1, Math.trunc(Number(batchSize) || ANALYSIS_BATCH_SIZE)));
  const connection = await pool.getConnection();
  let locked = false;
  let processed = 0;
  try {
    const [lockRows] = await connection.execute('SELECT GET_LOCK(?, 0) AS acquired', [ANALYSIS_LOCK]);
    locked = Number(lockRows[0]?.acquired) === 1;
    if (!locked) return { worked: false, more: true, processed: 0 };

    const [images] = await connection.execute(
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

module.exports = {
  ANALYSIS_VERSION,
  MAX_PALETTE_COLORS,
  bucketForOklab,
  extractPaletteFromPixels,
  oklabToHex,
  runOneVisualAnalysisBatch,
  safeAnalysisError,
  srgbToOklab,
};
