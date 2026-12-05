import { createHash, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createConnection, createPool, type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import sharp from 'sharp';
import { chromium, type Browser, type Page } from 'playwright';

interface SourceRow extends RowDataPacket { id: number; }
interface ImageRow extends RowDataPacket {
  id: string;
  source_id: number;
  file_name: string;
  modified_ns: string;
  size_bytes: string;
}
interface ScanRow extends RowDataPacket { status: string; processed: number; discovered: number; }
interface ChildHandle {
  child: ChildProcess;
  output: () => string;
  errors: () => string;
}
interface QueryCase {
  name: string;
  sql: string;
  values: Array<string | number>;
}
interface QueryMeasurement {
  p50Ms: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
  samples: number;
  resultRows: number;
  analyzeFormatJson: unknown;
}

const allowedTiers = new Set([10_000, 100_000, 500_000]);
const tier = Number(process.env.FOLIO_PERF_CATALOGUE_SIZE || '10000');
if (process.env.FOLIO_PERF_BENCHMARK !== '1') {
  throw new Error('Set FOLIO_PERF_BENCHMARK=1 to run this isolated benchmark.');
}
if (!allowedTiers.has(tier)) {
  throw new Error('FOLIO_PERF_CATALOGUE_SIZE must be 10000, 100000 or 500000.');
}

const dbHost = process.env.DB_HOST || '127.0.0.1';
const dbPort = Number(process.env.DB_PORT || '3306');
const adminUser = process.env.DB_ADMIN_USER || process.env.DB_USER || 'root';
const adminPassword = process.env.DB_ADMIN_PASSWORD ?? process.env.DB_PASSWORD ?? '';
if (adminUser.toLowerCase() !== 'root') {
  throw new Error('The benchmark requires a disposable MariaDB admin account to create and drop its isolated schema.');
}
const runId = randomUUID().replaceAll('-', '').slice(0, 12);
const databaseName = 'folio_perf_' + runId;
const appUser = 'folio_perf_' + runId;
const appPassword = randomUUID() + randomUUID();
const authPassword = randomUUID() + randomUUID();
const sessionSecret = randomUUID() + randomUUID();
const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-a3-benchmark-'));
const imageRoot = path.join(temporaryRoot, 'library');
const workerRoot = path.join(imageRoot, 'worker-fixtures');
const authSmokeOnly = process.env.FOLIO_A3_AUTH_SMOKE_ONLY === '1';
const appDataRoot = path.join(temporaryRoot, 'app-data');
const startedAt = new Date().toISOString();
const projectRoot = process.cwd();

let admin: Awaited<ReturnType<typeof createConnection>> | null = null;
let appPool: Pool | null = null;
let server: ChildHandle | null = null;
let worker: ChildHandle | null = null;
let browser: Browser | null = null;
let workerMaxRssBytes = 0;

function log(message: string): void {
  process.stderr.write('[folio-a3] ' + message + '\n');
}

function quoteIdentifier(value: string): string {
  return String.fromCharCode(96) + value.replaceAll(String.fromCharCode(96), String.fromCharCode(96, 96)) + String.fromCharCode(96);
}

function quoteLiteral(value: string): string {
  return "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";
}

function percentile(samples: number[], fraction: number): number {
  const ordered = [...samples].sort((a, b) => a - b);
  if (!ordered.length) return 0;
  return ordered[Math.min(ordered.length - 1, Math.max(0, Math.ceil(ordered.length * fraction) - 1))];
}

async function measure(
  name: string,
  run: () => Promise<number>,
  analyse: () => Promise<unknown>,
  repetitions = 9,
): Promise<QueryMeasurement> {
  await run();
  await run();
  const durations: number[] = [];
  let resultRows = 0;
  for (let index = 0; index < repetitions; index += 1) {
    const start = performance.now();
    resultRows = await run();
    durations.push(performance.now() - start);
  }
  const plan = await analyse();
  log('Measured SQL case ' + name);
  return {
    p50Ms: Number(percentile(durations, 0.5).toFixed(3)),
    p95Ms: Number(percentile(durations, 0.95).toFixed(3)),
    minMs: Number(Math.min(...durations).toFixed(3)),
    maxMs: Number(Math.max(...durations).toFixed(3)),
    samples: repetitions,
    resultRows,
    analyzeFormatJson: plan,
  };
}

async function runChild(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<ChildHandle> {
  const child = spawn(executable, args, { cwd: projectRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
  return { child, output: () => stdout, errors: () => stderr };
}

async function waitForServer(handle: ChildHandle): Promise<number> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const match = (handle.output() + handle.errors()).match(/Local Design Library is listening at http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\//);
    const port = Number(match?.[1]);
    if (port > 0) return port;
    if (handle.child.exitCode !== null || handle.child.signalCode !== null) {
      throw new Error('Folio server exited before listening.\n' + handle.output() + handle.errors());
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Folio server did not report a listening port.\n' + handle.output() + handle.errors());
}

async function waitForHealth(url: string, handle: ChildHandle): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError = 'Health check did not complete.';
  while (Date.now() < deadline) {
    if (handle.child.exitCode !== null || handle.child.signalCode !== null) {
      throw new Error('Folio exited before health check.\n' + handle.output() + handle.errors());
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = 'Health endpoint returned HTTP ' + response.status + '.';
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(lastError + '\n' + handle.output() + handle.errors());
}

async function stopChild(handle: ChildHandle | null): Promise<void> {
  if (!handle || handle.child.exitCode !== null || handle.child.signalCode !== null) return;
  handle.child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      handle.child.kill('SIGKILL');
      resolve();
    }, 12_000);
    handle.child.once('close', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
}

async function createFixtureImage(filePath: string, index: number): Promise<void> {
  await sharp({
    create: {
      width: 96 + (index % 3) * 32,
      height: 72 + (index % 4) * 24,
      channels: 3,
      background: { r: (index * 31) % 255, g: (index * 67) % 255, b: (index * 97) % 255 },
    },
  }).png().toFile(filePath);
}

async function createSyntheticCatalogue(sourceId: number): Promise<{ firstImage: ImageRow; projectId: number }> {
  if (!appPool) throw new Error('MariaDB pool is not initialized.');
  const physicalFiles = 8;
  for (let index = 1; index <= physicalFiles; index += 1) {
    await createFixtureImage(path.join(imageRoot, 'fixture-' + String(index).padStart(2, '0') + '.png'), index);
  }
  const scanId = randomUUID();
  const batchSize = 500;
  for (let start = 0; start < tier; start += batchSize) {
    const values: Array<Array<string | number>> = [];
    const end = Math.min(tier, start + batchSize);
    for (let index = start; index < end; index += 1) {
      const sequence = index + 1;
      const physical = sequence <= physicalFiles;
      const relativePath = physical
        ? 'fixture-' + String(sequence).padStart(2, '0') + '.png'
        : 'catalog/' + String(Math.floor(index / 1000)).padStart(4, '0') + '/design-' + String(sequence).padStart(7, '0') + '.jpg';
      const fileName = 'design-' + String(sequence).padStart(7, '0') + (sequence % 17 === 0 ? '-hero' : '') + (physical ? '.png' : '.jpg');
      const extension = physical ? 'PNG' : 'JPG';
      const category = 'category-' + String(sequence % 12).padStart(2, '0');
      const relativePathHash = createHash('sha256').update(relativePath).digest('hex');
      const sizeBytes = String(32_000 + (sequence % 200) * 1_024);
      const modifiedNs = String(1_700_000_000_000_000_000 + sequence * 1_000_000);
      values.push([
        sourceId, relativePath, relativePathHash, fileName, category, extension,
        sizeBytes, modifiedNs, scanId, physical ? 128 : 1600, physical ? 96 : 1200,
        physical ? 'image/png' : 'image/jpeg', 'pending', '',
      ]);
    }
    await appPool.query(
      'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height, mime_type, preview_status, preview_error) VALUES ?',
      [values],
    );
    if (end % 10_000 === 0 || end === tier) log('Inserted ' + end + ' / ' + tier + ' synthetic catalogue rows.');
  }

  const [imageRows] = await appPool.execute<ImageRow[]>(
    'SELECT id, source_id, file_name, modified_ns, size_bytes FROM images WHERE source_id = ? ORDER BY id LIMIT 1',
    [sourceId],
  );
  if (!imageRows[0]) throw new Error('Synthetic catalogue insert produced no images.');
  const [projectResult] = await appPool.execute<ResultSetHeader>(
    'INSERT INTO projects (name, description, color, sort_order) VALUES (?, ?, ?, 0)',
    ['A3 synthetic benchmark project', 'Temporary performance fixture; automatically removed after the run.', '#4856df'],
  );
  const projectId = projectResult.insertId;
  await appPool.query(
    'INSERT INTO project_images (project_id, image_id, sort_order) SELECT ?, id, ROW_NUMBER() OVER (ORDER BY id) - 1 FROM images WHERE source_id = ? ORDER BY id LIMIT 80',
    [projectId, sourceId],
  );
  await appPool.execute(
    "UPDATE scan_state SET status = 'complete', processed = ?, discovered = ?, queue_built = 1, warning = 0, last_error = '' WHERE source_id = ?",
    [tier, tier, sourceId],
  );
  return { firstImage: imageRows[0], projectId };
}

function queryCases(sourceId: number, projectId: number, offset: number, firstName: string): QueryCase[] {
  return [
    {
      name: 'category-counts',
      sql: 'SELECT category, COUNT(*) AS count FROM images WHERE source_id = ? GROUP BY category ORDER BY category',
      values: [sourceId],
    },
    {
      name: 'gallery-first-page-name',
      sql: 'SELECT id, file_name, category, size_bytes FROM images WHERE source_id = ? ORDER BY file_name COLLATE utf8mb4_unicode_ci ASC, relative_path COLLATE utf8mb4_unicode_ci ASC LIMIT 80 OFFSET 0',
      values: [sourceId],
    },
    {
      name: 'gallery-deep-page-name',
      sql: 'SELECT id, file_name, category, size_bytes FROM images WHERE source_id = ? ORDER BY file_name COLLATE utf8mb4_unicode_ci ASC, relative_path COLLATE utf8mb4_unicode_ci ASC LIMIT 80 OFFSET ?',
      values: [sourceId, offset],
    },
    {
      name: 'filename-exact',
      sql: 'SELECT id FROM images WHERE source_id = ? AND file_name = ? LIMIT 20',
      values: [sourceId, firstName],
    },
    {
      name: 'filename-prefix',
      sql: 'SELECT id FROM images WHERE source_id = ? AND file_name LIKE ? ORDER BY file_name LIMIT 80',
      values: [sourceId, 'design-0000%'],
    },
    {
      name: 'filename-substring',
      sql: 'SELECT id FROM images WHERE source_id = ? AND file_name LIKE ? ORDER BY file_name LIMIT 80',
      values: [sourceId, '%0000%'],
    },
    {
      name: 'filename-normalized-search',
      sql: "SELECT id FROM images WHERE source_id = ? AND REPLACE(REPLACE(REPLACE(REPLACE(file_name, '-', ''), '*', ''), '_', ''), ' ', '') LIKE ? ESCAPE '!' LIMIT 80",
      values: [sourceId, '%design0000%'],
    },
    {
      name: 'sort-changed',
      sql: 'SELECT id, file_name, modified_ns FROM images WHERE source_id = ? ORDER BY modified_ns DESC, file_name COLLATE utf8mb4_unicode_ci ASC, relative_path COLLATE utf8mb4_unicode_ci ASC LIMIT 80',
      values: [sourceId],
    },
    {
      name: 'sort-size',
      sql: 'SELECT id, file_name, size_bytes FROM images WHERE source_id = ? ORDER BY size_bytes DESC, file_name COLLATE utf8mb4_unicode_ci ASC, relative_path COLLATE utf8mb4_unicode_ci ASC LIMIT 80',
      values: [sourceId],
    },
    {
      name: 'sort-name-descending',
      sql: 'SELECT id, file_name FROM images WHERE source_id = ? ORDER BY file_name COLLATE utf8mb4_unicode_ci DESC, relative_path COLLATE utf8mb4_unicode_ci ASC LIMIT 80',
      values: [sourceId],
    },
    {
      name: 'active-filter-combination',
      sql: "SELECT id, file_name FROM images WHERE source_id = ? AND width >= ? AND height >= ? AND extension IN ('PNG', 'JPG') AND size_bytes BETWEEN ? AND ? ORDER BY modified_ns DESC LIMIT 80",
      values: [sourceId, 800, 600, 40_000, 200_000],
    },
    {
      name: 'project-collection-page',
      sql: 'SELECT i.id, i.file_name, pi.sort_order FROM project_images pi JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id WHERE pi.project_id = ? AND s.visible = 1 ORDER BY pi.sort_order, pi.added_at DESC, pi.image_id DESC LIMIT 80',
      values: [projectId],
    },
    {
      name: 'inspector-neighbour-list',
      sql: 'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id WHERE i.source_id = ? AND s.visible = 1 ORDER BY i.modified_ns DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC',
      values: [sourceId],
    },
  ];
}

async function analyseAndMeasure(pool: Pool, cases: QueryCase[]): Promise<Record<string, QueryMeasurement>> {
  const output: Record<string, QueryMeasurement> = {};
  for (const item of cases) {
    output[item.name] = await measure(
      item.name,
      async () => {
        const [result] = await pool.execute(item.sql, item.values);
        return Array.isArray(result) ? result.length : 0;
      },
      async () => {
        const [analysisRows] = await pool.query<RowDataPacket[]>('ANALYZE FORMAT=JSON ' + item.sql, item.values);
        const first = analysisRows[0];
        return first ? Object.values(first)[0] : null;
      },
    );
  }
  return output;
}

async function login(page: Page, baseUrl: string): Promise<{
  loginStatus: number;
  redirectPath: string;
  sameOrigin: boolean;
  sessionCookie: { name: string; secure: boolean; sameSite: string; httpOnly: boolean; path: string };
  homepageStatus: number;
}> {
  const pageResponse = await page.goto(baseUrl + '/login', { waitUntil: 'domcontentloaded' });
  if (!pageResponse?.ok()) {
    throw new Error('Benchmark login page returned HTTP ' + (pageResponse?.status() ?? 'no response') + '.');
  }
  await page.locator('input[name="_csrf"]').waitFor({ state: 'attached' });
  const csrf = await page.locator('input[name="_csrf"]').inputValue();
  const cookieSnapshot = async () => (await page.context().cookies(baseUrl)).map((cookie) => ({
    name: cookie.name,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    httpOnly: cookie.httpOnly,
    valueLength: cookie.value.length,
    path: cookie.path,
  }));
  const cookiesAfterGet = await cookieSnapshot();
  const [loginResponse] = await Promise.all([
    page.waitForResponse((candidate) =>
      candidate.url() === baseUrl + '/login' && candidate.request().method() === 'POST',
    ),
    (async () => {
      await page.locator('#password').fill(authPassword);
      await page.locator('form[action="/login"] button[type="submit"]').click();
    })(),
  ]);
  const cookiesAfterPost = await cookieSnapshot();
  const location = loginResponse.headers()['location'] || '';
  let redirectTarget: URL | null = null;
  try {
    if (location) redirectTarget = new URL(location, baseUrl);
  } catch {
    redirectTarget = null;
  }
  const sameOrigin = redirectTarget?.origin === new URL(baseUrl).origin;
  const redirectPath = redirectTarget?.pathname || '';
  const acceptedRedirect = [302, 303].includes(loginResponse.status()) &&
    sameOrigin &&
    redirectPath === '/';
  const sessionCookie = cookiesAfterPost.find((cookie) => cookie.name === 'ldl_session');
  if (!acceptedRedirect || !sessionCookie) {
    const setCookieHeader = loginResponse.headers()['set-cookie'] || '';
    const setCookieNames = Array.from(
      setCookieHeader.matchAll(/(?:^|,\s*)([^=;,\s]+)=/g),
      (match) => match[1],
    );
    throw new Error(
      'Benchmark form login did not produce the expected authenticated redirect.' +
      '; status=' + loginResponse.status() +
      '; redirectPath=' + (redirectPath || 'missing') +
      '; redirectSameOrigin=' + String(Boolean(sameOrigin)) +
      '; setCookieNames=' + JSON.stringify(setCookieNames) +
      '; csrfLength=' + csrf.length +
      '; cookiesAfterGet=' + JSON.stringify(cookiesAfterGet) +
      '; cookiesAfterPost=' + JSON.stringify(cookiesAfterPost),
    );
  }
  const homeResponse = await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  if (!homeResponse?.ok()) {
    throw new Error('Authenticated benchmark homepage returned HTTP ' + (homeResponse?.status() ?? 'no response') + '.');
  }
  return {
    loginStatus: loginResponse.status(),
    redirectPath,
    sameOrigin: Boolean(sameOrigin),
    sessionCookie: {
      name: sessionCookie.name,
      secure: sessionCookie.secure,
      sameSite: sessionCookie.sameSite,
      httpOnly: sessionCookie.httpOnly,
      path: sessionCookie.path,
    },
    homepageStatus: homeResponse.status(),
  };
}
async function installPerformanceObservers(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((selectedTheme) => {
    localStorage.setItem('local-design-library-theme', selectedTheme);
    const target = window as Window & { __folioPerf?: { lcp: number; cls: number; events: Map<number, number> } };
    const metrics = { lcp: 0, cls: 0, events: new Map<number, number>() };
    target.__folioPerf = metrics;
    if (!('PerformanceObserver' in window)) return;
    if (PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) metrics.lcp = Math.max(metrics.lcp, entry.startTime);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    }
    if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) metrics.cls += shift.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    }
    if (PerformanceObserver.supportedEntryTypes.includes('event')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const event = entry as PerformanceEntry & { duration: number; interactionId: number };
          if (event.interactionId > 0) {
            metrics.events.set(event.interactionId, Math.max(metrics.events.get(event.interactionId) || 0, event.duration));
          }
        }
      }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    }
  }, theme);
}

