import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import express from 'express';
import nunjucks from 'nunjucks';
import cookieSession from 'cookie-session';
import type { NextFunction, Request, Response } from 'express';
import { csrfToken, requireCsrf, setFlash, takeFlashes } from './src/http/middleware/session.ts';
import { createAuthRouter } from './src/http/routes/auth.ts';
import { resolveProxySecuritySettings } from './src/security/trusted-proxy.ts';
import helmet from 'helmet';
import { readSecret } from './src/config/secrets.ts';
import { pool, seedDefaultSource, pathHash } from './src/database/database.ts';
import { registerProjectRoutes, PROJECT_DISPLAY_ORDER, projectColorStylesheetRules } from './src/projects/projects.ts';
import { requestScan, requestInitialScans, runOneBatch } from './src/catalog/scanner.ts';
import { scanProgressPercent } from './src/catalog/scan-progress.ts';
import { runOneVisualAnalysisBatch } from './src/catalog/visual-analysis.ts';
import { createThumbnail, previewFailureState, renderUnavailablePreview, mimeTypeForExtension } from './src/catalog/image-formats.ts';
import { buildImageSearch } from './src/catalog/search.ts';
import { buildKeysetOrderBy, buildKeysetPredicate, type KeysetColumn } from './src/catalog/keyset-navigation.ts';
import { buildGalleryPaginationItems } from './src/catalog/gallery-pagination.ts';
import { FILE_TYPES, FORMATS, RATIO_PRESETS, DEFAULT_GALLERY_COLOR_PALETTE, buildGalleryFilterWhere, countActiveGalleryFilters, normalizeGalleryFilters, serializeGalleryFilters, serializeQuickGalleryFilters } from './src/catalog/gallery-filters.ts';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type {
  DatabaseBigInt,
  GalleryCategoryCountRow,
  GalleryImageRow,
  ImageRecordRow,
  ImageIdRow,
  ProjectChoiceRow,
  ProjectColorRow,
  ProjectImageIdRow,
  ScanCountRow,
  ScanNoticeRow,
  ScanProgressRow,
  SourceCountRow,
  SourcePathVisibilityRow,
  SourceRecord,
  SourceSummaryRow,
  SourceVisibilityRow,
} from './types/database.ts';
import type { GalleryFileType, GalleryQuery, GallerySortOrder, NormalizedGalleryFilters } from './types/domain.ts';
import {
  parseBackupId,
  parseBackupJobId,
  parseIdempotencyKey,
  validateBackupScheduleInput,
  validateRetentionPolicy,
  type BackupJob,
  type BackupSchedule,
  type BackupSummary,
  type RetentionPolicy,
  type RetentionPreview,
} from './src/backups/backup-contracts.ts';
import {
  BackupManagementClient,
  BackupManagementClientError,
} from './src/backups/backup-management-client.ts';

const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(BASE_DIR, process.env.APP_DATA_DIR || 'data');
const VIEWS_DIR = path.join(BASE_DIR, 'views');
const PORT = Number(process.env.PORT || 5057);
const PAGE_SIZE = 80;

function galleryOffsetFromPage(value: unknown): number {
  const text = String(value ?? "");
  if (!/^\d{1,7}$/.test(text)) return 0;
  const page = Number(text);
  return Number.isSafeInteger(page) && page >= 1
    ? (Math.min(page, 1_000_000) - 1) * PAGE_SIZE
    : 0;
}
const MAX_FILTER_LENGTH = 160;
const MAX_SOURCE_PATH_LENGTH = 4096;
const SORT_ORDERS = Object.freeze({
  name: "i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC",
  name_desc: "i.file_name COLLATE utf8mb4_unicode_ci DESC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC",
  changed: "i.modified_ns DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC",
  size: "i.size_bytes DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC",
} satisfies Record<GallerySortOrder, string>);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const AUTH_PASSWORD_SECRET = readSecret('AUTH_PASSWORD');
const SESSION_SECRET_VALUE = readSecret('SESSION_SECRET');
const AUTH_REQUIRED = IS_PRODUCTION || process.env.AUTH_REQUIRED === 'true';
const BACKUP_MANAGER_URL = process.env.BACKUP_MANAGER_URL || '';
const BACKUP_MANAGER_TOKEN_CONFIGURED = process.env.BACKUP_MANAGER_TOKEN_FILE !== undefined
  || process.env.BACKUP_MANAGER_TOKEN !== undefined;
const BACKUP_MANAGER_TOKEN = BACKUP_MANAGER_TOKEN_CONFIGURED
  ? readSecret('BACKUP_MANAGER_TOKEN')
  : undefined;
if (Boolean(BACKUP_MANAGER_URL) !== Boolean(BACKUP_MANAGER_TOKEN)) {
  throw new Error('Configure BACKUP_MANAGER_URL and BACKUP_MANAGER_TOKEN_FILE together to enable Backup & Restore.');
}
const backupManager = BACKUP_MANAGER_URL && BACKUP_MANAGER_TOKEN
  ? new BackupManagementClient({ baseUrl: BACKUP_MANAGER_URL, token: BACKUP_MANAGER_TOKEN })
  : null;

const PROXY_SECURITY_SETTINGS = resolveProxySecuritySettings(process.env);
const IMAGE_ROOT = process.env.IMAGE_ROOT && path.isAbsolute(process.env.IMAGE_ROOT) ? path.resolve(process.env.IMAGE_ROOT) : null;
let localIndexer: Promise<void> | null = null;
let httpServer: Server | null = null;

if (IS_PRODUCTION && !IMAGE_ROOT) {
  throw new Error('Set IMAGE_ROOT to the mounted, read-only image library path.');
}
if (IS_PRODUCTION && (!AUTH_PASSWORD_SECRET || AUTH_PASSWORD_SECRET.length < 16)) {
  throw new Error('Set AUTH_PASSWORD_FILE to a file-backed password with at least 16 characters before production startup.');
}
if (IS_PRODUCTION && (!SESSION_SECRET_VALUE || SESSION_SECRET_VALUE.length < 32)) {
  throw new Error('Set SESSION_SECRET_FILE to a file-backed random value with at least 32 characters before production startup.');
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', PROXY_SECURITY_SETTINGS.trustProxy);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      styleSrc: ["'self'"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  referrerPolicy: { policy: 'no-referrer' },
}));
app.use(express.urlencoded({ extended: false, limit: '8kb' }));
app.use(cookieSession({
  name: 'ldl_session',
  keys: [SESSION_SECRET_VALUE || crypto.randomBytes(32).toString('hex')],
  maxAge: 12 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: PROXY_SECURITY_SETTINGS.sessionCookieSecure,
}));
app.use('/static', express.static(path.join(BASE_DIR, 'static'), {
  maxAge: IS_PRODUCTION ? '7d' : 0,
  etag: true,
  setHeaders: (res, filePath) => {
    if (!filePath.endsWith('.js')) return;
    // ES-module dependencies use stable sibling URLs, so each deployment must revalidate them.
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  },
}));

nunjucks.configure(VIEWS_DIR, { autoescape: true, express: app, noCache: !IS_PRODUCTION });

// Container health checks must remain available when the library itself requires sign-in.
app.get('/health', (_req, res) => res.set('Cache-Control', 'no-store').type('text').send('ok'));

function cleanFilter(value: unknown): string {
  return String(value || '').trim().slice(0, MAX_FILTER_LENGTH);
}

function cleanSort(value: unknown): GallerySortOrder {
  return typeof value === "string" && Object.hasOwn(SORT_ORDERS, value)
    ? value as GallerySortOrder
    : "name";
}

function formatSize(size: unknown): string {
  let value = Number(size || 0);
  for (const unit of ['B', 'KB', 'MB', 'GB', 'TB']) {
    if (value < 1024 || unit === 'TB') return unit === 'B' ? `${Math.round(value)} B` : `${(value).toFixed(1)} ${unit}`;
    value /= 1024;
  }
  return `${size} B`;
}

function queryHref(route: string, values: Record<string, unknown>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== '' && item !== null && item !== undefined) query.append(key, String(item));
      }
    } else if (value !== '' && value !== null && value !== undefined) {
      query.set(key, String(value));
    }
  }
  const suffix = query.toString();
  return suffix ? `${route}?${suffix}` : route;
}

app.use((req, res, next) => {
  if (!AUTH_REQUIRED || req.path === '/login' || req.path.startsWith('/static/')) return next();
  if (req.session?.authenticated) return next();
  if (req.method === 'GET' || req.method === 'HEAD') return res.redirect('/login');
  return res.status(401).send('Sign in to use the library.');
});

app.get('/project-colors.css', async (_req, res, next) => {
  try {
    const [rows] = await pool.query<ProjectColorRow[]>('SELECT id, color FROM projects');
    res.type('text/css').set('Cache-Control', 'no-store').send(projectColorStylesheetRules(rows));
  } catch (error) {
    next(error);
  }
});

