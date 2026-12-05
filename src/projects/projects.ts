import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { ProjectSummary } from '../../types/domain.ts';
import type {
  ImageRecordRow,
  ProjectArchiveStateRow,
  ProjectCardRow,
  ProjectCategoryCountRow,
  ProjectChoiceRow,
  ProjectExistsRow,
  ProjectImageOrderRow,
  ProjectNextSortOrderRow,
  ProjectSidebarRow,
} from '../../types/database.ts';

type TemplateContext = Record<string, unknown>;
type ProjectDetails = Pick<ProjectSummary, 'id' | 'name' | 'description' | 'color' | 'is_pinned' | 'is_archived'>;

interface ProjectPinStateRow extends RowDataPacket {
  id: number;
  is_pinned: number;
  is_archived: number;
  sort_order: number;
}

interface ProjectPageOptions {
  pushUrl?: string;
  message?: string;
  error?: string;
  createError?: string;
  createName?: string;
  createDescription?: string;
  createColor?: string;
  editName?: string;
  editDescription?: string;
  editColor?: string;
  removedProjectId?: number;
}

interface ProjectSidebarGroups<T extends { is_archived: boolean; is_pinned: boolean } = ProjectSummary> {
  active: T[];
  pinned: T[];
  unpinned: T[];
  archived: T[];
}

interface ProjectPageContext extends TemplateContext {
  page: TemplateContext;
  projects_sidebar: ProjectSidebarGroups;
  csrf_token: string;
  project_message: string;
  project_error: string;
  create_error: string;
  create_name: string;
  create_description: string;
  create_color: string;
  project: ProjectSummary | null;
  edit_name: string;
  edit_description: string;
  edit_color: string;
  project_images: TemplateContext[];
  project_suggestions: TemplateContext[];
  project_more_images: number;
  project_hidden_images: number;
}

interface InspectorPickerOptions {
  message?: string;
  error?: boolean;
}

interface ProjectRouteDependencies {
  pool: Pool;
  PAGE_SIZE: number;
  pageData: () => Promise<TemplateContext>;
  imageView: (
    row: ImageRecordRow,
    q?: string,
    category?: string,
    offset?: number,
    sort?: string,
    projectId?: number | null,
  ) => Promise<TemplateContext>;
  findImage: (imageId: number) => Promise<ImageRecordRow | null>;
  isHtmx: (req: Request) => boolean;
  requireCsrf: RequestHandler;
  csrfToken: (req: Request) => string;
  nunjucks: Pick<typeof import('nunjucks'), 'render'>;
  renderAppShell: (
    res: Response,
    req: Request,
    page: TemplateContext,
    region: string,
    options?: Record<string, unknown>,
  ) => Promise<unknown>;
}

const NAME_LIMIT = 100;
const DESCRIPTION_LIMIT = 1000;
const DEFAULT_COLOR = 'none';
const PROJECT_DISPLAY_ORDER = 'p.is_archived, p.is_pinned DESC, CASE WHEN p.is_pinned = 1 THEN p.sort_order END, p.id DESC';

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validateName(value: unknown): { value?: string; error?: string } {
  if (typeof value !== 'string') return { error: 'Enter a project name.' };
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) return { error: 'Enter a project name.' };
  if (name.length > NAME_LIMIT) return { error: 'Project names can be up to 100 characters.' };
  return { value: name };
}

function validateDescription(value: unknown): { value?: string; error?: string } {
  if (value === undefined || value === null) return { value: '' };
  if (typeof value !== 'string') return { error: 'Enter a valid project description.' };
  const description = value.trim();
  if (description.length > DESCRIPTION_LIMIT) return { error: 'Descriptions can be up to 1,000 characters.' };
  return { value: description };
}

function validateColor(value: unknown): string | null {
  const color = String(value ?? DEFAULT_COLOR).trim();
  if (color === 'none') return 'none';
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : null;
}

function submittedColor(body: Record<string, unknown>): string | null {
  return validateColor(body.color === 'custom' ? body.custom_color : body.color);
}