async function benchmarkBrowserProfile(
  baseUrl: string,
  width: number,
  height: number,
  theme: 'light' | 'dark',
  firstImageId: string,
  projectId: number,
): Promise<Record<string, unknown>> {
  if (!browser) throw new Error('Chromium is not available.');
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  try {
    await installPerformanceObservers(page, theme);
    await login(page, baseUrl);
    const navResponse = await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
    if (!navResponse?.ok()) throw new Error('Gallery navigation failed at ' + width + 'x' + height + ' (' + theme + ').');
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(350);

    const initial = await page.evaluate((origin) => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const sameOrigin = resources.filter((entry) => entry.name.startsWith(origin));
      const target = window as Window & { __folioPerf?: { lcp: number; cls: number; events: Map<number, number> } };
      return {
        responseStartMs: Number((nav?.responseStart || 0).toFixed(3)),
        domContentLoadedMs: Number((nav?.domContentLoadedEventEnd || 0).toFixed(3)),
        sameOriginTransferBytes: sameOrigin.reduce((total, entry) => total + entry.transferSize, 0),
        sameOriginResourceCount: sameOrigin.length,
        lcpMs: Number((target.__folioPerf?.lcp || 0).toFixed(3)),
      };
    }, baseUrl);

    log('Measuring Chromium profile ' + width + 'x' + height + ' (' + theme + ').');
    const searchSurface = await page.evaluate(() => {
      const element = document.querySelector<HTMLInputElement>('#global-search');
      if (!element) {
        return {
          present: false,
          visible: false,
          inputDisplay: null,
          inputVisibility: null,
          inputOpacity: null,
          inputWidthPx: 0,
          inputHeightPx: 0,
          inputLeftPx: 0,
          inputRightPx: 0,
          formDisplay: null,
          formWidthPx: 0,
          topbarWidthPx: 0,
        };
      }
      const inputStyle = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const form = element.closest('.search-form');
      const formStyle = form ? window.getComputedStyle(form) : null;
      const formRect = form?.getBoundingClientRect();
      const topbarRect = element.closest('.topbar')?.getBoundingClientRect();
      const visible = inputStyle.display !== 'none' &&
        inputStyle.visibility !== 'hidden' &&
        Number(inputStyle.opacity) > 0 &&
        rect.width > 0 &&
        rect.height > 0;
      return {
        present: true,
        visible,
        inputDisplay: inputStyle.display,
        inputVisibility: inputStyle.visibility,
        inputOpacity: inputStyle.opacity,
        inputWidthPx: Number(rect.width.toFixed(2)),
        inputHeightPx: Number(rect.height.toFixed(2)),
        inputLeftPx: Number(rect.left.toFixed(2)),
        inputRightPx: Number(rect.right.toFixed(2)),
        formDisplay: formStyle?.display || null,
        formWidthPx: Number((formRect?.width || 0).toFixed(2)),
        topbarWidthPx: Number((topbarRect?.width || 0).toFixed(2)),
      };
    });
    const filterSurface = await page.evaluate(() => {
      const element = document.querySelector<HTMLElement>('.gallery-filter-trigger');
      if (!element) return { present: false, visible: false, widthPx: 0, heightPx: 0, initiallyOpen: false };
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const disclosure = element.closest('details');
      return {
        present: true,
        visible: style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0 &&
          rect.width > 0 &&
          rect.height > 0,
        widthPx: Number(rect.width.toFixed(2)),
        heightPx: Number(rect.height.toFixed(2)),
        initiallyOpen: disclosure instanceof HTMLDetailsElement && disclosure.open,
      };
    });
    let filterInteraction = { attempted: false, opened: false, closed: false };
    if (filterSurface.visible) {
      filterInteraction.attempted = true;
      const filter = page.locator('.gallery-filter-trigger');
      await filter.click();
      filterInteraction.opened = await page.waitForFunction(() => {
        const disclosure = document.querySelector('.gallery-filter-trigger')?.closest('details');
        return disclosure instanceof HTMLDetailsElement && disclosure.open;
      }, null, { timeout: 1500 }).then(() => true).catch(() => false);
      if (filterInteraction.opened) {
        await page.locator('.gallery-filter-panel-close').click();
        filterInteraction.closed = await page.waitForFunction(() => {
          const disclosure = document.querySelector('.gallery-filter-trigger')?.closest('details');
          return disclosure instanceof HTMLDetailsElement && !disclosure.open;
        }, null, { timeout: 1500 }).then(() => true).catch(() => false);
      }
    }

    let searchInteraction = { attempted: false, completed: false, durationMs: null as number | null };
    if (searchSurface.visible) {
      searchInteraction.attempted = true;
      const waitForSearchSettle = page.evaluate(() => new Promise<boolean>((resolve) => {
        const finish = () => {
          window.clearTimeout(timeout);
          document.body.removeEventListener('htmx:afterSettle', finish);
          resolve(true);
        };
        const timeout = window.setTimeout(() => {
          document.body.removeEventListener('htmx:afterSettle', finish);
          resolve(false);
        }, 5000);
        document.body.addEventListener('htmx:afterSettle', finish, { once: true });
      }));
      const startedAt = performance.now();
      await page.locator('#global-search').fill('design-0000');
      searchInteraction.completed = await waitForSearchSettle;
      if (searchInteraction.completed) {
        searchInteraction.durationMs = Number((performance.now() - startedAt).toFixed(3));
      }
    }

    const routeSamples = await page.evaluate(async () => {
      const durations: number[] = [];
      for (let index = 0; index < 9; index += 1) {
        const start = performance.now();
        const response = await fetch('/gallery?sort=changed', { cache: 'no-store' });
        if (!response.ok) throw new Error('Gallery benchmark fetch failed: ' + response.status);
        await response.text();
        durations.push(performance.now() - start);
      }
      return durations;
    });
    const relatedRouteSamples = await page.evaluate(async (paths: string[]) => {
      const output: Record<string, { durations: number[]; status: number }> = {};
      for (const route of paths) {
        const durations: number[] = [];
        let status = 0;
        for (let index = 0; index < 7; index += 1) {
          const start = performance.now();
          const response = await fetch(route, { cache: 'no-store' });
          await response.text();
          status = response.status;
          if (!response.ok) throw new Error('Related route benchmark failed: ' + route + ' (' + status + ')');
          durations.push(performance.now() - start);
        }
        output[route] = { durations, status };
      }
      return output;
    }, ['/images/' + firstImageId, '/projects/' + projectId, '/projects/images/' + firstImageId + '/project-picker']);
    const relatedRoutes = Object.fromEntries(
      Object.entries(relatedRouteSamples).map(([route, sample]) => [route, {
        p50Ms: Number(percentile(sample.durations, 0.5).toFixed(3)),
        p95Ms: Number(percentile(sample.durations, 0.95).toFixed(3)),
        status: sample.status,
      }]),
    );

    const final = await page.evaluate(() => {
      const target = window as Window & { __folioPerf?: { lcp: number; cls: number; events: Map<number, number> } };
      const durations = Array.from(target.__folioPerf?.events.values() || []);
      durations.sort((a, b) => a - b);
      return {
        lcpMs: Number((target.__folioPerf?.lcp || 0).toFixed(3)),
        cls: Number((target.__folioPerf?.cls || 0).toFixed(5)),
        inpLabProxyMs: durations.length ? Number(durations[durations.length - 1].toFixed(3)) : null,
        observedInteractions: durations.length,
        eventTimingSupported: PerformanceObserver.supportedEntryTypes.includes('event'),
      };
    });
    return {
      viewport: width + 'x' + height,
      theme,
      initialNavigation: initial,
      responsiveControls: {
        search: { ...searchSurface, interaction: searchInteraction },
        filters: { ...filterSurface, interaction: filterInteraction },
      },
      galleryFetchP50Ms: Number(percentile(routeSamples, 0.5).toFixed(3)),
      galleryFetchP95Ms: Number(percentile(routeSamples, 0.95).toFixed(3)),
      inspectorProjectAndPickerRoutes: relatedRoutes,
      labWebVitals: {
        lcpMs: final.lcpMs,
        inpProxyMs: final.inpLabProxyMs,
        cls: final.cls,
        eventTimingSupported: final.eventTimingSupported,
        observedInteractions: final.observedInteractions,
        note: 'Synthetic Chromium lab values only. INP is a maximum observed interaction-event duration proxy, not field INP or a CrUX measurement.',
      },
    };
  } finally {
    await context.close();
  }
}