app.use(createAuthRouter({
  authRequired: AUTH_REQUIRED,
  authPassword: AUTH_PASSWORD_SECRET,
  renderLogin: (_req, res, context) => res.render('login.html', context),
}));

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function normalizeSourcePath(value: unknown): Promise<string> {
  const input = String(value || '').trim();
  if (!input || input.length > MAX_SOURCE_PATH_LENGTH || !path.isAbsolute(input)) throw new Error('Enter a full path to an existing folder.');
  let realPath;
  try { realPath = await fs.realpath(input); } catch { throw new Error('That folder could not be opened.'); }
  let stat;
  try { stat = await fs.stat(realPath); } catch { throw new Error('That folder could not be opened.'); }
  if (!stat.isDirectory()) throw new Error('Choose an existing folder.');
  if (IS_PRODUCTION) {
    if (!IMAGE_ROOT) throw new Error('The mounted image folder is unavailable.');
    let root: string;
    try { root = await fs.realpath(IMAGE_ROOT); } catch { throw new Error('The mounted image folder is unavailable.'); }
    if (!isInside(root, realPath)) throw new Error('Choose a folder inside the mounted /library directory.');
  }
  return realPath;
}

async function sourceRecords(): Promise<SourceRecord[]> {
  const [rows] = await pool.query<SourceSummaryRow[]>(
    `SELECT s.id, s.path, s.visible, COUNT(i.id) AS image_count
     FROM sources s LEFT JOIN images i ON i.source_id = s.id
     GROUP BY s.id ORDER BY s.id`,
  );
  return Promise.all(rows.map(async (row) => {
    let available = false;
    try { available = (await fs.stat(row.path)).isDirectory(); } catch {}
    return { ...row, id: Number(row.id), visible: Boolean(row.visible), image_count: Number(row.image_count), available };
  }));
}

function imageModifiedAtIso(modifiedNs: string | null | undefined): string {
  if (modifiedNs == null || modifiedNs === '') return '';
  try {
    const milliseconds = Number(BigInt(modifiedNs) / 1_000_000n);
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  } catch {
    return '';
  }
}

interface ImageProjectChoice {
  id: number;
  name: string;
  color: string;
  already_added: boolean;
}

interface ImageView extends Record<string, unknown> {
  id: number;
  source_id: number;
  projects?: ImageProjectChoice[];
  has_available_projects?: boolean;
  current_project_id?: number | null;
  previous_url?: string;
  previous_request_url?: string;
  next_url?: string;
  next_request_url?: string;
}

interface GalleryPageData extends Record<string, unknown> {
  q: string;
  category: string;
  sort: GallerySortOrder;
  offset: number;
  images: ImageView[];
  has_more: boolean;
  filter_state: NormalizedGalleryFilters;
}

interface ImageNavigation {
  previous_url: string;
  previous_request_url: string;
  next_url: string;
  next_request_url: string;
}

interface ProjectImageNavigationCursorRow extends RowDataPacket {
  image_id: DatabaseBigInt;
  sort_order: number;
  added_at: Date;
}

interface GalleryNavigationTargetRow extends RowDataPacket {
  id: DatabaseBigInt;
  search_rank?: number | string;
}

async function imageView(
  row: ImageRecordRow,
  q = '',
  category = '',
  offset = 0,
  sort: string = 'name',
  projectId: number | null = null,
  filterState: NormalizedGalleryFilters | null = null,
): Promise<ImageView> {
  const filterParams = filterState ? serializeGalleryFilters(filterState) : {};
  return {
    id: Number(row.id),
    source_id: Number(row.source_id),
    source_path: row.source_path,
    relative_path: row.relative_path,
    file_name: row.file_name,
    category: row.category,
    extension: row.extension,
    size_label: formatSize(row.size_bytes),
    modified_at_iso: imageModifiedAtIso(row.modified_ns),
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    mime_type: row.mime_type || mimeTypeForExtension(row.extension),
    preview_status: row.preview_status || 'pending',
    preview_error: row.preview_error || '',
    thumbnail_url: '/thumbnails/' + row.id,
    file_url: '/media/' + row.id,
    detail_url: queryHref('/images/' + row.id, {
      q, category, page: Math.floor(offset / PAGE_SIZE) + 1, sort: sort === 'name' ? '' : sort, project_id: projectId || '',
    }),
    detail_request_url: queryHref('/images/' + row.id, {
      q, category, page: Math.floor(offset / PAGE_SIZE) + 1, sort: sort === 'name' ? '' : sort,
      project_id: projectId || '', ...filterParams,
    }),
  };
}

async function scanSummary() {
  const [all] = await pool.query<ScanCountRow[]>(
    "SELECT COUNT(*) AS running FROM scan_state st JOIN sources s ON s.id = st.source_id WHERE st.status IN ('pending','running') AND s.visible = 1",
  );
  const [progressRows] = await pool.query<ScanProgressRow[]>(
    `SELECT st.status, st.processed, st.discovered, st.queue_built
     FROM scan_state st JOIN sources s ON s.id = st.source_id
     WHERE st.status IN ('pending','running') AND s.visible = 1
     ORDER BY CASE st.status WHEN 'running' THEN 0 ELSE 1 END, st.source_id LIMIT 1`,
  );
  const [warnings] = await pool.query<ScanNoticeRow[]>("SELECT st.scan_id, st.last_error, UNIX_TIMESTAMP(st.updated_at) * 1000 AS warning_at FROM scan_state st JOIN sources s ON s.id = st.source_id WHERE st.status = 'complete' AND st.warning = 1 AND s.visible = 1 ORDER BY st.updated_at DESC LIMIT 1");
  const [errors] = await pool.query<ScanNoticeRow[]>("SELECT st.scan_id, st.last_error, UNIX_TIMESTAMP(st.updated_at) * 1000 AS error_at FROM scan_state st JOIN sources s ON s.id = st.source_id WHERE st.status = 'error' AND s.visible = 1 ORDER BY st.updated_at DESC LIMIT 1");
  const progress = progressRows[0];
  const processed = progress?.processed ?? 0;
  const discovered = progress?.discovered ?? 0;
  const queueBuilt = progress?.status === 'running' && Boolean(progress.queue_built);
  const progressPercent = progress ? scanProgressPercent(processed, discovered, queueBuilt) : null;
  const progressLabel = !progress
    ? 'Preparing folder scan…'
    : progress.status === 'pending'
      ? 'Waiting for the next folder to be scanned'
      : queueBuilt
        ? `Processing ${processed.toLocaleString()} of ${discovered.toLocaleString()} images in this folder`
        : discovered > 0
          ? `Discovering image files · ${discovered.toLocaleString()} found in this folder`
          : 'Discovering image files in this folder';
  return {
    indexing: Number(all[0].running) > 0,
    progressPercent,
    progressLabel,
    warning: warnings.length > 0,
    error: errors[0]?.last_error || '',
    warningText: warnings[0]?.last_error || 'Some folders or images could not be read. Existing index entries were kept.',
    warningId: warnings[0]?.scan_id || '',
    errorId: errors[0]?.scan_id || '',
    warningAt: Number(warnings[0]?.warning_at) || 0,
    errorAt: Number(errors[0]?.error_at) || 0,
  };
}

