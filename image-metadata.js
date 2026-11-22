'use strict';

const MAX_BULK_IMAGES = 200;
const TAG_NAME_LIMIT = 40;
const COLOR_LABELS = Object.freeze(['none', 'red', 'orange', 'yellow', 'green', 'blue', 'purple']);
const COLOR_LABEL_SET = new Set(COLOR_LABELS);

function normalizeTag(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > TAG_NAME_LIMIT || /[,;\u0000-\u001f]/.test(name)) return null;
  return name;
}

function parseImageIds(value) {
  let input = value;
  if (typeof input === 'string') {
    try { input = JSON.parse(input); } catch (_) { return { error: 'Choose one or more valid images.' }; }
  }
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_BULK_IMAGES) {
    return { error: 'Select between 1 and ' + MAX_BULK_IMAGES + ' images.' };
  }
  const ids = input.map(Number);
  if (ids.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) {
    return { error: 'Choose one or more valid images.' };
  }
  return { value: ids };
}

function validateBulkMetadata(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Choose valid metadata changes.' };
  const parsedIds = parseImageIds(input.image_ids);
  if (parsedIds.error) return parsedIds;

  let rating = null;
  if (input.rating !== undefined && input.rating !== null && input.rating !== '') {
    rating = Number(input.rating);
    if (!Number.isInteger(rating) || rating < 0 || rating > 5) return { error: 'Choose a rating from 0 to 5 stars.' };
  }

  let colorLabel = null;
  if (input.color_label !== undefined && input.color_label !== null && input.color_label !== '') {
    colorLabel = String(input.color_label);
    if (!COLOR_LABEL_SET.has(colorLabel)) return { error: 'Choose a valid colour label.' };
  }

  let favorite = null;
  if (input.favorite !== undefined && input.favorite !== null && input.favorite !== '') {
    const rawFavorite = String(input.favorite).toLowerCase();
    if (!['1', '0', 'true', 'false'].includes(rawFavorite)) return { error: 'Choose whether images should be favorites.' };
    favorite = rawFavorite === '1' || rawFavorite === 'true';
  }

  let tagAction = '';
  let tag = null;
  if (input.tag_action !== undefined && input.tag_action !== null && input.tag_action !== '') {
    tagAction = String(input.tag_action);
    if (!['add', 'remove'].includes(tagAction)) return { error: 'Choose whether to add or remove a tag.' };
    tag = normalizeTag(input.tag);
    if (!tag) return { error: 'Enter a tag between 1 and 40 characters without commas.' };
  }

  if (rating === null && colorLabel === null && favorite === null && !tagAction) {
    return { error: 'Choose a rating, colour label, favorite action, or tag action to apply.' };
  }

  return { value: { imageIds: parsedIds.value, rating, colorLabel, favorite, tagAction, tag } };
}

