'use strict';

const { buildImageSearch } = require('./search');
const { COLOR_LABELS, attachImageMetadata, tagCatalogue } = require('./image-metadata');

const NAME_LIMIT = 80;
const DESCRIPTION_LIMIT = 500;
const QUERY_LIMIT = 160;
const CATEGORY_LIMIT = 255;
const EXTENSIONS = new Set(['JPG', 'JPEG', 'PNG', 'WEBP', 'GIF', 'BMP', 'AVIF']);
const SORT_ORDERS = Object.freeze({
  name: 'i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC',
  name_desc: 'i.file_name COLLATE utf8mb4_unicode_ci DESC, i.relative_path COLLATE utf8mb4_unicode_ci ASC',
  changed: 'i.modified_ns DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC',
  size: 'i.size_bytes DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC',
});

function emptyFilters() {
  return {
    query: '',
    category: '',
    extension: '',
    source_id: null,
    project_id: null,
    tag_id: null,
    min_rating: null,
    color_label: '',
    favorites_only: false,
    min_width: null,
    max_width: null,
    min_height: null,
    max_height: null,
    modified_within_days: null,
    min_size_mb: null,
    max_size_mb: null,
    sort: 'name',
  };
}

function optionalNumber(input, key, { min, max, integer = false } = {}) {
  const raw = input[key];
  if (raw === undefined || raw === null || raw === '') return { value: null };
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
    return { error: 'Enter a valid value for ' + key.replaceAll('_', ' ') + '.' };
  }
  return { value };
}

function optionalId(input, key) {
  const raw = input[key];
  if (raw === undefined || raw === null || raw === '') return { value: null };
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) return { error: 'Choose a valid ' + key.replaceAll('_', ' ') + '.' };
  return { value };
}

function validateFilters(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Choose valid collection rules.' };
  const query = input.query === undefined || input.query === null ? '' : String(input.query).trim();
  const category = input.category === undefined || input.category === null ? '' : String(input.category).trim();
  const extension = input.extension === undefined || input.extension === null ? '' : String(input.extension).trim().toUpperCase();
  const sort = input.sort === undefined || input.sort === null || input.sort === '' ? 'name' : String(input.sort);
  const colorLabel = input.color_label === undefined || input.color_label === null ? '' : String(input.color_label);
  const rawFavoritesOnly = input.favorites_only;
  const favoritesOnlyText = rawFavoritesOnly === undefined || rawFavoritesOnly === null || rawFavoritesOnly === ''
    ? '0' : String(rawFavoritesOnly).toLowerCase();
  if (!['0', '1', 'false', 'true', 'on'].includes(favoritesOnlyText)) return { error: 'Choose a valid favorites-only setting.' };
  const favoritesOnly = ['1', 'true', 'on'].includes(favoritesOnlyText);

  if (query.length > QUERY_LIMIT) return { error: 'Search text can be up to 160 characters.' };
  if (category.length > CATEGORY_LIMIT) return { error: 'Category names can be up to 255 characters.' };
  if (extension && !EXTENSIONS.has(extension)) return { error: 'Choose a supported image format.' };
  if (colorLabel && !COLOR_LABELS.includes(colorLabel)) return { error: 'Choose a valid colour label.' };
  if (!Object.hasOwn(SORT_ORDERS, sort)) return { error: 'Choose a valid sort order.' };

  const numericFields = {
    source_id: { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true },
    project_id: { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true },
    tag_id: { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true },
    min_rating: { min: 1, max: 5, integer: true },
    min_width: { min: 1, max: 100000, integer: true },
    max_width: { min: 1, max: 100000, integer: true },
    min_height: { min: 1, max: 100000, integer: true },
    max_height: { min: 1, max: 100000, integer: true },
    modified_within_days: { min: 1, max: 3650, integer: true },
    min_size_mb: { min: 0.01, max: 100000 },
    max_size_mb: { min: 0.01, max: 100000 },
  };
  const values = {};
  for (const [key, options] of Object.entries(numericFields)) {
    const parsed = key === 'source_id' || key === 'project_id' || key === 'tag_id'
      ? optionalId(input, key)
      : optionalNumber(input, key, options);
    if (parsed.error) return parsed;
    values[key] = parsed.value;
  }

  if (values.min_width !== null && values.max_width !== null && values.min_width > values.max_width) {
    return { error: 'Minimum width cannot be greater than maximum width.' };
  }
  if (values.min_height !== null && values.max_height !== null && values.min_height > values.max_height) {
    return { error: 'Minimum height cannot be greater than maximum height.' };
  }
  if (values.min_size_mb !== null && values.max_size_mb !== null && values.min_size_mb > values.max_size_mb) {
    return { error: 'Minimum file size cannot be greater than maximum file size.' };
  }

  return {
    value: {
      query,
      category,
      extension,
      ...values,
      color_label: colorLabel,
      favorites_only: favoritesOnly,
      sort,
    },
  };
}