async function pageData(
  qValue: unknown = "",
  categoryValue: unknown = "",
  offsetValue: unknown = 0,
  sortValue: unknown = "",
  filterQuery: GalleryQuery = {},
): Promise<GalleryPageData> {
  const q = cleanFilter(qValue);
  let category = cleanFilter(categoryValue);
  const sort = cleanSort(sortValue);
  const sortParam = sort === "name" ? "" : sort;
  let offset = Math.max(0, Math.trunc(Number(offsetValue) || 0));

  const sources = await sourceRecords();
  const availableSources = sources.filter((source) => source.visible && source.available);
  const filters = normalizeGalleryFilters(filterQuery, availableSources.map((source) => source.id));
  const filterParams = serializeGalleryFilters(filters);
  const selectedSources = filters.sourceFilterActive
    ? availableSources.filter((source) => filters.sourceIds.includes(source.id))
    : availableSources;
  const state = await scanSummary();
  const categoryCounts: Record<string, number> = {};
  let allCount = 0;
  let total = 0;
  let images: ImageView[] = [];
  let hasMore = false;
  let resolvedPageCount = 0;

  if (availableSources.length) {
    const allIds = availableSources.map((source) => source.id);
    const allMarks = allIds.map(() => "?").join(",");
    const [categoryRows] = await pool.execute<GalleryCategoryCountRow[]>(
      `SELECT category, COUNT(*) AS count FROM images
       WHERE source_id IN (${allMarks})
       GROUP BY category ORDER BY category COLLATE utf8mb4_unicode_ci`,
      allIds,
    );
    for (const row of categoryRows) categoryCounts[row.category] = Number(row.count);
    allCount = Object.values(categoryCounts).reduce((sum, value) => sum + value, 0);
    if (!Object.hasOwn(categoryCounts, category)) category = "";

    if (selectedSources.length) {
      const ids = selectedSources.map((source) => source.id);
      const marks = ids.map(() => "?").join(",");
      const conditions = [`i.source_id IN (${marks})`];
      const values: Array<string | number> = [...ids];
      if (category) {
        conditions.push("i.category = ?");
        values.push(category);
      }
      const imageSearch = q ? buildImageSearch(q) : null;
      if (imageSearch) {
        conditions.push(imageSearch.condition);
        values.push(...imageSearch.whereValues);
      }
      const filterWhere = buildGalleryFilterWhere(filters);
      conditions.push(...filterWhere.conditions);
      values.push(...filterWhere.values);

      const fromWhere = `FROM images i JOIN sources s ON s.id = i.source_id WHERE ${conditions.join(" AND ")}`;
      const [countRows] = await pool.execute<SourceCountRow[]>(`SELECT COUNT(*) AS count ${fromWhere}`, values);
      total = Number(countRows[0].count);
      const pageCount = Math.ceil(total / PAGE_SIZE);
      resolvedPageCount = pageCount;
      offset = Math.min(Math.floor(offset / PAGE_SIZE) * PAGE_SIZE, Math.max(0, (pageCount - 1) * PAGE_SIZE));
      const [rows] = await pool.execute<GalleryImageRow[]>(
        `SELECT i.id, i.source_id, s.path AS source_path, i.relative_path, i.file_name, i.category, i.extension,
                i.size_bytes, i.modified_ns, i.width, i.height, i.mime_type, i.preview_status, i.preview_error
         ${fromWhere}
         ${imageSearch ? `ORDER BY ${imageSearch.orderBy}, ${SORT_ORDERS[sort]}` : `ORDER BY ${SORT_ORDERS[sort]}`}
         LIMIT ? OFFSET ?`,
        [...values, ...(imageSearch?.orderValues || []), PAGE_SIZE + 1, offset],
      );
      hasMore = rows.length > PAGE_SIZE;
      images = await Promise.all(rows.slice(0, PAGE_SIZE).map((row) =>
        imageView(row, q, category, offset, sort, null, filters)));
    }
  }

  const categories = [
    { value: "", label: "All images", count: allCount },
    ...Object.entries(categoryCounts).map(([label, count]) => ({ value: label, label, count })),
  ];
  const pageCount = resolvedPageCount;
  if (pageCount === 0) offset = 0;
  const currentPage = pageCount > 0 ? Math.floor(offset / PAGE_SIZE) + 1 : 1;
  const cleanQuery = { q, category, sort: sortParam };
  const baseQuery = { ...cleanQuery, ...filterParams };
  const pageHref = (page: number) => queryHref("/gallery", { ...cleanQuery, page });
  const pageRequestHref = (page: number) => queryHref("/gallery", { ...baseQuery, page, pagination: "1" });
  const paginationPages = buildGalleryPaginationItems(currentPage, pageCount).map((item) =>
    item.kind === "page"
      ? { ...item, href: pageHref(item.page), request_href: pageRequestHref(item.page) }
      : item,
  );
  const previousPage = currentPage > 1
    ? { page: currentPage - 1, href: pageHref(currentPage - 1), request_href: pageRequestHref(currentPage - 1) }
    : null;
  const nextPage = currentPage < pageCount
    ? { page: currentPage + 1, href: pageHref(currentPage + 1), request_href: pageRequestHref(currentPage + 1) }
    : null;
  const paginationSummary = total > 0
    ? `Showing ${(offset + 1).toLocaleString()}–${Math.min(offset + images.length, total).toLocaleString()} of ${total.toLocaleString()} · Page ${currentPage} of ${pageCount}`
    : "No images to display";
  const categoryItems = categories.map((item) => {
    const params = { ...baseQuery, category: item.value };
    const cleanParams = { ...cleanQuery, category: item.value };
    return {
      label: item.label,
      count: item.count,
      selected: item.value === category,
      href: queryHref("/", cleanParams),
      partial_href: queryHref("/gallery", params),
    };
  });

  const visibleSourceCount = sources.filter((source) => source.visible).length;
  const hiddenSourceCount = sources.length - visibleSourceCount;
  const filterHiddenInputs = Object.entries(filterParams).flatMap(([name, value]) => {
    const values = Array.isArray(value)
      ? value
      : value !== "" && value !== null && value !== undefined ? [value] : [];
    return values.map((item) => ({ name, value: String(item) }));
  });

  const filterChips: Array<{ label: string; value: string; href: string; partial_href: string; colors?: string[] }> = [];
  const addFilterChip = (label: string, value: unknown, keys: string[], colors: string[] = []) => {
    if (!value) return;
    const params: Record<string, unknown> = { ...baseQuery };
    for (const key of keys) delete params[key];
    const chip: { label: string; value: string; href: string; partial_href: string; colors?: string[] } = {
      label,
      value: String(value),
      href: queryHref("/", cleanQuery),
      partial_href: queryHref("/gallery", params),
    };
    if (colors.length) chip.colors = colors;
    filterChips.push(chip);
  };
  const dimensions = [];
  if (filters.minWidth !== null) dimensions.push("W ≥ " + filters.minWidth);
  if (filters.maxWidth !== null) dimensions.push("W ≤ " + filters.maxWidth);
  if (filters.minHeight !== null) dimensions.push("H ≥ " + filters.minHeight);
  if (filters.maxHeight !== null) dimensions.push("H ≤ " + filters.maxHeight);
  const sizes = [];
  if (filters.minSizeMb) sizes.push("≥ " + filters.minSizeMb + " MB");
  if (filters.maxSizeMb) sizes.push("≤ " + filters.maxSizeMb + " MB");
  const dates = [];
  if (filters.modifiedFrom) dates.push("From " + filters.modifiedFrom);
  if (filters.modifiedTo) dates.push("Through " + filters.modifiedTo);

  addFilterChip("Orientation", filters.orientation, ["orientation"]);
  addFilterChip("Aspect ratio", filters.ratioPreset || (filters.ratioMin || filters.ratioMax
    ? [filters.ratioMin || "any", filters.ratioMax || "any"].join("–") : ""), ["ratio_preset", "ratio_min", "ratio_max"]);
  addFilterChip("Dimensions", dimensions.join(" · "), ["min_width", "max_width", "min_height", "max_height"]);
  addFilterChip("File type", filters.fileTypes.join(", "), ["file_type"]);
  addFilterChip("Format", filters.formats.join(", "), ["format"]);
  addFilterChip("File size", sizes.join(" · "), ["min_size_mb", "max_size_mb"]);
  addFilterChip("Modified", dates.join(" · "), ["modified_from", "modified_to"]);
  addFilterChip("Colour", filters.colors.length
    ? filters.colors.join(" · ") + " · " + (filters.colorMatch === "all" ? "All" : "Any") + " · ±" + filters.colorTolerance
    : "", ["color", "color_match", "color_tolerance"], filters.colors);

  if (filters.sourceFilterActive) {
    const sourceNames = selectedSources.map((source) => String(source.path).split(/[\\/]/).pop());
    addFilterChip("Source", sourceNames.join(", "), ["source_id"]);
  }

  const filterTypeOptions = (Object.keys(FILE_TYPES) as GalleryFileType[]).map((value) => ({
    value,
    label: value === "raster" ? "Raster images" : value === "vector" ? "Vector images" : "Illustrator files",
    selected: filters.fileTypes.includes(value),
  }));
  const formatOptions = FORMATS.map((value) => ({ value, selected: filters.formats.includes(value) }));
  const orientationOptions = ["landscape", "portrait", "square", "panorama"]
    .map((value) => ({ value, selected: filters.orientation === value }));
  const ratioOptions = Object.keys(RATIO_PRESETS)
    .map((value) => ({ value, selected: filters.ratioPreset === value }));
  const colorOptions = filters.colors.length
    ? filters.colors.map((value) => ({ value, picker_value: value }))
    : [{ value: "", picker_value: "#808080" }];
  const sourceFilterOptions = availableSources.map((source) => ({
    id: source.id,
    path: source.path,
    label: String(source.path).split(/[\\/]/).pop(),
    count: source.image_count,
    selected: filters.sourceFilterActive && filters.sourceIds.includes(source.id),
  }));
  const filterCount = countActiveGalleryFilters(filters);

  return {
    heading: q ? "Search results" : category || "Design references",
    subheading: q ? `Matches for “${q}” in your image archive.` : "A visual index of images from your selected folders.",
    total, images, categories: categoryItems, q, category, sort,
    filter_state: filters,
    filter_hidden_inputs: filterHiddenInputs,
    filter_chips: filterChips,
    filter_errors: filters.errors,
    filter_count: filterCount,
    advanced_filter_count: Math.max(0, filterCount - Number(Boolean(filters.orientation)) - Number(filters.fileTypes.length > 0) - Number(filters.colors.length > 0)),
    filter_type_options: filterTypeOptions,
    format_options: formatOptions,
    orientation_options: orientationOptions,
    ratio_options: ratioOptions,
    color_options: colorOptions,
    color_palette_options: DEFAULT_GALLERY_COLOR_PALETTE,
    source_filter_options: sourceFilterOptions,
    filters_active: Boolean(q || category || filterCount),
    clean_url: queryHref("/", cleanQuery),
    clear_query_href: queryHref("/", { category, sort: sortParam }),
    clear_query_partial_href: queryHref("/gallery", { category, sort: sortParam, ...filterParams }),
    clear_category_href: queryHref("/", { q, sort: sortParam }),
    clear_category_partial_href: queryHref("/gallery", { q, sort: sortParam, ...filterParams }),
    clear_filters_href: queryHref("/", { sort: sortParam }),
    clear_filters_partial_href: queryHref("/gallery", { sort: sortParam }),
    clear_advanced_filters_href: queryHref("/", cleanQuery),
    clear_advanced_filters_partial_href: queryHref("/gallery", { q, category, sort: sortParam, ...serializeQuickGalleryFilters(filters) }),
    clear_filter_groups_href: queryHref("/", { q, category, sort: sortParam }),
    clear_filter_groups_partial_href: queryHref("/gallery", { q, category, sort: sortParam }),
    source_available: selectedSources.length > 0,
    source_configured: sources.length > 0,
    source_label: availableSources.map((source) => source.path).join(" · "),
    source_count: sources.length,
    visible_source_count: visibleSourceCount,
    hidden_source_count: hiddenSourceCount,
    available_source_count: sources.filter((source) => source.available).length,
    filter_sources: availableSources,
    indexing: state.indexing,
    index_progress: state.progressPercent,
    index_progress_label: state.progressLabel,
    index_error: selectedSources.length ? state.error : "",
    index_warning: state.warning && selectedSources.length ? state.warningText : "",
    index_warning_at: state.warningAt,
    index_warning_id: state.warningId,
    index_error_at: state.errorAt,
    index_error_id: state.errorId,
    refresh_href: queryHref("/gallery", { ...baseQuery, page: currentPage }),
    offset,
    has_more: hasMore,
    page_count: pageCount,
    current_page: currentPage,
    pagination_pages: paginationPages,
    pagination_summary: paginationSummary,
    previous_page: previousPage,
    next_page: nextPage,
  };
}