async function attachImageMetadata(pool, images) {
  if (!Array.isArray(images) || !images.length) return images || [];
  const ids = [...new Set(images.map((image) => Number(image.id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length) return images;

  const [rows] = await pool.execute(
    "SELECT i.id AS image_id, COALESCE(m.rating, 0) AS rating, COALESCE(m.color_label, 'none') AS color_label, COALESCE(m.is_favorite, 0) AS is_favorite, " +
    't.id AS tag_id, t.name AS tag_name ' +
    'FROM images i LEFT JOIN image_metadata m ON m.image_id = i.id ' +
    'LEFT JOIN image_tags it ON it.image_id = i.id LEFT JOIN tags t ON t.id = it.tag_id ' +
    'WHERE i.id IN (' + ids.map(() => '?').join(',') + ') ORDER BY t.name COLLATE utf8mb4_unicode_ci',
    ids,
  );
  const byId = new Map();
  for (const row of rows) {
    const id = Number(row.image_id);
    if (!byId.has(id)) {
      byId.set(id, {
        rating: Number(row.rating) || 0,
        color_label: COLOR_LABEL_SET.has(row.color_label) ? row.color_label : 'none',
        is_favorite: Boolean(row.is_favorite),
        tags: [],
      });
    }
    if (row.tag_id !== null && row.tag_id !== undefined) {
      byId.get(id).tags.push({ id: Number(row.tag_id), name: row.tag_name });
    }
  }

  for (const image of images) {
    const metadata = byId.get(Number(image.id)) || { rating: 0, color_label: 'none', is_favorite: false, tags: [] };
    image.rating = metadata.rating;
    image.color_label = metadata.color_label;
    image.is_favorite = metadata.is_favorite;
    image.tags = metadata.tags;
  }
  return images;
}

async function applyBulkMetadata(pool, changes) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const marks = changes.imageIds.map(() => '?').join(',');
    const [available] = await connection.execute(
      'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id ' +
      'WHERE s.visible = 1 AND i.id IN (' + marks + ') FOR UPDATE',
      changes.imageIds,
    );
    const availableIds = new Set(available.map((row) => Number(row.id)));
    if (availableIds.size !== changes.imageIds.length) {
      await connection.rollback();
      return { error: 'One or more selected images are no longer available. Refresh the gallery and try again.', status: 409 };
    }

    const favoriteChanged = changes.favorite === true || changes.favorite === false;
    if (changes.rating !== null || changes.colorLabel !== null || favoriteChanged) {
      const rating = changes.rating === null ? 0 : changes.rating;
      const label = changes.colorLabel === null ? 'none' : changes.colorLabel;
      const favorite = favoriteChanged ? Number(changes.favorite) : 0;
      const updates = [];
      if (changes.rating !== null) updates.push('rating = VALUES(rating)');
      if (changes.colorLabel !== null) updates.push('color_label = VALUES(color_label)');
      if (favoriteChanged) updates.push('is_favorite = VALUES(is_favorite)');
      await connection.query(
        'INSERT INTO image_metadata (image_id, rating, color_label, is_favorite) VALUES ? ' +
        'ON DUPLICATE KEY UPDATE ' + updates.join(', '),
        [changes.imageIds.map((imageId) => [imageId, rating, label, favorite])],
      );
    }

    if (changes.tagAction === 'add') {
      await connection.execute('INSERT IGNORE INTO tags (name) VALUES (?)', [changes.tag]);
      const [tagRows] = await connection.execute('SELECT id FROM tags WHERE name = ?', [changes.tag]);
      if (!tagRows.length) throw new Error('The tag could not be created.');
      const tagId = Number(tagRows[0].id);
      await connection.query(
        'INSERT IGNORE INTO image_tags (image_id, tag_id) VALUES ?',
        [changes.imageIds.map((imageId) => [imageId, tagId])],
      );
    } else if (changes.tagAction === 'remove') {
      const [tagRows] = await connection.execute('SELECT id FROM tags WHERE name = ?', [changes.tag]);
      if (tagRows.length) {
        const tagId = Number(tagRows[0].id);
        await connection.execute(
          'DELETE FROM image_tags WHERE tag_id = ? AND image_id IN (' + marks + ')',
          [tagId, ...changes.imageIds],
        );
        await connection.execute(
          'DELETE FROM tags WHERE id = ? AND NOT EXISTS (SELECT 1 FROM image_tags WHERE tag_id = ?)',
          [tagId, tagId],
        );
      }
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }

  const updated = await attachImageMetadata(pool, changes.imageIds.map((id) => ({ id })));
  return { images: updated };
}

async function tagCatalogue(pool, activeSourceIds = []) {
  const sourceIds = [...new Set((Array.isArray(activeSourceIds) ? activeSourceIds : [])
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!sourceIds.length) return [];

  const [rows] = await pool.execute(
    'SELECT t.id, t.name, COUNT(it.image_id) AS image_count ' +
    'FROM tags t ' +
    'JOIN image_tags it ON it.tag_id = t.id ' +
    'JOIN images i ON i.id = it.image_id ' +
    'JOIN sources s ON s.id = i.source_id ' +
    'WHERE s.visible = 1 AND i.source_id IN (' + sourceIds.map(() => '?').join(',') + ') ' +
    'GROUP BY t.id, t.name ORDER BY t.name COLLATE utf8mb4_unicode_ci',
    sourceIds,
  );
  return rows.map((row) => ({ id: Number(row.id), name: row.name, image_count: Number(row.image_count) }));
}

function registerImageMetadataRoutes(app, deps) {
  const { pool, requireCsrf } = deps;
  app.post('/images/metadata/bulk', requireCsrf, async (req, res, next) => {
    const validated = validateBulkMetadata(req.body);
    if (validated.error) return res.status(400).json({ error: validated.error });
    try {
      const result = await applyBulkMetadata(pool, validated.value);
      if (result.error) return res.status(result.status).json({ error: result.error });
      return res.json({ success: true, images: result.images });
    } catch (error) {
      return next(error);
    }
  });
}

module.exports = {
  COLOR_LABELS,
  MAX_BULK_IMAGES,
  applyBulkMetadata,
  attachImageMetadata,
  normalizeTag,
  parseImageIds,
  registerImageMetadataRoutes,
  tagCatalogue,
  validateBulkMetadata,
};
