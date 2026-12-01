import 'dotenv/config';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { execFile } from 'node:child_process';
import express from 'express';
import nunjucks from 'nunjucks';
import cookieSession from 'cookie-session';
import type { NextFunction, Request, Response } from 'express';
import { consumeSessionFlashes, createCsrfToken, isValidCsrfToken, pushSessionFlash, sessionCookieSecure } from './src/security/session.ts';
import type { AppSessionData, SessionFlashMessage } from './types/session.ts';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { pool, initializeDatabase, pathHash } from './src/database/database.ts';
import { registerProjectRoutes, PROJECT_DISPLAY_ORDER, projectColorStylesheetRules } from './src/projects/projects.ts';
import { requestScan, requestInitialScans, runOneBatch } from './src/catalog/scanner.ts';
import { scanProgressPercent } from './src/catalog/scan-progress.ts';
import { runOneVisualAnalysisBatch } from './src/catalog/visual-analysis.ts';
import { createThumbnail, previewFailureState, renderUnavailablePreview, mimeTypeForExtension } from './src/catalog/image-formats.ts';
import { buildImageSearch } from './src/catalog/search.ts';
import { FILE_TYPES, FORMATS, RATIO_PRESETS, DEFAULT_GALLERY_COLOR_PALETTE, buildGalleryFilterWhere, countActiveGalleryFilters, normalizeGalleryFilters, serializeGalleryFilters, serializeQuickGalleryFilters } from './src/catalog/gallery-filters.ts';
import { revealFileInExplorer } from './src/platform/windows-explorer.ts';
import type { ResultSetHeader } from 'mysql2/promise';
import type {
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

const BASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(BASE_DIR, process.env.APP_DATA_DIR || 'data');
const VIEWS_DIR = path.join(BASE_DIR, 'views');
const PORT = Number(process.env.PORT || 5057);
const PAGE_SIZE = 80;
const MAX_FILTER_LENGTH = 160;
const MAX_SOURCE_PATH_LENGTH = 4096;
const SORT_ORDERS = Object.freeze({
  name: "i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC",
  name_desc: "i.file_name COLLATE utf8mb4_unicode_ci DESC, i.relative_path COLLATE utf8mb4_unicode_ci ASC",
  changed: "i.modified_ns DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC",
  size: "i.size_bytes DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC",
} satisfies Record<GallerySortOrder, string>);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const AUTH_REQUIRED = IS_PRODUCTION || process.env.AUTH_REQUIRED === 'true';
const TRUST_PROXY: false | number = process.env.TRUST_PROXY === 'false' ? false : IS_PRODUCTION ? 1 : false;
const CAN_RESTART_SERVER = !IS_PRODUCTION && process.platform === 'win32' && process.env.FOLIO_SUPERVISED === '1';
const CAN_OPEN_FILE_LOCATION = !IS_PRODUCTION && process.platform === 'win32';
const HOSTED_ROOT = process.env.IMAGE_ROOT && path.isAbsolute(process.env.IMAGE_ROOT) ? path.resolve(process.env.IMAGE_ROOT) : null;
let localIndexer: Promise<void> | null = null;
let httpServer: Server | null = null;
let restartRequested = false;

if (IS_PRODUCTION && !HOSTED_ROOT) {
  throw new Error('Set IMAGE_ROOT to a private folder containing the images on the server.');
}
if (IS_PRODUCTION && (!process.env.AUTH_PASSWORD || process.env.AUTH_PASSWORD.length < 16)) {
  throw new Error('Set AUTH_PASSWORD to a password with at least 16 characters before production startup.');
}
if (IS_PRODUCTION && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error('Set SESSION_SECRET to a random value with at least 32 characters before production startup.');
}

const app = express();
app.disable('x-powered-by');
if (TRUST_PROXY !== false) app.set('trust proxy', TRUST_PROXY);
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
  keys: [process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex')],
  maxAge: 12 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: sessionCookieSecure(process.env.NODE_ENV, process.env.SESSION_COOKIE_SECURE),
}));
app.use('/static', express.static(path.join(BASE_DIR, 'static'), { maxAge: IS_PRODUCTION ? '7d' : 0, etag: true }));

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

function sessionData(req: Request): AppSessionData {
  const session = req.session;
  if (session) return session;
  req.session = {};
  return req.session ?? {};
}

function setFlash(req: Request, message: string, category = 'success'): void {
  pushSessionFlash(sessionData(req), message, category);
}

function takeFlashes(req: Request): SessionFlashMessage[] {
  return consumeSessionFlashes(sessionData(req));
}

function csrfToken(req: Request): string {
  return createCsrfToken(sessionData(req));
}

