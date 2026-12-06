import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const server = fs.readFileSync(path.join(__dirname, '../server.ts'), 'utf8');

test('inspector navigation reuses the normalized page already loaded by its route', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  assert.ok(navigationStart >= 0);
  assert.ok(routeStart > navigationStart);

  const navigation = server.slice(navigationStart, routeStart);
  const route = server.slice(routeStart, server.indexOf('registerProjectRoutes(app', routeStart));

  assert.match(navigation, /async function imageNavigation\(\s*imageId: number,\s*page: GalleryPageData,/s);
  assert.doesNotMatch(navigation, /const page = await pageData\(/);
  assert.match(route, /const page = await pageData\(/);
  assert.match(route, /imageNavigation\(image\.id,\s*page,\s*projectId\)/);
});

test('inspector navigation still fetches an adjacent page only when crossing a page boundary', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  const navigation = server.slice(navigationStart, routeStart);

  assert.match(navigation, /if \(!previous && page\.offset > 0\) \{\s*const previousPage = await pageData\(/s);
  assert.match(navigation, /if \(!next && page\.has_more\) \{\s*const nextPage = await pageData\(/s);
});

test('project inspector navigation retains the existing manual project ordering', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  const navigation = server.slice(navigationStart, routeStart);

  assert.match(
    navigation,
    /WHERE pi\.project_id = \? AND s\.visible = 1 ORDER BY pi\.sort_order, pi\.added_at DESC, pi\.image_id DESC/,
  );
});
