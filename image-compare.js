'use strict';

const MIN_COMPARE_IMAGES = 2;
const MAX_COMPARE_IMAGES = 4;
const INVALID_COMPARE_SELECTION = 'Select between 2 and 4 distinct images to compare.';

function parseComparisonImageIds(value) {
  if (typeof value !== 'string') return { error: INVALID_COMPARE_SELECTION };

  const parts = value.split(',');
  if (parts.length < MIN_COMPARE_IMAGES || parts.length > MAX_COMPARE_IMAGES) {
    return { error: INVALID_COMPARE_SELECTION };
  }

  const ids = [];
  for (const part of parts) {
    const token = part.trim();
    if (!/^[1-9]\\d*$/.test(token)) return { error: INVALID_COMPARE_SELECTION };

    const id = Number(token);
    if (!Number.isSafeInteger(id) || ids.includes(id)) {
      return { error: INVALID_COMPARE_SELECTION };
    }
    ids.push(id);
  }

  return { value: ids };
}

async function loadComparisonRows(pool, imageIds) {
  if (!Array.isArray(imageIds) || imageIds.length < MIN_COMPARE_IMAGES || imageIds.length > MAX_COMPARE_IMAGES ||
      imageIds.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(imageIds).size !== imageIds.length) {
    return { error: INVALID_COMPARE_SELECTION };
  }

  const placeholders = imageIds.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT i.id, i.source_id, s.path AS source_path, i.relative_path, i.file_name, i.category, i.extension,
            i.size_bytes, i.modified_ns, i.width, i.height, i.mime_type, i.preview_status, i.preview_error
     FROM images i JOIN sources s ON s.id = i.source_id
     WHERE i.id IN (${placeholders}) AND s.visible = 1`,
    imageIds,
  );

  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  if (byId.size !== imageIds.length) {
    return { error: 'One or more selected images are no longer available. Refresh the gallery and try again.', status: 404 };
  }

  return { value: imageIds.map((id) => byId.get(id)) };
}

module.exports = {
  INVALID_COMPARE_SELECTION,
  MAX_COMPARE_IMAGES,
  MIN_COMPARE_IMAGES,
  loadComparisonRows,
  parseComparisonImageIds,
};