function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (!isValidCsrfToken(sessionData(req).csrf, req.body?._csrf)) {
    res.status(400).send('The page expired. Go back and try again.');
    return;
  }
  next();
}

function chooseWindowsFolder(): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const script = [
      '$ErrorActionPreference = "Stop"',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$dialog.Description = "Choose an image folder"',
      '$dialog.ShowNewFolderButton = $false',
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) }',
    ].join('; ');
    execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 300000,
      maxBuffer: 8192,
    }, (error, stdout) => {
      if (error) return reject(error);
      resolve(String(stdout || '').trim());
    });
  });
}
const FOLIO_MANAGER_TOKEN = process.env.FOLIO_MANAGER_TOKEN || '';
const MANAGER_CONTROL_ENABLED = !IS_PRODUCTION
  && process.platform === 'win32'
  && process.env.FOLIO_MANAGER === '1'
  && /^[a-f0-9]{64}$/i.test(FOLIO_MANAGER_TOKEN);
let managerStopRequested = false;

function isLoopbackRequest(req: Request): boolean {
  const address = req.socket?.remoteAddress || '';
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function isValidManagerRequest(req: Request): boolean {
  if (!MANAGER_CONTROL_ENABLED || !isLoopbackRequest(req)) return false;
  const supplied = Buffer.from(String(req.get('X-Folio-Manager-Token') || ''));
  const expected = Buffer.from(FOLIO_MANAGER_TOKEN);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

// Private loopback-only control endpoints used by the Folio tray manager.
// They are enabled only when the manager starts this local Windows process
// with a random per-installation token. They are never enabled in production.
if (MANAGER_CONTROL_ENABLED) {
  app.get('/_folio-manager/status', (req, res) => {
    if (!isValidManagerRequest(req)) return res.sendStatus(404);
    res.set('Cache-Control', 'no-store').json({
      running: true,
      managed: true,
      pid: process.pid,
      port: PORT,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.post('/_folio-manager/stop', (req, res) => {
    if (!isValidManagerRequest(req)) return res.sendStatus(404);
    if (managerStopRequested) return res.status(409).json({ stopping: true });

    managerStopRequested = true;
    res.status(202).json({ stopping: true });
    res.once('finish', () => {
      setTimeout(() => {
        void (async () => {
          // Let an active image-index batch finish before closing the database pool.
          if (localIndexer) {
            await Promise.race([
              localIndexer.catch(() => {}),
              new Promise((resolve) => setTimeout(resolve, 5000)),
            ]);
          }

          if (!httpServer) {
            await pool.end().catch(() => {});
            process.exit(0);
          }

          const forceClose = setTimeout(() => {
            httpServer?.closeAllConnections?.();
            pool.end().catch(() => {}).finally(() => process.exit(0));
          }, 9000);
          forceClose.unref();

          httpServer.close(() => {
            clearTimeout(forceClose);
            pool.end().catch(() => {}).finally(() => process.exit(0));
          });
          httpServer.closeIdleConnections?.();
          setTimeout(() => httpServer?.closeAllConnections?.(), 2500).unref();
        })().catch(async (error) => {
          console.error('Folio Manager shutdown failed:', error.message);
          await pool.end().catch(() => {});
          process.exit(1);
        });
      }, 150).unref();
    });
  });
}

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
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

app.get('/login', (req, res) => {
  if (!AUTH_REQUIRED) return res.redirect('/');
  res.render('login.html', { csrf_token: csrfToken(req), error: '' });
});
app.post('/login', authLimiter, requireCsrf, (req, res) => {
  const expected = Buffer.from(process.env.AUTH_PASSWORD || '');
  const submitted = Buffer.from(String(req.body.password || ''));
  const ok = expected.length > 0 && expected.length === submitted.length && crypto.timingSafeEqual(expected, submitted);
  if (!ok) return res.status(401).render('login.html', { csrf_token: csrfToken(req), error: 'That password did not match.' });
  req.session = { authenticated: true, csrf: crypto.randomBytes(32).toString('hex') };
  res.redirect('/');
});
app.post('/logout', requireCsrf, (req, res) => {
  req.session = null;
  res.redirect('/login');
});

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
    if (!HOSTED_ROOT) throw new Error('The server image folder is unavailable.');
    let root: string;
    try { root = await fs.realpath(HOSTED_ROOT); } catch { throw new Error('The server image folder is unavailable.'); }
    if (!isInside(root, realPath)) throw new Error('Choose a folder inside the configured server image folder.');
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
  can_open_location?: boolean;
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
      q, category, offset: offset || '', sort: sort === 'name' ? '' : sort, project_id: projectId || '',
    }),
    detail_request_url: queryHref('/images/' + row.id, {
      q, category, offset: offset || '', sort: sort === 'name' ? '' : sort,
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
      offset = Math.min(offset, Math.max(0, total - 1));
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
  const cleanQuery = { q, category, sort: sortParam };
  const baseQuery = { ...cleanQuery, ...filterParams };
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
  const nextOffset = offset + images.length;
  const nextQuery = { ...baseQuery, offset: nextOffset, more: "1" };
  const nextHref = hasMore
    ? queryHref("/gallery", { ...cleanQuery, offset: nextOffset, more: "1" })
    : "";
  const nextRequestHref = hasMore ? queryHref("/gallery", nextQuery) : "";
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
    refresh_href: queryHref("/gallery", baseQuery),
    offset,
    has_more: hasMore,
    next_href: nextHref,
    next_request_href: nextRequestHref,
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
  if (IS_PRODUCTION || localIndexer) return;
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
    const page = await pageData(req.query.q, req.query.category, 0, req.query.sort, isHtmx(req) ? req.query : {});
    await renderFullPage(res, page, '', false, req);
    scheduleLocalIndexing();
  } catch (error) { next(error); }
});

app.get('/gallery', async (req, res, next) => {
  try {
    const page = await pageData(req.query.q, req.query.category, req.query.offset, req.query.sort, isHtmx(req) ? req.query : {});
    if (isHtmx(req) && req.query.more === '1') {
      res.set('Vary', 'HX-Request').render('gallery_more.html', { page });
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
    message === 'The server image folder is unavailable.'
  ) return message;
  return null;
}

async function renderSettings(
  req: Request,
  res: Response,
  next: NextFunction,
  section: 'folders' | 'server',
  sourceFormError?: SourceFormError,
): Promise<void> {
  try {
    const partial = isHtmx(req);
    const page = partial ? null : await pageData();
    const csrf = csrfToken(req);
    const settingsContext = {
      page,
      csrf_token: csrf,
      settings_section: section,
      hosted: IS_PRODUCTION,
      server_port: PORT,
      can_restart_server: CAN_RESTART_SERVER,
      sources: section === 'folders' ? await sourceRecords() : [],
      source_form_error: sourceFormError ?? null,
      flashes: section === 'folders' ? takeFlashes(req) : [],
      can_browse: !IS_PRODUCTION && process.platform === 'win32',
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
    if (section === 'folders') scheduleLocalIndexing();
  } catch (error) { next(error); }
}
app.get('/settings', (req, res, next) => renderSettings(req, res, next, 'folders'));
app.get('/settings/server', (req, res, next) => renderSettings(req, res, next, 'server'));

if (CAN_RESTART_SERVER) {
  app.post('/settings/restart', requireCsrf, (_req, res) => {
    if (restartRequested) return res.status(409).json({ error: 'A restart is already in progress.' });
    restartRequested = true;
    res.once('finish', () => {
      setTimeout(() => {
        const server = httpServer;
        if (!server) return process.exit(75);
        server.close(() => {
          pool.end().catch(() => {}).finally(() => process.exit(75));
        });
        server.closeIdleConnections?.();
        setTimeout(() => server.closeAllConnections?.(), 2500).unref();
        setTimeout(() => process.exit(75), 10000).unref();
      }, 250);
    });
    res.status(202).json({ restarting: true });
  });
}
app.get('/sources', (_req, res) => res.redirect('/settings'));

if (!IS_PRODUCTION && process.platform === 'win32') {
  app.post('/sources/browse', requireCsrf, async (_req, res) => {
    try {
      res.json({ path: await chooseWindowsFolder() });
    } catch {
      res.status(503).json({ error: 'The folder picker could not be opened. Enter the path instead.' });
    }
  });
}
function finishSourceAction(
  req: Request,
  res: Response,
  next: NextFunction,
  sourceFormError?: SourceFormError,
) {
  if (isHtmx(req) || sourceFormError) return renderSettings(req, res, next, 'folders', sourceFormError);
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
  page: GalleryPageData,
  projectId: number | null = null,
): Promise<ImageNavigation> {
  const { q, category, sort, filter_state: filters } = page;
  const filterParams: GalleryQuery = { ...serializeGalleryFilters(filters) };
  const detailLink = (id: number, offset = 0): { href: string; request: string } => {
    const cleanParams = {
      q, category, offset: offset || '', sort: sort === 'name' ? '' : sort, project_id: projectId || '',
    };
    return {
      href: queryHref('/images/' + id, cleanParams),
      request: queryHref('/images/' + id, { ...cleanParams, ...filterParams }),
    };
  };

  if (projectId) {
    const [projectRows] = await pool.execute<ProjectImageIdRow[]>(
      'SELECT pi.image_id FROM project_images pi JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id ' +
      'WHERE pi.project_id = ? AND s.visible = 1 ORDER BY pi.sort_order, pi.added_at DESC, pi.image_id DESC',
      [projectId],
    );
    const ids = projectRows.map((item) => Number(item.image_id));
    const index = ids.indexOf(imageId);
    if (index >= 0) {
      const previous = index > 0 ? detailLink(ids[index - 1]) : null;
      const next = index < ids.length - 1 ? detailLink(ids[index + 1]) : null;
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

  let activeSources = (await sourceRecords()).filter((source) => source.visible && source.available);
  if (filters.sourceFilterActive) activeSources = activeSources.filter((source) => filters.sourceIds.includes(source.id));
  if (!activeSources.length) return {
    previous_url: '', previous_request_url: '', next_url: '', next_request_url: '',
  };
  const ids = activeSources.map((source) => source.id);
  const conditions = ['i.source_id IN (' + ids.map(() => '?').join(',') + ')'];
  const values: Array<string | number> = [...ids];
  if (category) { conditions.push('i.category = ?'); values.push(category); }
  const imageSearch = q ? buildImageSearch(q) : null;
  if (imageSearch) { conditions.push(imageSearch.condition); values.push(...imageSearch.whereValues); }
  const filterWhere = buildGalleryFilterWhere(filters);
  conditions.push(...filterWhere.conditions);
  values.push(...filterWhere.values);
  const [rows] = await pool.execute<ImageIdRow[]>(
    'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id WHERE ' + conditions.join(' AND ') + ' ORDER BY ' + SORT_ORDERS[sort],
    values,
  );
  const resultIds = rows.map((item) => Number(item.id));
  const resultIndex = resultIds.indexOf(imageId);
  const previousLink = resultIndex > 0 ? detailLink(resultIds[resultIndex - 1]) : null;
  const nextLink = resultIndex >= 0 && resultIndex < resultIds.length - 1
    ? detailLink(resultIds[resultIndex + 1]) : null;
  return {
    previous_url: previousLink?.href || '',
    previous_request_url: previousLink?.request || '',
    next_url: nextLink?.href || '',
    next_request_url: nextLink?.request || '',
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
    const page = await pageData(req.query.q, req.query.category, req.query.offset, req.query.sort, isHtmx(req) ? req.query : {});
    const image: ImageView = await imageView(row, page.q, page.category, page.offset, page.sort, projectId, page.filter_state);
    // Reuse this normalized page for adjacent-image lookup; only boundary navigation loads another page.
    Object.assign(image, await imageNavigation(image.id, page, projectId));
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
    image.can_open_location = CAN_OPEN_FILE_LOCATION && isLoopbackRequest(req);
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
    if (!HOSTED_ROOT) throw new Error('The server image folder is unavailable.');
    const allowedRoot = await fs.realpath(HOSTED_ROOT);
    if (!isInside(allowedRoot, root)) throw new Error('Source is outside the server image folder');
  }
  const target = await fs.realpath(path.join(root, ...parts));
  if (!isInside(root, target)) throw new Error('Image leaves source');
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Image unavailable');
  return target;
}

if (CAN_OPEN_FILE_LOCATION) {
  app.post('/images/:imageId/open-location', (req, res, next) => {
    if (!isLoopbackRequest(req)) return res.sendStatus(404);
    next();
  }, requireCsrf, async (req, res, next) => {
    const imageId = Number(req.params.imageId);
    if (!Number.isSafeInteger(imageId) || imageId < 1) return res.sendStatus(404);
    try {
      const row = await findImage(imageId);
      if (!row) return res.status(404).json({ error: 'This image is no longer available.' });

      let target;
      try {
        target = await safeSourceImage(row);
      } catch {
        return res.status(404).json({ error: 'The original file is no longer available in its source folder.' });
      }

      try {
        await revealFileInExplorer(target);
      } catch {
        return res.status(503).json({ error: 'Windows File Explorer could not open this file location.' });
      }
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });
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
        .set('Cache-Control', 'public, max-age=31536000, immutable')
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
        .set('Cache-Control', 'public, max-age=31536000, immutable')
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
  await initializeDatabase();
  await requestInitialScans({ forceVisible: !IS_PRODUCTION });
  await fs.mkdir(path.join(DATA_DIR, 'thumbnails'), { recursive: true });
  const host = IS_PRODUCTION ? '0.0.0.0' : '127.0.0.1';
  httpServer = app.listen(PORT, host, () => {
    const address = httpServer?.address();
    const port = address && typeof address !== 'string' ? address.port : PORT;
    const url = `http://${host === '127.0.0.1' ? host : 'localhost'}:${port}/`;
    console.log(`Local Design Library is listening at ${url}`);
    if (!IS_PRODUCTION && process.env.OPEN_BROWSER !== 'false' && process.platform === 'win32') {
      setTimeout(() => execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {}), 800);
    }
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