function isHtmx(req: Request): boolean {
  return String(req.get('HX-Request') || '').toLowerCase() === 'true';
}

async function renderAppShell(
  res: Response,
  req: Request,
  page: Record<string, unknown>,
  region: string,
  options: Record<string, unknown> = {},
) {
  const projectsSidebar = options.projects_sidebar || await app.locals.projectSidebarData?.() || { active: [], archived: [] };
  return res.render('index.html', {
    page,
    region,
    inspector: options.inspector || '',
    open_inspector: options.open_inspector ? 'true' : 'false',
    auth_required: AUTH_REQUIRED,
    csrf_token: csrfToken(req),
    settings_page: Boolean(options.settings_page),

    projects_sidebar: projectsSidebar,
  });
}

async function renderFullPage(
  res: Response,
  page: GalleryPageData,
  inspector = '',
  openInspector = false,
  req: Request,
  options: Record<string, unknown> = {},
) {
  const region = nunjucks.render('gallery.html', { page });
  return renderAppShell(res, req, page, region, {
    ...options,
    inspector,
    open_inspector: openInspector,
  });
}

function scheduleLocalIndexing() {
  if (IS_PRODUCTION || process.env.FOLIO_USE_EXTERNAL_WORKER === 'true' || localIndexer) return;
  localIndexer = (async () => {
    try {
      while (true) {
        const indexResult = await runOneBatch();
        const visualResult = await runOneVisualAnalysisBatch();
        const indexActive = indexResult.more && indexResult.worked;
        const visualActive = visualResult.more && visualResult.worked;
        if (!indexActive && !visualActive) break;
      }
    } catch (error) {
      console.error('Library background processing stopped:', error.message);
    } finally {
      localIndexer = null;
    }
  })();
}

app.get('/', async (req, res, next) => {
  try {
    const offset = req.query.page !== undefined ? galleryOffsetFromPage(req.query.page) : 0;
    const page = await pageData(req.query.q, req.query.category, offset, req.query.sort, isHtmx(req) ? req.query : {});
    await renderFullPage(res, page, '', false, req);
    scheduleLocalIndexing();
  } catch (error) { next(error); }
});

app.get('/gallery', async (req, res, next) => {
  try {
    const offset = req.query.page !== undefined
      ? galleryOffsetFromPage(req.query.page)
      : req.query.offset;
    const page = await pageData(req.query.q, req.query.category, offset, req.query.sort, isHtmx(req) ? req.query : {});
    if (isHtmx(req) && req.query.pagination === "1") {
      res.set('Vary', 'HX-Request').render('gallery_page.html', { page });
      return;
    }
    if (isHtmx(req)) {
      res.set('Vary', 'HX-Request').render('gallery.html', { page });
      return;
    }
    await renderFullPage(res, page, '', false, req);
  } catch (error) { next(error); }
});

type SourceFormError =
  | { kind: 'add'; path: string; message: string }
  | { kind: 'edit'; source_id: number; path: string; message: string };

function sourceValidationMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === 'ER_DUP_ENTRY') return 'That folder is already in your library.';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  if (
    message.startsWith('Enter ') ||
    message.startsWith('That ') ||
    message.startsWith('Choose ') ||
    message === 'The mounted image folder is unavailable.'
  ) return message;
  return null;
}


function backupDateLabel(value: string | null | undefined, timeZone = 'UTC'): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    const label = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(date);
    return timeZone === 'UTC' ? label + ' UTC' : label;
  } catch {
    return '';
  }
}

function backupSummaryView(summary: BackupSummary, timeZone = 'UTC'): Record<string, unknown> {
  const statusLabels: Record<string, string> = {
    queued: 'Queued',
    running: 'Running',
    verifying: 'Verifying',
    unverified: 'Created — not verified',
    verified: 'Integrity verified',
    failed: 'Failed',
    incomplete: 'Incomplete',
    incompatible: 'Incompatible',
  };
  const integrityLabels: Record<string, string> = {
    unchecked: 'Not yet verified',
    verified: 'Integrity verified',
    failed: 'Integrity check failed',
  };
  const provenanceLabels: Record<string, string> = {
    'local-job': 'Local job',
    'signature-verified': 'Signature verified',
    'unverified-import': 'Source not authenticated',
  };
  const restoreLabels: Record<string, string> = {
    'not-tested': 'Not tested',
    passed: 'Restore test passed',
    failed: 'Restore test failed',
  };
  const componentLabels: Record<string, string> = {
    database: 'Database',
    'runtime-config': 'Runtime configuration',
    'runtime-secrets': 'Runtime secrets',
    'caddy-data': 'Caddy data',
    'caddy-config': 'Caddy configuration',
    'app-data': 'Application data',
  };
  return {
    ...summary,
    createdAtLabel: backupDateLabel(summary.createdAtUtc, timeZone),
    originLabel: summary.origin === 'scheduled' ? 'Scheduled' : summary.origin === 'manual' ? 'Manual' : summary.origin,
    typeLabel: summary.type === 'database' ? 'Database only' : 'Folio recovery set',
    sizeLabel: formatSize(summary.sizeBytes),
    statusLabel: statusLabels[summary.status] ?? 'Status unknown',
    integrityLabel: integrityLabels[summary.integrityState] ?? 'Status unknown',
    sourceProvenanceLabel: provenanceLabels[summary.sourceProvenance] ?? 'Unverified source',
    restoreTest: {
      ...summary.restoreTest,
      statusLabel: restoreLabels[summary.restoreTest.status] ?? 'Status unknown',
      lastTestedAtLabel: backupDateLabel(summary.restoreTest.lastTestedAtUtc, timeZone),
    },
    compatibility: {
      ...summary.compatibility,
      stateLabel: summary.compatibility.state === 'compatible'
        ? 'Compatible'
        : summary.compatibility.state === 'incompatible' ? 'Incompatible' : 'Review required',
    },
    components: summary.components.map((component) => ({
      ...component,
      label: componentLabels[component.kind] ?? 'Recovery component',
      sizeLabel: formatSize(component.sizeBytes),
    })),
    downloadUrl: '/settings/backups/' + encodeURIComponent(summary.id) + '/download',
    detailsUrl: '/settings/backups/' + encodeURIComponent(summary.id) + '/details',
  };
}

type BackupSettingsOverrides = {
  schedule?: Record<string, unknown> | null;
  retention?: RetentionPolicy;
  allowRetentionDelete?: boolean;
};

function retentionProtectedReason(reason: string): string {
  const labels: Record<string, string> = {
    'last-known-good': 'Only complete, integrity-verified recovery point retained',
    'in-use': 'The recovery package is currently being downloaded',
    'policy-excluded': 'Within the configured retention limits',
    'active-operation': 'A backup or maintenance operation is active',
    'integrity-not-verified': 'Integrity has not been verified',
    'incomplete-inventory': 'The recovery package has an incomplete component inventory',
  };
  return labels[reason] ?? 'Protected by the recovery safety checks';
}

function retentionPreviewView(
  preview: RetentionPreview,
  backups: BackupSummary[],
  timeZone: string,
  allowDelete: boolean,
): Record<string, unknown> {
  const byId = new Map(backups.map((backup) => [backup.id, backup]));
  const labelFor = (backupId: string) => {
    const backup = byId.get(backupId as BackupSummary['id']);
    const typeLabel = backup?.type === 'recovery-set' ? 'Folio recovery set' : 'Database recovery point';
    return typeLabel + ' · ' + (backup ? backupDateLabel(backup.createdAtUtc, timeZone) : 'Recovery point');
  };
  return {
    indexRevision: preview.indexRevision,
    eligibleCount: preview.eligible.length,
    protectedCount: preview.protected.length,
    estimatedReclaimedLabel: formatSize(preview.estimatedReclaimedBytes),
    eligibleEntries: preview.eligible.map((entry) => ({
      id: entry.backupId,
      label: labelFor(entry.backupId),
      sizeLabel: formatSize(entry.sizeBytes),
      ...(allowDelete ? { deleteAction: '/settings/backups/' + encodeURIComponent(entry.backupId) + '/delete' } : {}),
    })),
    protectedEntries: preview.protected.map((entry) => ({
      label: labelFor(entry.backupId),
      reason: retentionProtectedReason(entry.reason),
    })),
  };
}

function parseOptionalFormInteger(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !/^\\d+$/.test(value)) return Number.NaN;
  return Number(value);
}

function retentionPolicyFromForm(body: Record<string, unknown>) {
  const policy: Record<string, unknown> = { enabled: body.retentionEnabled === 'true' };
  const maxBackupSets = parseOptionalFormInteger(body.maxBackupSets);
  const maxAgeDays = parseOptionalFormInteger(body.maxAgeDays);
  const maxBytes = parseOptionalFormInteger(body.maxBytes);
  if (maxBackupSets !== undefined) policy.maxBackupSets = maxBackupSets;
  if (maxAgeDays !== undefined) policy.maxAgeDays = maxAgeDays;
  if (maxBytes !== undefined) policy.maxBytes = maxBytes;
  return validateRetentionPolicy(policy);
}