async function benchmarkThumbnail(page: Page, image: ImageRow, sourceId: number): Promise<Record<string, unknown>> {
  const suffix = sourceId + '-' + image.id + '-' + image.modified_ns + '-' + image.size_bytes + '-preview-v2';
  const thumbnailPath = path.join(appDataRoot, 'thumbnails', suffix + '.webp');
  await fs.rm(thumbnailPath, { force: true });
  const cold = await page.evaluate(async (id) => {
    const start = performance.now();
    const response = await fetch('/thumbnails/' + id, { cache: 'no-store' });
    const bytes = await response.arrayBuffer();
    return { status: response.status, durationMs: Number((performance.now() - start).toFixed(3)), bytes: bytes.byteLength };
  }, image.id);
  if (cold.status !== 200 || cold.bytes === 0) throw new Error('Cold thumbnail request failed.');
  const warmSamples = await page.evaluate(async (id) => {
    const values: number[] = [];
    for (let index = 0; index < 12; index += 1) {
      const start = performance.now();
      const response = await fetch('/thumbnails/' + id, { cache: 'no-store' });
      await response.arrayBuffer();
      if (!response.ok) throw new Error('Warm thumbnail request failed: ' + response.status);
      values.push(performance.now() - start);
    }
    return values;
  }, image.id);

  await fs.rm(thumbnailPath, { force: true });
  const concurrent = await page.evaluate(async (id) => {
    const starts = Array.from({ length: 6 }, () => performance.now());
    const values = await Promise.all(starts.map(async (start) => {
      const response = await fetch('/thumbnails/' + id, { cache: 'no-store' });
      const body = await response.arrayBuffer();
      if (!response.ok || body.byteLength === 0) throw new Error('Concurrent cold thumbnail request failed.');
      return performance.now() - start;
    }));
    return values;
  }, image.id);
  return {
    cold: { durationMs: cold.durationMs, bytes: cold.bytes },
    warm: {
      p50Ms: Number(percentile(warmSamples, 0.5).toFixed(3)),
      p95Ms: Number(percentile(warmSamples, 0.95).toFixed(3)),
      samples: warmSamples.length,
    },
    concurrentCold: {
      requests: concurrent.length,
      p50Ms: Number(percentile(concurrent, 0.5).toFixed(3)),
      p95Ms: Number(percentile(concurrent, 0.95).toFixed(3)),
    },
    note: 'HTTP fetches use cache:no-store to measure server work; generated preview files are disposable and isolated to this run.',
  };
}