function imageSelectSql(): string {
  return 'SELECT i.id, i.source_id, s.path AS source_path, i.relative_path, i.file_name, i.category, i.extension, ' +
    'i.size_bytes, i.modified_ns, i.width, i.height ';
}

function sidebarGroups<T extends { is_archived: boolean; is_pinned: boolean }>(projects: T[]): ProjectSidebarGroups<T> {
  const active = projects.filter((project) => !project.is_archived);
  return {
    active,
    pinned: active.filter((project) => project.is_pinned),
    unpinned: active.filter((project) => !project.is_pinned),
    archived: projects.filter((project) => project.is_archived),
  };
}

function projectColorStylesheetRules(rows: Array<{ id: unknown; color: unknown }>): string {
  const rules = [];
  for (const row of rows) {
    const id = Number(row.id);
    const color = validateColor(row.color);
    if (!Number.isSafeInteger(id) || id < 1 || !color || color === DEFAULT_COLOR) continue;
    rules.push('.project-color-marker[data-project-id="' + id + '"] { background-color: ' + color + '; }');
    rules.push('.inspector-project-picker-name[data-project-id="' + id + '"] { color: ' + color + '; }');
    rules.push('.inspector-project-picker-color[data-project-id="' + id + '"] { background-color: ' + color + '; }');
  }
  return rules.join('\n');
}