function scheduleDraftFromForm(
  body: Record<string, unknown>,
  current: BackupSchedule | null,
): Record<string, unknown> {
  const rawInterval = typeof body.intervalHours === 'string' ? body.intervalHours : '';
  const rawTimeZone = typeof body.timeZone === 'string' ? body.timeZone.trim() : '';
  const rawScope = typeof body.scope === 'string' ? body.scope : '';
  return {
    enabled: body.enabled === 'true',
    intervalHours: rawInterval || current?.intervalHours || null,
    timeZone: rawTimeZone || current?.timeZone || '',
    scope: rawScope || current?.scope || '',
  };
}

async function backupSettingsContext(
  detailId?: string,
  includeJobNotifications = false,
  overrides: BackupSettingsOverrides = {},
): Promise<Record<string, unknown>> {
  const unavailable = {
    managerAvailable: false,
    managerMessage: 'Backup management is not connected. Enable the optional Backup Management service to manage recovery points.',
    schedule: null,
    retention: { enabled: false },
    backups: [],
  };
  if (!backupManager) return unavailable;
  try {
    const [scheduleResult, backupResults, jobResults] = await Promise.all([
      backupManager.getSchedule(),
      backupManager.listBackups(),
      backupManager.listJobs(),
    ]);
    const nowMs = Date.now();
    const hasActiveBackupJobs = jobResults.some((job: BackupJob) => job.operation === 'backup'
      && (job.state === 'queued' || job.state === 'running' || job.state === 'verifying'));
    const hasRecentFinishedBackupJobs = jobResults.some((job: BackupJob) => {
      if (job.operation !== 'backup'
        || (job.state !== 'completed' && job.state !== 'failed' && job.state !== 'cancelled')
        || !job.finishedAtUtc) return false;
      const finishedAt = Date.parse(job.finishedAtUtc);
      return Number.isFinite(finishedAt) && nowMs >= finishedAt && nowMs - finishedAt <= 60_000;
    });
    const timeZone = scheduleResult?.timeZone || 'UTC';
    const schedule = overrides.schedule ?? (scheduleResult ? {
      ...scheduleResult,
      lastSuccessAtLabel: backupDateLabel(scheduleResult.lastSuccessAtUtc, timeZone),
      nextDueAtLabel: hasActiveBackupJobs ? 'After the current run'
        : backupDateLabel(scheduleResult.nextDueAtUtc, timeZone),
    } : null);
    const retention = overrides.retention ?? scheduleResult?.retention ?? { enabled: false };
    let retentionPreview: Record<string, unknown> | null = null;
    let retentionPreviewMessage = '';
    if (retention.enabled) {
      try {
        const preview = await backupManager.previewRetention(retention);
        retentionPreview = retentionPreviewView(
          preview,
          backupResults,
          timeZone,
          overrides.allowRetentionDelete ?? overrides.retention === undefined,
        );
      } catch {
        retentionPreviewMessage = 'The retention preview is temporarily unavailable. No recovery points were changed.';
      }
    }
    const backups = backupResults.map((backup) => backupSummaryView(backup, timeZone));
    const jobStateLabels: Record<string, string> = {
      queued: 'Queued',
      running: 'Running',
      verifying: 'Verifying',
      completed: 'Completed',
      failed: 'Failed',
      cancelled: 'Cancelled',
    };
    const jobs = jobResults
      .filter((job: BackupJob) => job.operation === 'backup')
      .slice(0, 6)
      .map((job: BackupJob) => {
        const originLabel = job.origin === 'scheduled' ? 'Scheduled' : 'Manual';
        const notificationLevel = job.state === 'completed' ? 'success'
          : job.state === 'failed' ? 'error'
            : job.state === 'cancelled' ? 'warning' : 'progress';
        const notificationMessage = job.state === 'completed'
          ? 'Database package created. Integrity remains unverified.'
          : job.state === 'failed'
            ? 'Database backup failed. Open Backup & Restore in Settings for details.'
            : job.state === 'cancelled'
              ? 'Database backup cancelled.'
              : originLabel + ' database backup: ' + (job.phase || 'Working…');
        const createdAt = Date.parse(job.createdAtUtc);
        const finishedAt = job.finishedAtUtc ? Date.parse(job.finishedAtUtc) : Number.NaN;
        const active = job.state === 'queued' || job.state === 'running' || job.state === 'verifying';
        const recentlyFinished = Number.isFinite(finishedAt)
          && nowMs >= finishedAt && nowMs - finishedAt <= 60_000;
        return {
          id: job.id,
          state: job.state,
          stateLabel: jobStateLabels[job.state] ?? 'Status unknown',
          phase: job.phase,
          message: job.message ?? '',
          originLabel,
          createdAtLabel: backupDateLabel(job.createdAtUtc, timeZone),
          finishedAtLabel: backupDateLabel(job.finishedAtUtc, timeZone),
          showNotification: includeJobNotifications && (active || recentlyFinished),
          notificationLevel,
          notificationMessage,
          notificationCreatedAt: Number.isFinite(createdAt) ? createdAt : 0,
        };
      });
    let backupDetails: Record<string, unknown> | null = null;
    if (detailId) {
      try {
        const details = await backupManager.getBackupDetails(detailId);
        if (details) {
          const view = backupSummaryView(details.summary, timeZone);
          backupDetails = {
            ...view,
            components: details.components.map((component) => ({
              ...component,
              label: ({
                database: 'Database',
                'runtime-config': 'Runtime configuration',
                'runtime-secrets': 'Runtime secrets',
                'caddy-data': 'Caddy data',
                'caddy-config': 'Caddy configuration',
                'app-data': 'Application data',
              } as Record<string, string>)[component.kind] ?? 'Recovery component',
              sizeLabel: formatSize(component.sizeBytes),
            })),
            verification: details.verification,
          };
        }
      } catch (error) {
        if (!(error instanceof BackupManagementClientError) || error.statusCode !== 404) throw error;
      }
    }
    return {
      managerAvailable: true,
      managerMessage: retentionPreviewMessage,
      schedule,
      retention,
      retentionPreview,
      retentionPreviewAction: '/settings/backups/retention/preview',
      backups,
      jobs,
      hasActiveBackupJobs,
      historyPollInterval: hasActiveBackupJobs ? '2s'
        : hasRecentFinishedBackupJobs ? '2s'
          : scheduleResult?.enabled ? '30s' : null,
      backupDetails,
      scheduleAction: '/settings/backups/schedule',
      manualAction: '/settings/backups/manual',
      manualIdempotencyKey: crypto.randomUUID(),
      csrfToken: '',
      upload: null,
    };
  } catch (error) {
    const message = error instanceof BackupManagementClientError
      ? error.message
      : 'Backup management is temporarily unavailable. Libraries settings remain usable.';
    return { ...unavailable, managerMessage: message };
  }
}
async function renderSettings(
  req: Request,
  res: Response,
  next: NextFunction,
  sourceFormError?: SourceFormError,
  backupDetailId?: string,
  backupOverrides: BackupSettingsOverrides = {},
): Promise<void> {
  try {
    const partial = isHtmx(req);
    const page = partial ? null : await pageData();
    const csrf = csrfToken(req);
    const backupContext = await backupSettingsContext(backupDetailId, false, backupOverrides);
    const settingsContext = {
      page,
      csrf_token: csrf,
      sources: await sourceRecords(),
      source_form_error: sourceFormError ?? null,
      flashes: takeFlashes(req),
      ...backupContext,
      csrfToken: csrf,
    };
    if (partial) {
      res.set('Vary', 'HX-Request').render('settings-panel.html', settingsContext);
    } else {
      res.render('index.html', {
        page,
        region: nunjucks.render('settings.html', settingsContext),
        inspector: '',
        open_inspector: 'false',
        auth_required: AUTH_REQUIRED,
        csrf_token: csrf,
        settings_page: true,
        projects_sidebar: await app.locals.projectSidebarData?.() || { active: [], archived: [] },
      });
    }
    scheduleLocalIndexing();
  } catch (error) { next(error); }
}
app.get('/settings/backups/history', async (req, res) => {
  const backupContext = await backupSettingsContext(undefined, true);
  res.set({
    'Cache-Control': 'no-store',
    Vary: 'HX-Request',
  }).render('backup-history.html', {
    ...backupContext,
    csrfToken: csrfToken(req),
  });
});

app.get('/settings', (req, res, next) => renderSettings(req, res, next));