async function readWorkerRss(pid: number): Promise<number> {
  try {
    const status = await fs.readFile('/proc/' + pid + '/status', 'utf8');
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB$/m);
    return match ? Number(match[1]) * 1024 : 0;
  } catch {
    return 0;
  }
}

async function readWorkerCpuClockTicks(pid: number): Promise<number | null> {
  try {
    const stat = await fs.readFile('/proc/' + pid + '/stat', 'utf8');
    const closingCommandParen = stat.lastIndexOf(')');
    if (closingCommandParen < 0) return null;
    const fields = stat.slice(closingCommandParen + 1).trim().split(/\s+/);
    const userTicks = Number(fields[11]);
    const systemTicks = Number(fields[12]);
    return Number.isFinite(userTicks + systemTicks) ? userTicks + systemTicks : null;
  } catch {
    return null;
  }
}

async function benchmarkWorker(catalogueSourceId: number): Promise<Record<string, unknown>> {
  if (!appPool) throw new Error('MariaDB pool is not initialized.');
  // Visual analysis selects candidates across every visible source, not only the active scan.
  // Hide the already-measured metadata-only catalogue so it cannot starve the
  // dedicated 24-file fixture with synthetic paths that do not exist on disk.
  const [hiddenCatalogueSource] = await appPool.execute<ResultSetHeader>(
    'UPDATE sources SET visible = 0 WHERE id = ? AND visible = 1',
    [catalogueSourceId],
  );
  if (hiddenCatalogueSource.affectedRows !== 1) {
    throw new Error('The synthetic catalogue source could not be isolated before worker benchmarking.');
  }
  await fs.mkdir(workerRoot, { recursive: true });
  const fileCount = 24;
  for (let index = 0; index < fileCount; index += 1) {
    await createFixtureImage(path.join(workerRoot, 'worker-' + String(index + 1).padStart(3, '0') + '.png'), index + 20);
  }
  const pathHash = createHash('sha256').update(path.normalize(workerRoot)).digest('hex');
  const [sourceResult] = await appPool.execute<ResultSetHeader>(
    'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
    [workerRoot, pathHash],
  );
  const sourceId = sourceResult.insertId;
  const scanId = randomUUID();
  await appPool.execute("INSERT INTO scan_state (source_id, scan_id, status) VALUES (?, ?, 'pending')", [sourceId, scanId]);
  const started = performance.now();
  worker = await runChild(process.execPath, ['scripts/index-worker.ts'], {
    ...process.env,
    NODE_ENV: 'production',
    IMAGE_ROOT: imageRoot,
    DB_HOST: dbHost,
    DB_PORT: String(dbPort),
    DB_USER: appUser,
    DB_PASSWORD: appPassword,
    DB_NAME: databaseName,
    SCAN_BATCH_SIZE: '25',
    VISUAL_ANALYSIS_BATCH_SIZE: '5',
  });
  const deadline = Date.now() + 150_000;
  let scanStatus = 'pending';
  let visualComplete = false;
  let workerCpuStartTicks: number | null = null;
  let workerCpuEndTicks: number | null = null;
  while (Date.now() < deadline) {
    const [scanRows] = await appPool.execute<ScanRow[]>('SELECT status, processed, discovered FROM scan_state WHERE source_id = ?', [sourceId]);
    scanStatus = scanRows[0]?.status || 'missing';
    const [analysisRows] = await appPool.execute<Array<RowDataPacket & { total: number; complete: number }>>(
      "SELECT COUNT(*) AS total, SUM(status = 'complete') AS complete FROM image_visual_analysis a JOIN images i ON i.id = a.image_id WHERE i.source_id = ?",
      [sourceId],
    );
    visualComplete = Number(analysisRows[0]?.total) >= fileCount && Number(analysisRows[0]?.complete) >= fileCount;
    workerMaxRssBytes = Math.max(workerMaxRssBytes, await readWorkerRss(worker.child.pid || -1));
    const cpuTicks = await readWorkerCpuClockTicks(worker.child.pid || -1);
    if (cpuTicks !== null) {
      if (workerCpuStartTicks === null) workerCpuStartTicks = cpuTicks;
      workerCpuEndTicks = cpuTicks;
    }
    if (scanStatus === 'complete' && visualComplete) break;
    if (worker.child.exitCode !== null || worker.child.signalCode !== null) {
      throw new Error('Indexing worker stopped before the fixture completed.\n' + worker.output() + worker.errors());
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  const durationMs = performance.now() - started;
  const finalCpuTicks = await readWorkerCpuClockTicks(worker.child.pid || -1);
  if (finalCpuTicks !== null) workerCpuEndTicks = finalCpuTicks;
  if (scanStatus !== 'complete' || !visualComplete) {
    throw new Error('Worker fixture did not complete within 150 seconds. State=' + scanStatus + '\n' + worker.output() + worker.errors());
  }
  await stopChild(worker);
  const [finalRows] = await appPool.execute<ScanRow[]>('SELECT status, processed, discovered FROM scan_state WHERE source_id = ?', [sourceId]);
  return {
    fileCount,
    catalogueSourceHiddenDuringWorker: true,
    scanStatus: finalRows[0]?.status,
    discovered: Number(finalRows[0]?.discovered || 0),
    processed: Number(finalRows[0]?.processed || 0),
    elapsedMs: Number(durationMs.toFixed(3)),
    imagesPerSecond: Number((fileCount / (durationMs / 1000)).toFixed(3)),
    maxWorkerRssBytes: workerMaxRssBytes || null,
    workerCpuClockTicks: workerCpuStartTicks !== null && workerCpuEndTicks !== null
      ? Math.max(0, workerCpuEndTicks - workerCpuStartTicks)
      : null,
    queueAgeMs: Number(durationMs.toFixed(3)),
    note: 'Disposable 24-file PNG scan and visual-analysis job. The metadata-only catalogue source is hidden during this phase because Folio visual analysis selects candidates across all visible sources. Peak RSS and user+system CPU clock-tick deltas are sampled from Linux /proc when available; ticks are not converted to percentages. No owner library or persistent worker queue is used.',
  };
}

async function readCgroupFile(fileName: string): Promise<string | null> {
  return fs.readFile('/sys/fs/cgroup/' + fileName, 'utf8').catch(() => null);
}

async function main(): Promise<void> {
  log('Creating isolated MariaDB schema and disposable library fixtures for ' + tier + ' catalogue rows.');
  await fs.mkdir(imageRoot, { recursive: true });
  admin = await createConnection({ host: dbHost, port: dbPort, user: adminUser, password: adminPassword, multipleStatements: false });
  await admin.query('CREATE DATABASE ' + quoteIdentifier(databaseName) + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query('CREATE USER ' + quoteLiteral(appUser) + '@' + quoteLiteral('%') + ' IDENTIFIED BY ' + quoteLiteral(appPassword));
  await admin.query('GRANT ALL PRIVILEGES ON ' + quoteIdentifier(databaseName) + '.* TO ' + quoteLiteral(appUser) + '@' + quoteLiteral('%'));
  appPool = createPool({
    host: dbHost, port: dbPort, user: appUser, password: appPassword, database: databaseName,
    connectionLimit: 16, waitForConnections: true, supportBigNumbers: true, bigNumberStrings: true,
  });

  server = await runChild(process.execPath, ['server.ts'], {
    ...process.env,
    NODE_ENV: 'production',
    // The benchmark fixture is intentionally loopback-only and HTTP; do not
    // advertise Secure cookies to a browser that cannot persist them here.
    SESSION_COOKIE_SECURE: 'false',
    IMAGE_ROOT: imageRoot,
    APP_DATA_DIR: appDataRoot,
    PORT: '0',
    OPEN_BROWSER: 'false',
    AUTH_PASSWORD: authPassword,
    SESSION_SECRET: sessionSecret,
    DB_HOST: dbHost,
    DB_PORT: String(dbPort),
    DB_USER: appUser,
    DB_PASSWORD: appPassword,
    DB_NAME: databaseName,
    DB_POOL_SIZE: '16',
  });
  const port = await waitForServer(server);
  const baseUrl = 'http://127.0.0.1:' + port;
  await waitForHealth(baseUrl + '/health', server);

  if (authSmokeOnly) {
    log('Running isolated production-mode loopback authentication smoke.');
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const authentication = await login(page, baseUrl);
    await context.close();
    process.stdout.write(JSON.stringify({
      schemaVersion: 1,
      smoke: {
        name: 'production-mode loopback form authentication',
        passed: true,
        userLibraryUsed: false,
        authentication,
      },
      environment: { node: process.version, platform: process.platform, browser: browser.version() },
    }, null, 2) + '\n');
    log('Production-mode loopback authentication smoke passed.');
    return;
  }

  const [sourceRows] = await appPool.execute<SourceRow[]>('SELECT id FROM sources WHERE path = ?', [imageRoot]);
  if (!sourceRows[0]) throw new Error('Isolated production startup did not register the disposable source.');
  const sourceId = sourceRows[0].id;
  const fixture = await createSyntheticCatalogue(sourceId);
  const offset = Math.max(0, Math.floor(tier * 0.8));
  log('Running SQL query-plan and latency cases.');
  const sqlMeasurements = await analyseAndMeasure(appPool, queryCases(sourceId, fixture.projectId, offset, fixture.firstImage.file_name));

  log('Starting isolated Chromium browser matrix.');
  browser = await chromium.launch({ headless: true });
  const browserMeasurements: Array<Record<string, unknown>> = [];
  for (const profile of [[1440, 900], [768, 1024], [390, 844]] as const) {
    for (const theme of ['light', 'dark'] as const) {
      browserMeasurements.push(await benchmarkBrowserProfile(baseUrl, profile[0], profile[1], theme, fixture.firstImage.id, fixture.projectId));
    }
  }

  const thumbnailContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const thumbnailPage = await thumbnailContext.newPage();
  await login(thumbnailPage, baseUrl);
  const thumbnailMeasurements = await benchmarkThumbnail(thumbnailPage, fixture.firstImage, sourceId);
  await thumbnailContext.close();

  log('Running a separate bounded indexing and visual-analysis worker fixture.');
  const workerMeasurements = await benchmarkWorker(sourceId);

  const [serverVersionRows] = await appPool.query<Array<RowDataPacket & { version: string }>>('SELECT VERSION() AS version');
  const cgroupMemory = await readCgroupFile('memory.max');
  const cgroupCpu = await readCgroupFile('cpu.max');
  const report = {
    schemaVersion: 1,
    benchmark: {
      name: 'Folio synthetic catalogue / runtime baseline',
      runId,
      startedAt,
      completedAt: new Date().toISOString(),
      catalogueTier: tier,
      syntheticCatalogueRows: tier,
      physicalCatalogueFixtureFiles: 8,
      separateWorkerFixtureFiles: 24,
      userLibraryUsed: false,
      disposableDatabase: databaseName,
      disposableImageRoot: true,
    },
    environment: {
      gitCommit: process.env.GITHUB_SHA || 'not-provided',
      os: { platform: process.platform, release: os.release(), arch: os.arch(), cpus: os.cpus().map((cpu) => cpu.model), totalMemoryBytes: os.totalmem() },
      cgroup: { memoryMax: cgroupMemory?.trim() || null, cpuMax: cgroupCpu?.trim() || null },
      node: process.version,
      mariadb: String(serverVersionRows[0]?.version || 'unknown'),
      sharp: sharp.versions,
      browser: browser?.version() || 'unknown',
      viewportMatrix: ['1440x900', '768x1024', '390x844'],
      themes: ['light', 'dark'],
    },
    methodology: {
      sqlSamples: '2 warm-ups plus 9 measured samples for each deterministic SQL query; p50/p95 use nearest-rank percentiles.',
      queryPlans: 'ANALYZE FORMAT=JSON is captured for each case; plans and timing execute against the same synthetic MariaDB schema.',
      browser: 'Fresh Chromium context per viewport/theme; first navigation, same-origin transferSize, LCP, CLS, event-duration INP proxy and repeat Gallery fetch latency.',
      image: 'One disposable PNG measures cold preview generation, 12 warm server reads and six concurrent cold requests.',
      worker: 'A separate 24-file synthetic PNG source is processed by the real Folio index worker; time and Linux peak sampled RSS are captured.',
      limitations: 'All timings are CI lab measurements for the reported runner and must not be presented as real-user field data. wire bytes are same-origin browser Resource Timing transferSize, not packet/TLS captures.',
    },
    measurements: {
      sql: sqlMeasurements,
      browser: browserMeasurements,
      thumbnail: thumbnailMeasurements,
      worker: workerMeasurements,
    },
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

try {
  await main();
} finally {
  await stopChild(worker);
  await stopChild(server);
  await browser?.close().catch(() => {});
  await appPool?.end().catch(() => {});
  if (admin) {
    await admin.query('DROP DATABASE IF EXISTS ' + quoteIdentifier(databaseName)).catch(() => {});
    await admin.query('DROP USER IF EXISTS ' + quoteLiteral(appUser) + '@' + quoteLiteral('%')).catch(() => {});
    await admin.end().catch(() => {});
  }
  await fs.rm(temporaryRoot, { recursive: true, force: true }).catch(() => {});
}