function registerProjectRoutes(app: Application, deps: ProjectRouteDependencies): void {
  const { pool, PAGE_SIZE, pageData, imageView, findImage, isHtmx, requireCsrf, csrfToken, nunjucks, renderAppShell } = deps;

  async function projectCards(): Promise<ProjectSummary[]> {
    const [rows] = await pool.query<ProjectCardRow[]>(
      'SELECT p.id, p.name, p.description, p.color, p.is_pinned, p.is_archived, p.sort_order, ' +
      'COUNT(DISTINCT pi.image_id) AS image_count, COUNT(DISTINCT CASE WHEN s.visible = 1 THEN i.id END) AS available_image_count ' +
      'FROM projects p LEFT JOIN project_images pi ON pi.project_id = p.id ' +
      'LEFT JOIN images i ON i.id = pi.image_id LEFT JOIN sources s ON s.id = i.source_id ' +
      'GROUP BY p.id, p.name, p.description, p.color, p.is_pinned, p.is_archived, p.sort_order ' +
      'ORDER BY ' + PROJECT_DISPLAY_ORDER,
    );
    return rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      description: row.description || '',
      color: row.color,
      is_pinned: Boolean(Number(row.is_pinned)),
      is_archived: Boolean(Number(row.is_archived)),
      sort_order: Number(row.sort_order),
      image_count: Number(row.image_count),
      available_image_count: Number(row.available_image_count),

    }));
  }

  async function projectImages(projectId: number): Promise<TemplateContext[]> {
    const [rows] = await pool.execute<ImageRecordRow[]>(
      imageSelectSql() +
      'FROM project_images pi JOIN images i ON i.id = pi.image_id ' +
      'JOIN sources s ON s.id = i.source_id ' +
      'WHERE pi.project_id = ? AND s.visible = 1 ' +
      'ORDER BY pi.sort_order, pi.added_at DESC, pi.image_id DESC LIMIT ?',
      [projectId, PAGE_SIZE],
    );
    return Promise.all(rows.map((row) => imageView(row, '', '', 0, 'name', projectId)));
  }

  async function projectSuggestions(projectId: number): Promise<TemplateContext[]> {
    const [categoryRows] = await pool.execute<ProjectCategoryCountRow[]>(
      'SELECT i.category, COUNT(*) AS matches FROM project_images pi ' +
      'JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id ' +
      'WHERE pi.project_id = ? AND s.visible = 1 ' +
      'GROUP BY i.category ORDER BY matches DESC, i.category LIMIT 3',
      [projectId],
    );
    const categories = categoryRows.map((row) => row.category);
    const findSuggestions = async (matchingCategories: string[]): Promise<TemplateContext[]> => {
      let sql = imageSelectSql() +
        'FROM images i JOIN sources s ON s.id = i.source_id ' +
        'WHERE s.visible = 1 AND NOT EXISTS ' +
        '(SELECT 1 FROM project_images pi WHERE pi.project_id = ? AND pi.image_id = i.id) ';
      const values: Array<string | number> = [projectId];
      if (matchingCategories.length) {
        sql += 'AND i.category IN (' + matchingCategories.map(() => '?').join(',') + ') ';
        values.push(...matchingCategories);
      }
      sql += 'ORDER BY i.modified_ns DESC, i.id DESC LIMIT 8';
      const [rows] = await pool.execute<ImageRecordRow[]>(sql, values);
      return Promise.all(rows.map((row) => imageView(row, '', '', 0, 'name', projectId)));
    };
    const suggestions = await findSuggestions(categories);
    return suggestions.length || !categories.length ? suggestions : findSuggestions([]);
  }

  function renderSidebarList(projects: ProjectSummary[], req: Request, oob = false): string {
    return nunjucks.render('project-sidebar-list.html', {
      projects_sidebar: sidebarGroups(projects),
      csrf_token: csrfToken(req),
      sidebar_oob: oob,
    });
  }

  async function projectPageContext(
    req: Request,
    projectId: number | null,
    extra: ProjectPageOptions = {},
  ): Promise<ProjectPageContext | null> {
    const page = await pageData();
    const allProjects = await projectCards();
    const context: ProjectPageContext = {
      page,
      projects_sidebar: sidebarGroups(allProjects),
      csrf_token: csrfToken(req),
      project_message: extra.message || '',
      project_error: extra.error || '',
      create_error: extra.createError || '',
      create_name: extra.createName || '',
      create_description: extra.createDescription || '',
      create_color: extra.createColor || DEFAULT_COLOR,

      project: null,
      edit_name: '',
      edit_description: '',
      edit_color: '',
      project_images: [],
      project_suggestions: [],
      project_more_images: 0,
      project_hidden_images: 0,
    };
    if (projectId !== null) {
      const project = allProjects.find((item) => item.id === projectId);
      if (!project) return null;
      context.project = project;
      context.edit_name = extra.editName ?? project.name;
      context.edit_description = extra.editDescription ?? project.description;
      context.edit_color = extra.editColor ?? project.color;
      context.project_images = await projectImages(projectId);
      context.project_suggestions = await projectSuggestions(projectId);
      context.project_more_images = Math.max(0, project.available_image_count - context.project_images.length);
      context.project_hidden_images = Math.max(0, project.image_count - project.available_image_count);
    }
    return context;
  }

  async function renderProjectPage(
    req: Request,
    res: Response,
    next: NextFunction,
    projectId: number | null = null,
    extra: ProjectPageOptions = {},
  ) {
    try {
      let context = await projectPageContext(req, projectId, extra);
      if (!context && extra.createError && projectId !== null) context = await projectPageContext(req, null, extra);
      if (!context) return res.sendStatus(404);
      const region = context.project
        ? nunjucks.render('projects.html', context)
        : nunjucks.render('gallery.html', context);
      if (extra.pushUrl && isHtmx(req)) res.set('HX-Push-Url', extra.pushUrl);
      if (!context.project && projectId !== null && isHtmx(req)) res.set('HX-Replace-Url', '/');
      if (isHtmx(req)) {
        const allProjects = [...context.projects_sidebar.active, ...context.projects_sidebar.archived];
        return res.set('Vary', 'HX-Request').send(region + renderSidebarList(allProjects, req, true));
      }
      return renderAppShell(res, req, context.page, region, {
        projects_sidebar: context.projects_sidebar,
      });
    } catch (error) {
      return next(error);
    }
  }

  async function renderSidebarMutation(
    req: Request,
    res: Response,
    next: NextFunction,
    extra: ProjectPageOptions = {},
  ) {
    try {
      if (!isHtmx(req)) return res.redirect('/');
      const allProjects = await projectCards();
      let response = renderSidebarList(allProjects, req);
      const currentUrl = new URL(req.get('HX-Current-URL') || '/', 'http://127.0.0.1');
      if (currentUrl.pathname === '/projects' || currentUrl.pathname.startsWith('/projects/')) {
        const match = currentUrl.pathname.match(/^\/projects\/([0-9]+)(?:\/|$)/);
        const currentProjectId = match ? parseId(match[1]) : null;
        const context = currentProjectId ? await projectPageContext(req, currentProjectId, extra) : null;
        let region;
        if (context) {
          region = nunjucks.render('projects.html', context);
        } else {
          region = nunjucks.render('gallery.html', { page: await pageData() });
          res.set('HX-Replace-Url', '/');
        }
        response += region.replace('id="content-region"', 'id="content-region" hx-swap-oob="outerHTML"');
      }
      return res.set('Vary', 'HX-Request').send(response);
    } catch (error) {
      return next(error);
    }
  }
  async function projectExists(projectId: number): Promise<ProjectDetails | null> {
    const [rows] = await pool.execute<ProjectExistsRow[]>(
      'SELECT id, name, description, color, is_pinned, is_archived FROM projects WHERE id = ?',
      [projectId],
    );
    if (!rows[0]) return null;
    return {
      id: Number(rows[0].id),
      name: rows[0].name,
      description: rows[0].description || '',
      color: rows[0].color,
      is_pinned: Boolean(Number(rows[0].is_pinned)),
      is_archived: Boolean(Number(rows[0].is_archived)),
    };
  }

  async function renderInspectorResult(
    res: Response,
    req: Request,
    projectId: number | null,
    message: string,
    error = false,
    refreshSidebar = false,
  ) {
    const project = projectId ? await projectExists(projectId) : null;
    let result = nunjucks.render('project-action-result.html', { project, message, error });
    if (refreshSidebar) result += renderSidebarList(await projectCards(), req, true);
    return res.set('Vary', 'HX-Request').send(result);
  }

  async function inspectorProjectPickerMarkup(
    req: Request,
    imageId: number,
    options: InspectorPickerOptions = {},
  ): Promise<string> {
    const [rows] = await pool.execute<ProjectChoiceRow[]>(
      'SELECT p.id, p.name, p.color, p.is_pinned, pi.image_id AS included_image_id FROM projects p ' +
      'LEFT JOIN project_images pi ON pi.project_id = p.id AND pi.image_id = ? ' +
      'WHERE p.is_archived = 0 ORDER BY ' + PROJECT_DISPLAY_ORDER,
      [imageId],
    );
    const projectChoices = rows.map((project) => ({
      id: Number(project.id),
      name: project.name,
      color: project.color,
      is_pinned: Boolean(Number(project.is_pinned)),
      already_added: project.included_image_id !== null,
    }));
    return nunjucks.render('inspector-project-picker-results.html', {
      project_choices_pinned: projectChoices.filter((project) => project.is_pinned),
      project_choices_unpinned: projectChoices.filter((project) => !project.is_pinned),
      image_id: imageId,
      csrf_token: csrfToken(req),
      message: options.message || '',
      error: Boolean(options.error),
    });
  }

  async function renderInspectorPickerSwap(
    res: Response,
    req: Request,
    imageId: number,
    message: string,
    error = false,
    refreshSidebar = false,
    affectedProjectId: number | null = null,
  ) {
    let result = await inspectorProjectPickerMarkup(req, imageId, { message, error });
    if (refreshSidebar) result += renderSidebarList(await projectCards(), req, true);
    if (affectedProjectId) result += await renderActiveProjectPageOob(req, affectedProjectId);
    return res.set('Vary', 'HX-Request').send(result);
  }

  async function renderActiveProjectPageOob(req: Request, affectedProjectId: number): Promise<string> {
    const currentUrl = new URL(req.get('HX-Current-URL') || '/', 'http://127.0.0.1');
    const projectPageMatch = currentUrl.pathname.match(/^\/projects\/([0-9]+)\/?$/);
    const imageProjectId = currentUrl.pathname.startsWith('/images/')
      ? parseId(currentUrl.searchParams.get('project_id'))
      : null;
    const activeProjectId = projectPageMatch ? parseId(projectPageMatch[1]) : imageProjectId;
    if (activeProjectId !== affectedProjectId) return '';

    const context = await projectPageContext(req, affectedProjectId);
    if (!context?.project) return '';
    return nunjucks.render('projects.html', context).replace(
      'id="content-region"',
      'id="content-region" hx-swap-oob="outerHTML"',
    );
  }

  async function renderInspectorPickerCreateResult(
    res: Response,
    req: Request,
    imageId: number,
    projectId: number,
  ) {
    const project = await projectExists(projectId);
    let result = nunjucks.render('project-action-result.html', {
      project,
      message: 'Project created and image added.',
      error: false,
    });
    const picker = await inspectorProjectPickerMarkup(req, imageId);
    result += picker.replace(
      'id="inspector-project-picker-results"',
      'id="inspector-project-picker-results" hx-swap-oob="outerHTML"',
    );
    result += renderSidebarList(await projectCards(), req, true);
    return res.set('Vary', 'HX-Request').send(result);
  }

  async function createProject(
    name: string,
    description: string,
    color: string,
    imageId: number | null = null,
  ): Promise<number> {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [orderRows] = await connection.query<ProjectNextSortOrderRow[]>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM projects');
      const [result] = await connection.execute<ResultSetHeader>(
        'INSERT INTO projects (name, description, color, sort_order) VALUES (?, ?, ?, ?)',
        [name, description, color, Number(orderRows[0].next_order)],
      );
      const projectId = Number(result.insertId);
      if (imageId) {
        await connection.execute(
          'INSERT INTO project_images (project_id, image_id) VALUES (?, ?)',
          [projectId, imageId],
        );
      }
      await connection.commit();
      return projectId;
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  app.locals.projectSidebarData = async () => {
    const [rows] = await pool.query<ProjectSidebarRow[]>(
      'SELECT p.id, p.name, p.description, p.color, p.is_pinned, p.is_archived FROM projects p ' +
      'ORDER BY ' + PROJECT_DISPLAY_ORDER,
    );
    return sidebarGroups(rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      description: row.description || '',
      color: row.color,
      is_pinned: Boolean(Number(row.is_pinned)),
      is_archived: Boolean(Number(row.is_archived)),
    })));
  };

  app.get('/projects', (_req, res) => res.redirect('/'));
  app.get('/projects/images/:imageId/project-picker', async (req, res, next) => {
    const imageId = parseId(req.params.imageId);
    if (!imageId) return res.sendStatus(404);
    try {
      if (!await findImage(imageId)) return res.sendStatus(404);
      const markup = await inspectorProjectPickerMarkup(req, imageId);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Vary', 'HX-Request');
      return res.status(200).type('html').send(markup);
    } catch (cause) {
      return next(cause);
    }
  });
  app.get('/projects/:projectId', (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    if (!projectId) return res.sendStatus(404);
    return renderProjectPage(req, res, next, projectId);
  });

  app.post('/projects', requireCsrf, async (req, res, next) => {
    const fromInspector = req.body.from_inspector === 'true';
    const fromProjectPicker = req.body.from_project_picker === 'true';
    const formName = typeof req.body.name === 'string' ? req.body.name : '';
    const nameResult = validateName(req.body.name);
    const descriptionResult = validateDescription(req.body.description);
    const color = submittedColor(req.body);
    const rawImageId = String(req.body.image_id || '').trim();
    const currentUrl = new URL(req.get('HX-Current-URL') || '/', 'http://127.0.0.1');
    const currentProjectMatch = currentUrl.pathname.match(/^\/projects\/([0-9]+)\/?$/);
    const currentProjectId = currentProjectMatch ? parseId(currentProjectMatch[1]) : null;
    const imageId = rawImageId ? parseId(rawImageId) : null;
    let error = nameResult.error || descriptionResult.error || (!color ? 'Choose a valid project color.' : '') ||
      (rawImageId && !imageId ? 'The selected image is no longer available.' : '');
    try {
      if (!error && imageId && !await findImage(imageId)) error = 'The selected image is no longer available in the library.';
      if (error) {
        if (fromInspector || fromProjectPicker) return renderInspectorResult(res, req, null, error, true);
        return renderProjectPage(req, res, next, currentProjectId, {
          createError: error,
          createName: formName,
          createDescription: typeof req.body.description === 'string' ? req.body.description : '',
          createColor: color || DEFAULT_COLOR,
        });
      }
      const projectId = await createProject(nameResult.value!, descriptionResult.value!, color!, imageId);
      if (fromProjectPicker && imageId) {
        return renderInspectorPickerCreateResult(res, req, imageId, projectId);
      }
      if (fromInspector) {
        return renderInspectorResult(res, req, projectId, 'Project created and image added.', false, true);
      }
      if (!isHtmx(req)) return res.redirect('/projects/' + projectId);
      return renderProjectPage(req, res, next, projectId, { pushUrl: '/projects/' + projectId, message: 'Project created.' });
    } catch (cause) {
      if (cause.code === 'ER_DUP_ENTRY') {
        const message = 'A project with that name already exists.';
        if (fromInspector || fromProjectPicker) return renderInspectorResult(res, req, null, message, true);
        return renderProjectPage(req, res, next, currentProjectId, {
          createError: message,
          createName: formName,
          createDescription: typeof req.body.description === 'string' ? req.body.description : '',
          createColor: color || DEFAULT_COLOR,
        });
      }
      return next(cause);
    }
  });

  app.post('/projects/add-image', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.body.project_id);
    const imageId = parseId(req.body.image_id);
    const fromInspector = req.body.from_inspector === 'true';
    const fromProjectPicker = req.body.from_project_picker === 'true';
    try {
      if (!projectId || !imageId) {
        const message = 'Choose a project and an available library image.';
        if (fromProjectPicker) {
          if (!imageId) return res.sendStatus(400);
          return renderInspectorPickerSwap(res, req, imageId, message, true);
        }
        if (fromInspector) return renderInspectorResult(res, req, null, message, true);
        return res.sendStatus(400);
      }
      const [projectRows, image] = await Promise.all([projectExists(projectId), findImage(imageId)]);
      if (!projectRows || !image || projectRows.is_archived) {
        const message = !projectRows ? 'That project could not be found.' :
          (!image ? 'That image is no longer available in the library.' : 'Unarchive this project before adding images.');
        if (fromProjectPicker && imageId) return renderInspectorPickerSwap(res, req, imageId, message, true);
        if (fromInspector) return renderInspectorResult(res, req, projectRows?.id || null, message, true);
        return res.sendStatus(404);
      }
      const [result] = await pool.execute<ResultSetHeader>(
        'INSERT IGNORE INTO project_images (project_id, image_id, sort_order) ' +
        'SELECT ?, ?, COALESCE(MIN(sort_order), 1) - 1 FROM project_images WHERE project_id = ?',
        [projectId, imageId, projectId],
      );
      const message = result.affectedRows ? 'Added to ' + projectRows.name + '.' : 'This image is already in ' + projectRows.name + '.';
      if (fromProjectPicker) return renderInspectorPickerSwap(res, req, imageId, '', false, true, result.affectedRows ? projectId : null);
      if (fromInspector) return renderInspectorResult(res, req, projectId, message);
      if (!isHtmx(req)) return res.redirect('/projects/' + projectId);
      return renderProjectPage(req, res, next, projectId, { message });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/projects/:projectId/update', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    const nameResult = validateName(req.body.name);
    const descriptionResult = validateDescription(req.body.description);
    const color = submittedColor(req.body);
    if (!projectId) return res.sendStatus(404);
    if (nameResult.error || descriptionResult.error || !color) {
      return renderProjectPage(req, res, next, projectId, {
        error: nameResult.error || descriptionResult.error || 'Choose a valid project color.',
        editName: typeof req.body.name === 'string' ? req.body.name : '',
        editDescription: typeof req.body.description === 'string' ? req.body.description : '',
        editColor: color || DEFAULT_COLOR,
      });
    }
    try {
      if (!await projectExists(projectId)) return res.sendStatus(404);
      await pool.execute(
        'UPDATE projects SET name = ?, description = ?, color = ? WHERE id = ?',
        [nameResult.value!, descriptionResult.value!, color!, projectId],
      );
      return renderProjectPage(req, res, next, projectId, { message: 'Project details saved.' });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        return renderProjectPage(req, res, next, projectId, {
          error: 'A project with that name already exists.',
          editName: typeof req.body.name === 'string' ? req.body.name : '',
          editDescription: typeof req.body.description === 'string' ? req.body.description : '',
          editColor: color || DEFAULT_COLOR,
        });
      }
      return next(error);
    }
  });

  app.post('/projects/:projectId/color', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    const color = submittedColor(req.body);
    if (!projectId || !color) return res.status(400).send('Choose a valid project color.');
    try {
      const [result] = await pool.execute<ResultSetHeader>('UPDATE projects SET color = ? WHERE id = ?', [color, projectId]);
      if (!result.affectedRows && !await projectExists(projectId)) return res.sendStatus(404);
      return renderSidebarMutation(req, res, next, { message: 'Project color updated.' });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/projects/:projectId/pin', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    if (!projectId) return res.sendStatus(404);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      // Serialize pin changes so concurrent requests cannot allocate the same
      // final position in the active Pinned group.
      const [projects] = await connection.query<ProjectPinStateRow[]>(
        'SELECT id, is_pinned, is_archived, sort_order FROM projects ORDER BY id FOR UPDATE',
      );
      const project = projects.find((row) => Number(row.id) === projectId);
      if (!project || Number(project.is_archived) === 1) {
        await connection.rollback();
        return res.sendStatus(404);
      }

      if (Number(project.is_pinned) === 1) {
        await connection.execute<ResultSetHeader>(
          'UPDATE projects SET is_pinned = 0 WHERE id = ? AND is_archived = 0',
          [projectId],
        );
      } else {
        const lastPinnedSortOrder = projects.reduce((maximum, row) => {
          if (Number(row.is_archived) === 0 && Number(row.is_pinned) === 1) {
            return Math.max(maximum, Number(row.sort_order));
          }
          return maximum;
        }, -1);
        await connection.execute<ResultSetHeader>(
          'UPDATE projects SET is_pinned = 1, sort_order = ? WHERE id = ? AND is_archived = 0',
          [lastPinnedSortOrder + 1, projectId],
        );
      }

      await connection.commit();
      return renderSidebarMutation(req, res, next, { message: 'Project pin updated.' });
    } catch (error) {
      await connection.rollback().catch(() => {});
      return next(error);
    } finally {
      connection.release();
    }
  });

  app.post('/projects/:projectId/archive', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    if (!projectId) return res.sendStatus(404);
    try {
      const [result] = await pool.execute<ResultSetHeader>('UPDATE projects SET is_archived = 1 WHERE id = ? AND is_archived = 0', [projectId]);
      if (!result.affectedRows) return res.sendStatus(404);
      return renderSidebarMutation(req, res, next, { message: 'Project archived.' });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/projects/:projectId/unarchive', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    if (!projectId) return res.sendStatus(404);
    try {
      const [result] = await pool.execute<ResultSetHeader>('UPDATE projects SET is_archived = 0 WHERE id = ? AND is_archived = 1', [projectId]);
      if (!result.affectedRows) return res.sendStatus(404);
      return renderSidebarMutation(req, res, next, { message: 'Project restored.' });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/projects/:projectId/remove', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    if (!projectId) return res.sendStatus(404);
    try {
      const [result] = await pool.execute<ResultSetHeader>('DELETE FROM projects WHERE id = ?', [projectId]);
      if (!result.affectedRows) return res.sendStatus(404);
      if (isHtmx(req) && String(req.get('HX-Target') || '').replace(/^#/, '') === 'project-sidebar-list') {
        return renderSidebarMutation(req, res, next, {
          message: 'Project removed. Its library images and source folders were not changed.',
          removedProjectId: projectId,
        });
      }
      if (!isHtmx(req)) return res.redirect('/');
      const page = await pageData();
      const gallery = nunjucks.render('gallery.html', { page });
      const sidebar = renderSidebarList(await projectCards(), req, true);
      return res.set('HX-Replace-Url', '/').set('Vary', 'HX-Request').send(gallery + sidebar);
    } catch (error) {
      return next(error);
    }
  });

  app.post('/projects/:projectId/reorder-images', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    let imageIds;
    try {
      imageIds = typeof req.body.image_ids === 'string' ? JSON.parse(req.body.image_ids) : null;
    } catch (_) {
      imageIds = null;
    }
    if (!projectId || !Array.isArray(imageIds) || imageIds.length < 2 || imageIds.length > PAGE_SIZE ||
      imageIds.some((id) => !Number.isSafeInteger(id) || id < 1) || new Set(imageIds).size !== imageIds.length) {
      return res.status(400).json({ error: 'Choose a valid image order.' });
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [projects] = await connection.execute<ProjectArchiveStateRow[]>('SELECT is_archived FROM projects WHERE id = ? FOR UPDATE', [projectId]);
      if (!projects[0] || Number(projects[0].is_archived)) {
        await connection.rollback();
        return res.status(projects[0] ? 409 : 404).json({ error: 'This project is not available for reordering.' });
      }
      const [rows] = await connection.execute<ProjectImageOrderRow[]>(
        'SELECT pi.image_id, pi.sort_order, s.visible FROM project_images pi ' +
        'JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id ' +
        'WHERE pi.project_id = ? ORDER BY pi.sort_order, pi.added_at DESC, pi.image_id DESC FOR UPDATE',
        [projectId],
      );
      const selected = new Set(imageIds);
      const slots = rows.filter((row) => Number(row.visible) === 1 && selected.has(Number(row.image_id)));
      if (slots.length !== imageIds.length) {
        await connection.rollback();
        return res.status(409).json({ error: 'The moodboard changed. Refresh and try again.' });
      }
      for (let index = 0; index < slots.length; index++) {
        await connection.execute(
          'UPDATE project_images SET sort_order = ? WHERE project_id = ? AND image_id = ?',
          [Number(slots[index].sort_order), projectId, imageIds[index]],
        );
      }
      await connection.commit();
      return res.sendStatus(204);
    } catch (error) {
      await connection.rollback().catch(() => {});
      return next(error);
    } finally {
      connection.release();
    }
  });

  app.post('/projects/:projectId/images/:imageId/remove', requireCsrf, async (req, res, next) => {
    const projectId = parseId(req.params.projectId);
    const imageId = parseId(req.params.imageId);
    const fromProjectPicker = req.body.from_project_picker === 'true';
    if (!projectId || !imageId) return res.sendStatus(404);
    try {
      if (fromProjectPicker) {
        const [project, image] = await Promise.all([projectExists(projectId), findImage(imageId)]);
        if (!project || !image || project.is_archived) {
          const message = !project ? 'That project could not be found.' :
            (!image ? 'That image is no longer available in the library.' : 'Unarchive this project before changing its images.');
          return renderInspectorPickerSwap(res, req, imageId, message, true);
        }
        const [result] = await pool.execute<ResultSetHeader>(
          'DELETE FROM project_images WHERE project_id = ? AND image_id = ?',
          [projectId, imageId],
        );
        return renderInspectorPickerSwap(
          res, req, imageId, '', false, Boolean(result.affectedRows),
          result.affectedRows ? projectId : null,
        );
      }

      const [result] = await pool.execute<ResultSetHeader>(
        'DELETE FROM project_images WHERE project_id = ? AND image_id = ?',
        [projectId, imageId],
      );
      if (!result.affectedRows) return res.sendStatus(404);
      if (!isHtmx(req)) return res.redirect('/projects/' + projectId);
      return renderProjectPage(req, res, next, projectId, { message: 'Image removed from this project.' });
    } catch (error) {
      return next(error);
    }
  });
}

export { registerProjectRoutes, PROJECT_DISPLAY_ORDER, projectColorStylesheetRules };