app.post('/settings/backups/schedule', requireCsrf, async (req, res) => {
  if (!backupManager) {
    setFlash(req, 'Backup management is unavailable. Libraries settings remain usable.', 'error');
    res.redirect('/settings');
    return;
  }
  const retention = retentionPolicyFromForm(req.body);
  if (!retention.ok) {
    setFlash(req, 'The retention settings are invalid. Check the configured limits and try again.', 'error');
    res.redirect('/settings');
    return;
  }
  const schedule = validateBackupScheduleInput({
    enabled: req.body.enabled === 'true',
    intervalHours: parseOptionalFormInteger(req.body.intervalHours),
    timeZone: typeof req.body.timeZone === 'string' ? req.body.timeZone.trim() : '',
    scope: typeof req.body.scope === 'string' ? req.body.scope : '',
    retention: retention.value,
  });
  if (!schedule.ok || schedule.value.scope !== 'database') {
    setFlash(req, 'The schedule is invalid. Use a whole-hour interval, a valid timezone and Database-only scope.', 'error');
    res.redirect('/settings');
    return;
  }
  try {
    await backupManager.updateSchedule(schedule.value);
    setFlash(req, (schedule.value.enabled
      ? 'Automatic database backups are enabled.'
      : 'Automatic database backups are off.')
      + (schedule.value.retention.enabled
        ? ' Retention settings were saved; no recovery points are deleted automatically.'
        : ' Retention is off; no recovery points will be deleted.')
      + ' Each eligible deletion requires its own reviewed preview and confirmation.');
  } catch (error) {
    const message = error instanceof BackupManagementClientError
      ? error.message
      : 'The backup schedule could not be saved. Check the interval, timezone, scope and retention limits.';
    setFlash(req, message, 'error');
  }
  res.redirect('/settings');
});

app.post('/settings/backups/retention/preview', requireCsrf, async (req, res, next) => {
  if (!backupManager) {
    setFlash(req, 'Backup management is unavailable. Libraries settings remain usable.', 'error');
    res.redirect('/settings');
    return;
  }
  const retention = retentionPolicyFromForm(req.body);
  if (!retention.ok) {
    setFlash(req, 'The retention policy is invalid. Enable it only after entering at least one valid limit.', 'error');
    res.redirect('/settings');
    return;
  }
  if (!retention.value.enabled) {
    setFlash(req, 'Enable a retention limit before requesting an impact preview. No recovery points were changed.', 'error');
    res.redirect('/settings');
    return;
  }
  try {
    const currentSchedule = await backupManager.getSchedule();
    await renderSettings(req, res, next, undefined, undefined, {
      schedule: scheduleDraftFromForm(req.body, currentSchedule),
      retention: retention.value,
      allowRetentionDelete: false,
    });
  } catch (error) {
    const message = error instanceof BackupManagementClientError
      ? error.message
      : 'The retention preview could not be generated. No recovery points were changed.';
    setFlash(req, message, 'error');
    res.redirect('/settings');
  }
});

app.post('/settings/backups/manual', requireCsrf, async (req, res) => {
  if (!backupManager) {
    setFlash(req, 'Backup management is unavailable. Libraries settings remain usable.', 'error');
    res.redirect('/settings');
    return;
  }
  const idempotencyKey = parseIdempotencyKey(req.body.idempotencyKey);
  if (!idempotencyKey) {
    setFlash(req, 'The backup request expired. Reload Settings and try again.', 'error');
    res.redirect('/settings');
    return;
  }
  try {
    const job = await backupManager.createBackup({ idempotencyKey, scope: 'database' });
    setFlash(req, 'Database-only backup queued. It will remain labelled not verified until authenticated integrity verification is implemented.' + (job.id ? ' Job: ' + job.id : ''));
  } catch (error) {
    const message = error instanceof BackupManagementClientError
      ? error.message
      : 'The database backup could not be queued. No recovery point was changed.';
    setFlash(req, message, 'error');
  }
  res.redirect('/settings');
});

app.get('/settings/backups/jobs/:jobId', async (req, res) => {
  if (!backupManager) return res.status(503).json({ error: 'Backup management is unavailable.' });
  const jobId = parseBackupJobId(req.params.jobId);
  if (!jobId) return res.sendStatus(404);
  try {
    const job = await backupManager.getJob(jobId);
    if (!job) return res.sendStatus(404);
    res.set('Cache-Control', 'no-store').json(job);
  } catch {
    res.status(503).json({ error: 'The backup job status is temporarily unavailable.' });
  }
});

app.post('/settings/backups/:backupId/delete', requireCsrf, async (req, res) => {
  if (!backupManager) {
    setFlash(req, 'Backup management is unavailable. Libraries settings remain usable.', 'error');
    res.redirect('/settings');
    return;
  }
  const backupId = parseBackupId(req.params.backupId);
  const indexRevision = typeof req.body.indexRevision === 'string'
    && /^revision-(0|[1-9][0-9]*)$/.test(req.body.indexRevision)
    ? req.body.indexRevision
    : null;
  if (!backupId || !indexRevision) {
    setFlash(req, 'The reviewed recovery point or preview revision is invalid. Refresh the preview before trying again.', 'error');
    res.redirect('/settings');
    return;
  }
  if (req.body.confirmDelete !== 'true') {
    setFlash(req, 'Confirm that you understand this recovery package will be permanently deleted.', 'error');
    res.redirect('/settings');
    return;
  }
  try {
    const schedule = await backupManager.getSchedule();
    if (!schedule?.retention.enabled) {
      setFlash(req, 'Retention deletion is unavailable because no retention policy is enabled.', 'error');
      res.redirect('/settings');
      return;
    }
    await backupManager.deleteBackup(backupId, {
      policy: schedule.retention,
      indexRevision,
    });
    setFlash(req, 'The reviewed recovery point was deleted.');
  } catch (error) {
    const message = error instanceof BackupManagementClientError
      ? error.message
      : 'The recovery point could not be deleted. Refresh the preview and check its protection status.';
    setFlash(req, message, 'error');
  }
  res.redirect('/settings');
});

app.get('/settings/backups/:backupId/details', async (req, res, next) => {
  const backupId = parseBackupId(req.params.backupId);
  if (!backupId) return res.sendStatus(404);
  return renderSettings(req, res, next, undefined, backupId);
});