function validateSmartCollection(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Enter valid collection details.' };
  if (typeof input.name !== 'string') return { error: 'Enter a collection name.' };
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) return { error: 'Enter a collection name.' };
  if (name.length > NAME_LIMIT) return { error: 'Collection names can be up to 80 characters.' };
  const description = input.description === undefined || input.description === null ? '' : String(input.description).trim();
  if (description.length > DESCRIPTION_LIMIT) return { error: 'Descriptions can be up to 500 characters.' };
  const filters = validateFilters(input);
  if (filters.error) return filters;
  return { value: { name, description, filters: filters.value } };
}

function parseStoredFilters(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    const result = validateFilters(parsed);
    return result.error ? emptyFilters() : result.value;
  } catch (_) {
    return emptyFilters();
  }
}

function buildSmartCollectionQuery(filtersValue, activeSourceIds, now = Date.now()) {
  const filtersResult = validateFilters(filtersValue);
  const filters = filtersResult.error ? emptyFilters() : filtersResult.value;
  const sourceIds = [...new Set((Array.isArray(activeSourceIds) ? activeSourceIds : [])
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!sourceIds.length) {
    return { whereSql: '1 = 0', whereValues: [], orderBy: SORT_ORDERS[filters.sort], orderValues: [] };
  }

  const conditions = ['s.visible = 1', 'i.source_id IN (' + sourceIds.map(() => '?').join(',') + ')'];
  const values = [...sourceIds];
  if (filters.category) {
    conditions.push('i.category = ?');
    values.push(filters.category);
  }
  if (filters.extension) {
    conditions.push('i.extension = ?');
    values.push(filters.extension);
  }
  if (filters.source_id !== null) {
    conditions.push('i.source_id = ?');
    values.push(filters.source_id);
  }
  if (filters.project_id !== null) {
    conditions.push('EXISTS (SELECT 1 FROM project_images pi WHERE pi.image_id = i.id AND pi.project_id = ?)');
    values.push(filters.project_id);
  }
  if (filters.tag_id !== null) {
    conditions.push('EXISTS (SELECT 1 FROM image_tags it WHERE it.image_id = i.id AND it.tag_id = ?)');
    values.push(filters.tag_id);
  }
  if (filters.min_rating !== null) {
    conditions.push('EXISTS (SELECT 1 FROM image_metadata im WHERE im.image_id = i.id AND im.rating >= ?)');
    values.push(filters.min_rating);
  }
  if (filters.color_label) {
    conditions.push("COALESCE((SELECT im.color_label FROM image_metadata im WHERE im.image_id = i.id), 'none') = ?");
    values.push(filters.color_label);
  }
  if (filters.favorites_only) {
    conditions.push('EXISTS (SELECT 1 FROM image_metadata im WHERE im.image_id = i.id AND im.is_favorite = 1)');
  }
  if (filters.min_width !== null) {
    conditions.push('i.width >= ?');
    values.push(filters.min_width);
  }
  if (filters.max_width !== null) {
    conditions.push('i.width > 0 AND i.width <= ?');
    values.push(filters.max_width);
  }
  if (filters.min_height !== null) {
    conditions.push('i.height >= ?');
    values.push(filters.min_height);
  }
  if (filters.max_height !== null) {
    conditions.push('i.height > 0 AND i.height <= ?');
    values.push(filters.max_height);
  }
  if (filters.min_size_mb !== null) {
    conditions.push('i.size_bytes >= ?');
    values.push(String(Math.round(filters.min_size_mb * 1000000)));
  }
  if (filters.max_size_mb !== null) {
    conditions.push('i.size_bytes <= ?');
    values.push(String(Math.round(filters.max_size_mb * 1000000)));
  }
  if (filters.modified_within_days !== null) {
    const cutoffNs = BigInt(Math.floor(now - filters.modified_within_days * 86400000)) * 1000000n;
    conditions.push('i.modified_ns >= ?');
    values.push(cutoffNs.toString());
  }

  const imageSearch = filters.query ? buildImageSearch(filters.query) : null;
  if (imageSearch) conditions.push(imageSearch.condition);
  if (imageSearch) values.push(...imageSearch.whereValues);

  return {
    whereSql: conditions.join(' AND '),
    whereValues: values,
    orderBy: (imageSearch ? imageSearch.orderBy + ', ' : '') + SORT_ORDERS[filters.sort],
    orderValues: imageSearch ? imageSearch.orderValues : [],
  };
}

function collectionRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description || '',
    filters: parseStoredFilters(row.filters_json),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function filterSummary(filters, options) {
  const summary = [];
  if (filters.query) summary.push({ label: 'Name or path', value: filters.query });
  if (filters.category) summary.push({ label: 'Category', value: filters.category });
  if (filters.extension) summary.push({ label: 'Format', value: filters.extension });
  if (filters.source_id !== null) {
    const source = options.sources.find((item) => item.id === filters.source_id);
    summary.push({ label: 'Folder', value: source ? source.path : 'Unavailable folder' });
  }
  if (filters.project_id !== null) {
    const project = options.projects.find((item) => item.id === filters.project_id);
    summary.push({ label: 'Project', value: project ? project.name : 'Unavailable project' });
  }
  if (filters.tag_id !== null) {
    const tag = options.tags.find((item) => item.id === filters.tag_id);
    summary.push({ label: 'Tag', value: tag ? tag.name : 'Unavailable tag' });
  }
  if (filters.min_rating !== null) summary.push({ label: 'Rating', value: filters.min_rating + '+ stars' });
  if (filters.color_label) summary.push({ label: 'Colour label', value: filters.color_label === 'none' ? 'No label' : filters.color_label });
  if (filters.favorites_only) summary.push({ label: 'Favorites', value: 'Favorites only' });
  const dimensions = [];
  if (filters.min_width !== null) dimensions.push('width ≥ ' + filters.min_width + ' px');
  if (filters.max_width !== null) dimensions.push('width ≤ ' + filters.max_width + ' px');
  if (filters.min_height !== null) dimensions.push('height ≥ ' + filters.min_height + ' px');
  if (filters.max_height !== null) dimensions.push('height ≤ ' + filters.max_height + ' px');
  if (dimensions.length) summary.push({ label: 'Dimensions', value: dimensions.join(' · ') });
  if (filters.modified_within_days !== null) summary.push({ label: 'Changed', value: 'Within ' + filters.modified_within_days + ' days' });
  if (filters.min_size_mb !== null || filters.max_size_mb !== null) {
    const min = filters.min_size_mb === null ? 'Any' : filters.min_size_mb + ' MB';
    const max = filters.max_size_mb === null ? 'Any' : filters.max_size_mb + ' MB';
    summary.push({ label: 'File size', value: min + ' – ' + max });
  }
  return summary;
}

function registerSmartCollectionRoutes(app, deps) {
  const { pool, PAGE_SIZE, pageData, imageView, sourceRecords, isHtmx, requireCsrf, csrfToken, nunjucks, renderAppShell } = deps;

  async function sidebarData() {
    const [rows] = await pool.query('SELECT id, name FROM smart_collections ORDER BY name COLLATE utf8mb4_unicode_ci, id');
    return rows.map((row) => ({ id: Number(row.id), name: row.name }));
  }

  app.locals.smartCollectionSidebarData = sidebarData;

  async function filterOptions() {
    const sources = (await sourceRecords()).filter((source) => source.visible && source.available);
    const sourceIds = sources.map((source) => source.id);
    let categories = [];
    if (sourceIds.length) {
      const [rows] = await pool.query(
        'SELECT DISTINCT category FROM images WHERE source_id IN (' + sourceIds.map(() => '?').join(',') + ') ORDER BY category COLLATE utf8mb4_unicode_ci',
        sourceIds,
      );
      categories = rows.map((row) => row.category);
    }
    const [projectRows] = await pool.query('SELECT id, name FROM projects ORDER BY name COLLATE utf8mb4_unicode_ci, id');
    const projects = projectRows.map((row) => ({ id: Number(row.id), name: row.name }));
    const tags = await tagCatalogue(pool, sourceIds);
    return { sources, categories, projects, tags };
  }

  function renderSidebar(req, activeId = null, outOfBand = false, collections = null) {
    return nunjucks.render('smart-collection-sidebar-list.html', {
      smart_collections_sidebar: collections || [],
      active_smart_collection_id: activeId,
      csrf_token: csrfToken(req),
      sidebar_oob: outOfBand,
    });
  }

  async function pageShellData() {
    return pageData();
  }

  async function renderForm(req, res, collection, filters, error = '', status = 200) {
    const options = await filterOptions();
    const page = await pageShellData();
    const selectedSourceId = Number(filters?.source_id) || null;
    const selectedProjectId = Number(filters?.project_id) || null;
    const selectedTagId = Number(filters?.tag_id) || null;
    const region = nunjucks.render('smart-collection-form.html', {
      collection,
      filters,
      options,
      form_error: error,
      form_name: req.body?.name ?? (collection ? collection.name : ''),
      form_description: req.body?.description ?? (collection ? collection.description : ''),
      missing_source_id: selectedSourceId !== null && !options.sources.some((source) => source.id === selectedSourceId),
      missing_project_id: selectedProjectId !== null && !options.projects.some((project) => project.id === selectedProjectId),
      missing_tag_id: selectedTagId !== null && !options.tags.some((tag) => tag.id === selectedTagId),
      csrf_token: csrfToken(req),
    });
    if (isHtmx(req)) {
      return res.status(status).set('Vary', 'HX-Request').send(
        region + renderSidebar(req, collection ? collection.id : null, true, await sidebarData()),
      );
    }
    return renderAppShell(res, req, page, region, {
      active_smart_collection_id: collection ? collection.id : null,
    });
  }

  async function getCollection(id) {
    const [rows] = await pool.execute(
      'SELECT id, name, description, filters_json, created_at, updated_at FROM smart_collections WHERE id = ?',
      [id],
    );
    return rows[0] ? collectionRow(rows[0]) : null;
  }

  async function collectionPage(collection, offsetValue = 0) {
    const filters = collection.filters;
    const sources = (await sourceRecords()).filter((source) => source.visible && source.available);
    const sourceIds = sources.map((source) => source.id);
    const query = buildSmartCollectionQuery(filters, sourceIds);
    const fromWhere = 'FROM images i JOIN sources s ON s.id = i.source_id WHERE ' + query.whereSql;
    const [countRows] = await pool.execute('SELECT COUNT(*) AS count ' + fromWhere, query.whereValues);
    const total = Number(countRows[0]?.count || 0);
    const offset = Math.min(Math.max(0, Math.trunc(Number(offsetValue) || 0)), Math.max(0, total - 1));
    const [rows] = total
      ? await pool.execute(
        'SELECT i.id, i.source_id, s.path AS source_path, i.relative_path, i.file_name, i.category, i.extension, ' +
        'i.size_bytes, i.modified_ns, i.width, i.height ' + fromWhere +
        ' ORDER BY ' + query.orderBy + ' LIMIT ? OFFSET ?',
        [...query.whereValues, ...query.orderValues, PAGE_SIZE + 1, offset],
      )
      : [[]];
    const hasMore = rows.length > PAGE_SIZE;
    const images = await attachImageMetadata(pool, await Promise.all(rows.slice(0, PAGE_SIZE).map(async (row) => {
      const image = await imageView(row, filters.query, filters.category, offset, filters.sort);
      image.detail_url = '/images/' + image.id + '?smart_collection_id=' + collection.id;
      return image;
    })));
    const nextOffset = offset + images.length;
    const nextHref = hasMore ? '/smart-collections/' + collection.id + '/more?offset=' + nextOffset : '';
    return {
      heading: collection.name,
      subheading: collection.description || 'Automatically updated from your saved rules.',
      total,
      images,
      offset,
      has_more: hasMore,
      next_href: nextHref,
      sort: filters.sort,
    };
  }

  async function renderCollection(req, res, collection, offset = 0) {
    const page = await collectionPage(collection, offset);
    const options = await filterOptions();
    const summary = filterSummary(collection.filters, options);
    const region = nunjucks.render('smart-collection.html', {
      collection,
      page,
      filter_summary: summary,
      csrf_token: csrfToken(req),
    });
    if (isHtmx(req)) {
      const collections = await sidebarData();
      return res.set('Vary', 'HX-Request').send(
        region + renderSidebar(req, collection.id, true, collections),
      );
    }
    const shellPage = await pageShellData();
    return renderAppShell(res, req, shellPage, region, {
      active_smart_collection_id: collection.id,
    });
  }

  async function smartCollectionImageIds(collectionId) {
    const collection = await getCollection(collectionId);
    if (!collection) return [];
    const sources = (await sourceRecords()).filter((source) => source.visible && source.available);
    const query = buildSmartCollectionQuery(collection.filters, sources.map((source) => source.id));
    const [rows] = await pool.execute(
      'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id WHERE ' +
      query.whereSql + ' ORDER BY ' + query.orderBy,
      [...query.whereValues, ...query.orderValues],
    );
    return rows.map((row) => Number(row.id));
  }

  app.get('/smart-collections/new', async (req, res, next) => {
    try {
      return renderForm(req, res, null, emptyFilters());
    } catch (error) {
      return next(error);
    }
  });

  app.post('/smart-collections', requireCsrf, async (req, res, next) => {
    const validated = validateSmartCollection(req.body);
    if (validated.error) return renderForm(req, res, null, req.body, validated.error, 400);
    try {
      const [result] = await pool.execute(
        'INSERT INTO smart_collections (name, description, filters_json) VALUES (?, ?, ?)',
        [validated.value.name, validated.value.description, JSON.stringify(validated.value.filters)],
      );
      return res.redirect(303, '/smart-collections/' + result.insertId);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return renderForm(req, res, null, validated.value.filters, 'A smart collection with that name already exists.', 409);
      return next(error);
    }
  });

  app.get('/smart-collections/:collectionId/edit', async (req, res, next) => {
    const id = Number(req.params.collectionId);
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(404);
    try {
      const collection = await getCollection(id);
      if (!collection) return res.sendStatus(404);
      return renderForm(req, res, collection, collection.filters);
    } catch (error) {
      return next(error);
    }
  });

  app.post('/smart-collections/:collectionId', requireCsrf, async (req, res, next) => {
    const id = Number(req.params.collectionId);
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(404);
    const validated = validateSmartCollection(req.body);
    try {
      const existing = await getCollection(id);
      if (!existing) return res.sendStatus(404);
      if (validated.error) return renderForm(req, res, existing, req.body, validated.error, 400);
      await pool.execute(
        'UPDATE smart_collections SET name = ?, description = ?, filters_json = ? WHERE id = ?',
        [validated.value.name, validated.value.description, JSON.stringify(validated.value.filters), id],
      );
      return res.redirect(303, '/smart-collections/' + id);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        const existing = await getCollection(id).catch(() => null);
        return renderForm(req, res, existing, req.body, 'A smart collection with that name already exists.', 409);
      }
      return next(error);
    }
  });

  app.post('/smart-collections/:collectionId/remove', requireCsrf, async (req, res, next) => {
    const id = Number(req.params.collectionId);
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(404);
    try {
      const [result] = await pool.execute('DELETE FROM smart_collections WHERE id = ?', [id]);
      if (!result.affectedRows) return res.sendStatus(404);
      return res.redirect(303, '/');
    } catch (error) {
      return next(error);
    }
  });

  app.get('/smart-collections/:collectionId/more', async (req, res, next) => {
    const id = Number(req.params.collectionId);
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(404);
    try {
      const collection = await getCollection(id);
      if (!collection) return res.sendStatus(404);
      if (!isHtmx(req)) return res.redirect('/smart-collections/' + id);
      const page = await collectionPage(collection, req.query.offset);
      return res.set('Vary', 'HX-Request').render('gallery_more.html', { page });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/smart-collections/:collectionId', async (req, res, next) => {
    const id = Number(req.params.collectionId);
    if (!Number.isSafeInteger(id) || id < 1) return res.sendStatus(404);
    try {
      const collection = await getCollection(id);
      if (!collection) return res.sendStatus(404);
      return renderCollection(req, res, collection, req.query.offset);
    } catch (error) {
      return next(error);
    }
  });

  return { smartCollectionImageIds };
}

module.exports = {
  buildSmartCollectionQuery,
  emptyFilters,
  parseStoredFilters,
  validateFilters,
  validateSmartCollection,
  registerSmartCollectionRoutes,
};
