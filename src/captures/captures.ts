import type { Application, Request, RequestHandler, Response } from 'express';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { CaptureRow } from '../../types/database.ts';
import type { SessionFlashMessage } from '../../types/session.ts';
import type { CaptureProvider } from './capture-url.ts';
import { parseCaptureUrl } from './capture-url.ts';

type TemplateContext = Record<string, unknown>;


interface CaptureRouteDependencies {
  pool: Pool;
  pageData: () => Promise<TemplateContext>;
  requireCsrf: RequestHandler;
  csrfToken: (req: Request) => string;
  setFlash: (req: Request, message: string, category?: string) => void;
  takeFlashes: (req: Request) => SessionFlashMessage[];
  nunjucks: Pick<typeof import('nunjucks'), 'render'>;
  renderAppShell: (
    res: Response,
    req: Request,
    page: TemplateContext,
    region: string,
    options?: Record<string, unknown>,
  ) => Promise<unknown>;
}

const PAGE_SIZE = 36;
const MAX_PAGE = 100_000;

function timelinePageNumber(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{1,6}$/.test(value)) return 1;
  return Math.min(MAX_PAGE, Math.max(1, Number(value) || 1));
}

function captureId(value: unknown): string | null {
  return typeof value === 'string' && /^\d{1,20}$/.test(value) && !/^0+$/.test(value) ? value : null;
}

function providerLabel(provider: CaptureProvider): string {
  return provider === 'youtube' ? 'YouTube' : provider === 'threads' ? 'Threads' : 'Instagram';
}

function registerCaptureRoutes(app: Application, deps: CaptureRouteDependencies): void {
  const { pool, pageData, requireCsrf, csrfToken, setFlash, takeFlashes, nunjucks, renderAppShell } = deps;

  async function renderTimeline(
    req: Request,
    res: Response,
    options: { pageNumber?: number; formError?: string; submittedUrl?: string; statusCode?: number } = {},
  ) {
    const [countRows] = await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS total FROM captures');
    const totalCount = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    const currentPage = Math.min(options.pageNumber || timelinePageNumber(req.query.page), totalPages);
    const [rows] = await pool.execute<CaptureRow[]>(
      "SELECT id, provider, canonical_id, canonical_url, status, captured_at, " +
      "DATE_FORMAT(captured_at, '%d %b %Y · %H:%i') AS captured_label " +
      "FROM captures ORDER BY captured_at DESC, id DESC LIMIT ? OFFSET ?",
      [PAGE_SIZE + 1, (currentPage - 1) * PAGE_SIZE],
    );
    const captures = rows.slice(0, PAGE_SIZE).map((row) => ({
      ...row,
      platform_label: providerLabel(row.provider),
      captured_at_iso: row.captured_at instanceof Date ? row.captured_at.toISOString() : String(row.captured_at),
    }));
    const page = await pageData();
    // This route is not a selected gallery category; keep the Timeline destination as the only active nav item.
    if (Array.isArray(page.categories)) {
      page.categories = page.categories.map((category) => (
        category && typeof category === 'object'
          ? { ...(category as Record<string, unknown>), selected: false }
          : category
      ));
    }
    const region = nunjucks.render('timeline.html', {
      captures,
      total_count: totalCount,
      csrf_token: csrfToken(req),
      current_page: currentPage,
      has_previous: currentPage > 1,
      has_next: rows.length > PAGE_SIZE,
      previous_page: Math.max(1, currentPage - 1),
      next_page: currentPage + 1,
      form_error: options.formError || '',
      submitted_url: options.submittedUrl || '',
      flashes: options.formError ? [] : takeFlashes(req),
    });
    if (options.statusCode) res.status(options.statusCode);
    return renderAppShell(res, req, page, region, { timeline_page: true });
  }

  app.get('/timeline', async (req, res, next) => {
    try {
      return await renderTimeline(req, res);
    } catch (error) {
      return next(error);
    }
  });

  app.post('/captures', requireCsrf, async (req, res, next) => {
    try {
      const submittedUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const parsed = parseCaptureUrl(submittedUrl);
      if (!parsed) {
        return await renderTimeline(req, res, {
          formError: 'Enter a supported public Instagram, Threads or YouTube post link using HTTPS.',
          submittedUrl,
          statusCode: 422,
        });
      }

      const [insert] = await pool.execute<ResultSetHeader>(
        'INSERT IGNORE INTO captures (provider, canonical_id, canonical_url) VALUES (?, ?, ?)',
        [parsed.provider, parsed.canonicalId, parsed.canonicalUrl],
      );
      if (insert.affectedRows === 1) {
        setFlash(req, `${parsed.platformLabel} link saved to Timeline.`);
      } else {
        setFlash(req, `${parsed.platformLabel} link is already in Timeline.`, 'success');
      }
      return res.redirect(303, '/timeline');
    } catch (error) {
      return next(error);
    }
  });

  app.post('/captures/:captureId/remove', requireCsrf, async (req, res, next) => {
    try {
      const id = captureId(req.params.captureId);
      if (!id) return res.sendStatus(404);
      const [result] = await pool.execute<ResultSetHeader>('DELETE FROM captures WHERE id = ?', [id]);
      if (!result.affectedRows) return res.sendStatus(404);
      setFlash(req, 'Link removed from Timeline. The original post and local files are unchanged.');
      return res.redirect(303, '/timeline');
    } catch (error) {
      return next(error);
    }
  });
}

export { registerCaptureRoutes };