app.get('/settings/backups/:backupId/download', async (req, res, next) => {
  if (!backupManager) return res.status(503).send('Backup management is unavailable.');
  const backupId = parseBackupId(req.params.backupId);
  if (!backupId) return res.sendStatus(404);
  try {
    const download = await backupManager.getDownload(backupId);
    if (!/^folio-(database|recovery-set)-[0-9a-f-]+\.folio-backup$/.test(download.fileName)
      || !Number.isSafeInteger(download.sizeBytes) || download.sizeBytes < 1) {
      return res.status(503).send('The recovery package is temporarily unavailable.');
    }
    res.status(200).set({
      'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="' + download.fileName + '"',
      'Content-Length': String(download.sizeBytes),
      'Content-Type': download.contentType,
      'X-Content-Type-Options': 'nosniff',
    });
    for await (const chunk of download.body) {
      if (!res.write(Buffer.from(chunk))) {
        await new Promise<void>((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch (error) {
    if (error instanceof BackupManagementClientError) {
      res.status(error.statusCode).send(error.message);
      return;
    }
    next(error);
  }
});

app.get('/sources', (_req, res) => res.redirect('/settings'));

function finishSourceAction(
  req: Request,
  res: Response,
  next: NextFunction,
  sourceFormError?: SourceFormError,
) {
  if (isHtmx(req) || sourceFormError) return renderSettings(req, res, next, sourceFormError);
  return res.redirect('/settings');
}

app.post('/sources', requireCsrf, async (req, res, next) => {
  const submittedPath = typeof req.body.path === 'string' ? req.body.path.slice(0, 4096) : '';
  try {
    const sourcePath = await normalizeSourcePath(submittedPath);
    const [result] = await pool.execute<ResultSetHeader>('INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)', [sourcePath, pathHash(sourcePath)]);
    await requestScan(result.insertId);
    setFlash(req, 'Folder added. Its images are being indexed.');
    scheduleLocalIndexing();
    return finishSourceAction(req, res, next);
  } catch (error) {
    const message = sourceValidationMessage(error);
    if (message) return finishSourceAction(req, res, next, { kind: 'add', path: submittedPath, message });
    return next(error);
  }
});

app.post('/sources/:sourceId/edit', requireCsrf, async (req, res, next) => {
  const sourceId = Number(req.params.sourceId);
  if (!Number.isSafeInteger(sourceId) || sourceId < 1) return res.sendStatus(404);
  const submittedPath = typeof req.body.path === 'string' ? req.body.path.slice(0, 4096) : '';
  try {
    const sourcePath = await normalizeSourcePath(submittedPath);
    const [rows] = await pool.execute<SourcePathVisibilityRow[]>('SELECT path, visible FROM sources WHERE id = ?', [sourceId]);
    if (!rows.length) return res.sendStatus(404);
    if (path.normalize(rows[0].path) !== path.normalize(sourcePath)) {
      await pool.execute('UPDATE sources SET path = ?, path_hash = ? WHERE id = ?', [sourcePath, pathHash(sourcePath), sourceId]);
      await pool.execute('DELETE FROM images WHERE source_id = ?', [sourceId]);
    }
    if (rows[0].visible) {
      await requestScan(sourceId);
      scheduleLocalIndexing();
    }
    setFlash(req, rows[0].visible ? 'Folder path updated. Its images are being indexed.' : 'Folder path updated. Show it to add its images to the gallery.');
    return finishSourceAction(req, res, next);
  } catch (error) {
    const message = sourceValidationMessage(error);
    if (message) return finishSourceAction(req, res, next, { kind: 'edit', source_id: sourceId, path: submittedPath, message });
    return next(error);
  }
});

app.post('/sources/:sourceId/visibility', requireCsrf, async (req, res, next) => {
  try {
    const sourceId = Number(req.params.sourceId);
    if (!Number.isSafeInteger(sourceId) || sourceId < 1) return res.sendStatus(404);
    const [rows] = await pool.execute<SourceVisibilityRow[]>('SELECT visible FROM sources WHERE id = ?', [sourceId]);
    if (!rows.length) return res.sendStatus(404);
    const visible = !Boolean(rows[0].visible);
    await pool.execute('UPDATE sources SET visible = ? WHERE id = ?', [Number(visible), sourceId]);
    if (visible) {
      await requestScan(sourceId);
      setFlash(req, 'Folder is visible in the library. Its images are being indexed.');
      scheduleLocalIndexing();
    } else {
      await pool.execute('DELETE FROM scan_queue WHERE source_id = ?', [sourceId]);
      await pool.execute("UPDATE scan_state SET status = 'hidden' WHERE source_id = ?", [sourceId]);
      setFlash(req, 'Folder is hidden from the library.');
    }
    return finishSourceAction(req, res, next);
  } catch (error) { next(error); }
});

app.post('/sources/:sourceId/remove', requireCsrf, async (req, res, next) => {
  try {
    const sourceId = Number(req.params.sourceId);
    if (!Number.isSafeInteger(sourceId) || sourceId < 1) return res.sendStatus(404);
    const [result] = await pool.execute<ResultSetHeader>('DELETE FROM sources WHERE id = ?', [sourceId]);
    if (!result.affectedRows) return res.sendStatus(404);
    setFlash(req, 'Folder removed from the library. Its files remain untouched.');
    return finishSourceAction(req, res, next);
  } catch (error) { next(error); }
});

async function findImage(imageId: number): Promise<GalleryImageRow | null> {
  const [rows] = await pool.execute<GalleryImageRow[]>(
    `SELECT i.id, i.source_id, s.path AS source_path, i.relative_path, i.file_name, i.category, i.extension,
            i.size_bytes, i.modified_ns, i.width, i.height, i.mime_type, i.preview_status, i.preview_error
     FROM images i JOIN sources s ON s.id = i.source_id WHERE i.id = ? AND s.visible = 1`,
    [imageId],
  );
  return rows[0] || null;
}


async function imageNavigation(
  imageId: number,
  row: ImageRecordRow,
  page: GalleryPageData,
  projectId: number | null = null,
): Promise<ImageNavigation> {
  const emptyNavigation: ImageNavigation = {
    previous_url: '', previous_request_url: '', next_url: '', next_request_url: '',
  };
  const { q, category, sort, filter_state: filters } = page;
  const filterParams: GalleryQuery = { ...serializeGalleryFilters(filters) };
  const detailLink = (id: number, offset = 0): { href: string; request: string } => {
    const cleanParams = {
      q, category, page: Math.floor(offset / PAGE_SIZE) + 1, sort: sort === 'name' ? '' : sort, project_id: projectId || '',
    };
    return {
      href: queryHref('/images/' + id, cleanParams),
      request: queryHref('/images/' + id, { ...cleanParams, ...filterParams }),
    };
  };

  if (projectId) {
    const [cursorRows] = await pool.execute<ProjectImageNavigationCursorRow[]>(
      'SELECT pi.image_id, pi.sort_order, pi.added_at FROM project_images pi ' +
      'JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id ' +
      'WHERE pi.project_id = ? AND pi.image_id = ? AND s.visible = 1 LIMIT 1',
      [projectId, imageId],
    );
    const cursor = cursorRows[0];
    if (cursor) {
      const projectKeys: KeysetColumn[] = [
        { expression: 'pi.sort_order', order: 'asc', value: cursor.sort_order },
        { expression: 'pi.added_at', order: 'desc', value: cursor.added_at },
        { expression: 'pi.image_id', order: 'desc', value: cursor.image_id },
      ];
      const findProjectNeighbor = async (movement: 'previous' | 'next'): Promise<number | null> => {
        const predicate = buildKeysetPredicate(projectKeys, movement);
        const order = buildKeysetOrderBy(projectKeys, movement);
        const [neighbors] = await pool.execute<ProjectImageIdRow[]>(
          'SELECT pi.image_id FROM project_images pi JOIN images i ON i.id = pi.image_id ' +
          'JOIN sources s ON s.id = i.source_id ' +
          'WHERE pi.project_id = ? AND s.visible = 1 AND (' + predicate.sql + ') ' +
          'ORDER BY ' + order + ' LIMIT 1',
          [projectId, ...predicate.values],
        );
        return neighbors.length ? Number(neighbors[0].image_id) : null;
      };

      const [previousId, nextId] = await Promise.all([
        findProjectNeighbor('previous'),
        findProjectNeighbor('next'),
      ]);
      const previous = previousId === null ? null : detailLink(previousId);
      const next = nextId === null ? null : detailLink(nextId);
      return {
        previous_url: previous?.href || '',
        previous_request_url: previous?.request || '',
        next_url: next?.href || '',
        next_request_url: next?.request || '',
      };
    }
  }

  const index = page.images.findIndex((item) => item.id === imageId);
  if (index >= 0) {
    let previous = page.images[index - 1] || null;
    let previousOffset = page.offset;
    let next = page.images[index + 1] || null;
    let nextOffset = page.offset;
    if (!previous && page.offset > 0) {
      const previousPage = await pageData(page.q, page.category, page.offset - 1, page.sort, filterParams);
      previous = previousPage.images[0] || null;
      previousOffset = previousPage.offset;
    }
    if (!next && page.has_more) {
      const nextPage = await pageData(page.q, page.category, page.offset + page.images.length, page.sort, filterParams);
      next = nextPage.images[0] || null;
      nextOffset = nextPage.offset;
    }
    const previousLink = previous ? detailLink(previous.id, previousOffset) : null;
    const nextLink = next ? detailLink(next.id, nextOffset) : null;
    return {
      previous_url: previousLink?.href || '',
      previous_request_url: previousLink?.request || '',
      next_url: nextLink?.href || '',
      next_request_url: nextLink?.request || '',
    };
  }

  const activeSources = (await sourceRecords()).filter((source) => source.visible && source.available);
  const selectedSources = filters.sourceFilterActive
    ? activeSources.filter((source) => filters.sourceIds.includes(source.id))
    : activeSources;
  if (!selectedSources.length) return emptyNavigation;

  const ids = selectedSources.map((source) => source.id);
  const conditions = ['i.source_id IN (' + ids.map(() => '?').join(',') + ')'];
  const values: Array<string | number> = [...ids];
  if (category) {
    conditions.push('i.category = ?');
    values.push(category);
  }
  const imageSearch = q ? buildImageSearch(q) : null;
  if (imageSearch) {
    conditions.push(imageSearch.condition);
    values.push(...imageSearch.whereValues);
  }
  const filterWhere = buildGalleryFilterWhere(filters);
  conditions.push(...filterWhere.conditions);
  values.push(...filterWhere.values);

  const targetSelect = 'SELECT i.id' + (imageSearch ? ', ' + imageSearch.orderBy + ' AS search_rank' : '') +
    ' FROM images i JOIN sources s ON s.id = i.source_id WHERE ' + conditions.join(' AND ') + ' AND i.id = ? LIMIT 1';
  const [targetRows] = await pool.execute<GalleryNavigationTargetRow[]>(
    targetSelect,
    [...(imageSearch?.orderValues || []), ...values, imageId],
  );
  if (!targetRows.length) return emptyNavigation;

  const keys: KeysetColumn[] = [];
  if (imageSearch) {
    keys.push({
      expression: imageSearch.orderBy,
      order: 'asc',
      value: Number(targetRows[0].search_rank || 0),
      expressionValues: imageSearch.orderValues,
    });
  }

  const sortKeys: Record<GallerySortOrder, KeysetColumn[]> = {
    name: [
      { expression: 'i.file_name COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.file_name },
      { expression: 'i.relative_path COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.relative_path },
      { expression: 'i.id', order: 'asc', value: row.id },
    ],
    name_desc: [
      { expression: 'i.file_name COLLATE utf8mb4_unicode_ci', order: 'desc', value: row.file_name },
      { expression: 'i.relative_path COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.relative_path },
      { expression: 'i.id', order: 'asc', value: row.id },
    ],
    changed: [
      { expression: 'i.modified_ns', order: 'desc', value: row.modified_ns },
      { expression: 'i.file_name COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.file_name },
      { expression: 'i.relative_path COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.relative_path },
      { expression: 'i.id', order: 'asc', value: row.id },
    ],
    size: [
      { expression: 'i.size_bytes', order: 'desc', value: row.size_bytes },
      { expression: 'i.file_name COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.file_name },
      { expression: 'i.relative_path COLLATE utf8mb4_unicode_ci', order: 'asc', value: row.relative_path },
      { expression: 'i.id', order: 'asc', value: row.id },
    ],
  };
  keys.push(...sortKeys[sort]);

  const findGalleryNeighbor = async (movement: 'previous' | 'next'): Promise<number | null> => {
    const predicate = buildKeysetPredicate(keys, movement);
    const order = buildKeysetOrderBy(keys, movement);
    const [neighbors] = await pool.execute<ImageIdRow[]>(
      'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id WHERE ' +
      conditions.join(' AND ') + ' AND (' + predicate.sql + ') ORDER BY ' + order + ' LIMIT 1',
      [...values, ...predicate.values, ...(imageSearch?.orderValues || [])],
    );
    return neighbors.length ? Number(neighbors[0].id) : null;
  };

  const [previousId, nextId] = await Promise.all([
    findGalleryNeighbor('previous'),
    findGalleryNeighbor('next'),
  ]);
  const previous = previousId === null ? null : detailLink(previousId);
  const next = nextId === null ? null : detailLink(nextId);
  return {
    previous_url: previous?.href || '',
    previous_request_url: previous?.request || '',
    next_url: next?.href || '',
    next_request_url: next?.request || '',
  };
}

app.get('/images/:imageId', async (req, res, next) => {
  try {
    const imageId = Number(req.params.imageId);
    if (!Number.isSafeInteger(imageId) || imageId < 1) return res.sendStatus(404);
    const row = await findImage(imageId);
    if (!row) return res.sendStatus(404);
    const rawProjectId = Number(req.query.project_id);
    const projectId = Number.isSafeInteger(rawProjectId) && rawProjectId > 0 ? rawProjectId : null;
    const offset = req.query.page !== undefined
      ? galleryOffsetFromPage(req.query.page)
      : req.query.offset;
    const page = await pageData(req.query.q, req.query.category, offset, req.query.sort, isHtmx(req) ? req.query : {});
    const image: ImageView = await imageView(row, page.q, page.category, page.offset, page.sort, projectId, page.filter_state);
    // Reuse this normalized page for adjacent-image lookup; only boundary navigation loads another page.
    Object.assign(image, await imageNavigation(image.id, row, page, projectId));
    const [projectChoices] = await pool.execute<ProjectChoiceRow[]>(
      'SELECT p.id, p.name, p.color, pi.image_id AS included_image_id FROM projects p ' +
      'LEFT JOIN project_images pi ON pi.project_id = p.id AND pi.image_id = ? ' +
      'WHERE p.is_archived = 0 ORDER BY ' + PROJECT_DISPLAY_ORDER,
      [image.id],
    );
    image.projects = projectChoices.map((project) => ({
      id: Number(project.id), name: project.name, color: project.color,
      already_added: project.included_image_id !== null,
    }));
    image.has_available_projects = image.projects.some((project) => !project.already_added);
    image.current_project_id = projectId;
    const inspector = nunjucks.render('inspector.html', { image, csrf_token: csrfToken(req) });
    if (isHtmx(req)) return res.set('Vary', 'HX-Request').send(inspector);
    await renderFullPage(res, page, inspector, true, req);
  } catch (error) { next(error); }
});

registerProjectRoutes(app, { pool, PAGE_SIZE, pageData, imageView, findImage, isHtmx, requireCsrf, csrfToken, nunjucks, renderAppShell });

async function safeSourceImage(row: GalleryImageRow): Promise<string> {
  if (typeof row.relative_path !== 'string' || !row.relative_path || row.relative_path.includes('\\')) throw new Error('Invalid image path');
  const parts = row.relative_path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid image path');
  const [sourceRows] = await pool.execute<SourcePathVisibilityRow[]>('SELECT path, visible FROM sources WHERE id = ?', [row.source_id]);
  if (!sourceRows.length || !sourceRows[0].visible) throw new Error('Source unavailable');
  const root = await fs.realpath(sourceRows[0].path);
  if (IS_PRODUCTION) {
    if (!IMAGE_ROOT) throw new Error('The mounted image folder is unavailable.');
    const allowedRoot = await fs.realpath(IMAGE_ROOT || '');
    if (!isInside(allowedRoot, root)) throw new Error('Source is outside the mounted /library directory');
  }
  const target = await fs.realpath(path.join(root, ...parts));
  if (!isInside(root, target)) throw new Error('Image leaves source');
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Image unavailable');
  return target;
}

app.get('/thumbnails/:imageId', async (req, res, next) => {
  try {
    const imageId = Number(req.params.imageId);
    if (!Number.isSafeInteger(imageId) || imageId < 1) return res.sendStatus(404);
    const row = await findImage(imageId);
    if (!row) return res.sendStatus(404);
    const sourceFile = await safeSourceImage(row);
    await fs.mkdir(path.join(DATA_DIR, 'thumbnails'), { recursive: true });

    // Bump this key when preview rendering changes so stale fallback files are not reused.
    const suffix = row.source_id + '-' + row.id + '-' + row.modified_ns + '-' + row.size_bytes + '-preview-v2';
    const thumbnail = path.join(DATA_DIR, 'thumbnails', suffix + '.webp');
    const existing = await fs.stat(thumbnail).catch(() => null);
    if (existing && existing.size > 0) {
      return res.type('image/webp')
        .set('Cache-Control', 'private, max-age=31536000, immutable')
        .sendFile(thumbnail);
    }

    if (row.preview_status === 'unsupported' || row.preview_status === 'failed') {
      const status = row.preview_status;
      return res.status(200).type('image/svg+xml')
        .set('X-Folio-Preview-Status', status)
        .set('Cache-Control', 'no-store')
        .send(renderUnavailablePreview(row.extension, row.preview_error));
    }

    const temporary = path.join(DATA_DIR, 'thumbnails', suffix + '-' + crypto.randomUUID() + '.tmp.webp');
    try {
      await createThumbnail(sourceFile, temporary);
      try {
        await fs.rename(temporary, thumbnail);
      } catch (error) {
        const raced = await fs.stat(thumbnail).catch(() => null);
        if (!raced?.size) throw error;
        await fs.rm(temporary, { force: true }).catch(() => {});
      }
      await pool.execute(
        "UPDATE images SET preview_status = 'ready', preview_error = '' WHERE id = ? AND modified_ns = ?",
        [imageId, row.modified_ns],
      );
      return res.type('image/webp')
        .set('Cache-Control', 'private, max-age=31536000, immutable')
        .sendFile(thumbnail);
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {});
      const failure = previewFailureState(error, row.extension);
      await pool.execute(
        'UPDATE images SET preview_status = ?, preview_error = ? WHERE id = ? AND modified_ns = ?',
        [failure.status, failure.message, imageId, row.modified_ns],
      ).catch(() => {});
      console.info('Preview unavailable for image ' + imageId + ': ' + (error.code || error.message));
      return res.status(200).type('image/svg+xml')
        .set('X-Folio-Preview-Status', failure.status)
        .set('Cache-Control', 'no-store')
        .send(renderUnavailablePreview(row.extension, failure.message));
    }
  } catch (error) {
    if (['ENOENT', 'EINVAL', 'Invalid image path', 'Source unavailable', 'Image leaves source', 'Image unavailable'].includes(error.code || error.message)) return res.sendStatus(404);
    next(error);
  }
});

app.get('/media/:imageId', async (req, res, next) => {
  try {
    const imageId = Number(req.params.imageId);
    if (!Number.isSafeInteger(imageId) || imageId < 1) return res.sendStatus(404);
    const row = await findImage(imageId);
    if (!row) return res.sendStatus(404);
    const imageFile = await safeSourceImage(row);
    res.set('Cache-Control', 'private, max-age=0, must-revalidate');
    res.set('Content-Type', row.mime_type || mimeTypeForExtension(row.extension));
    const originalExtension = String(row.extension || '').toLowerCase();
    if (['ai', 'ait', 'svgz'].includes(originalExtension)) {
      const downloadName = encodeURIComponent(String(row.file_name || 'asset'))
        .replace(/['()*]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase());
      res.set('Content-Disposition', "attachment; filename*=UTF-8''" + downloadName);
    } else if (originalExtension === 'svg') {
      // Render original SVGs in a sandboxed document context: no scripts,
      // network requests, local-file reads or top-level navigation.
      res.set('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:");
    }
    res.sendFile(imageFile);
  } catch (error) {
    if (error.code === 'ENOENT' || error.message.includes('path') || error.message.includes('Source') || error.message.includes('Image')) return res.sendStatus(404);
    next(error);
  }
});

app.use((_req, res) => res.status(404).send('Page not found.'));
app.use((error: NodeJS.ErrnoException, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Request failed:', error.code || error.message);
  if (res.headersSent) return;
  res.status(500).send('Local Design Library could not complete that request. Check the server log and settings.');
});

async function start() {
  await seedDefaultSource();
  await requestInitialScans({ forceVisible: !IS_PRODUCTION });
  await fs.mkdir(path.join(DATA_DIR, 'thumbnails'), { recursive: true });
  const host = IS_PRODUCTION ? '0.0.0.0' : '127.0.0.1';
  httpServer = app.listen(PORT, host, () => {
    const address = httpServer?.address();
    const port = address && typeof address !== 'string' ? address.port : PORT;
    const url = `http://${host === '127.0.0.1' ? host : 'localhost'}:${port}/`;
    console.log(`Local Design Library is listening at ${url}`);
    if (!IS_PRODUCTION) scheduleLocalIndexing();
  });
}

start().catch(async (error) => {
  console.error('Could not start Local Design Library:', error.message);
  console.error('Check the database environment variables and confirm the MySQL/MariaDB service is reachable.');
  await pool.end().catch(() => {});
  process.exitCode = 1;
});

let shutdownPromise: Promise<void> | null = null;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (!shutdownPromise) {
    shutdownPromise = (async () => {
      console.log(`Received ${signal}; shutting down Folio.`);
      const server = httpServer;
      if (server) {
        const forceClose = setTimeout(() => server.closeAllConnections?.(), 10_000);
        forceClose.unref();
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeIdleConnections?.();
        });
        clearTimeout(forceClose);
      }
      await pool.end().catch(() => {});
    })();
  }
  await shutdownPromise;
}

process.on('SIGINT', () => { void shutdown('SIGINT').then(() => process.exit(0)); });
process.on('SIGTERM', () => { void shutdown('SIGTERM').then(() => process.exit(0)); });






