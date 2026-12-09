import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const server = fs.readFileSync(path.join(__dirname, '../server.ts'), 'utf8');
const keyset = fs.readFileSync(path.join(__dirname, '../src/catalog/keyset-navigation.ts'), 'utf8');

test('inspector navigation reuses the normalized page already loaded by its route', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  assert.ok(navigationStart >= 0);
  assert.ok(routeStart > navigationStart);

  const navigation = server.slice(navigationStart, routeStart);
  const route = server.slice(routeStart, server.indexOf('registerProjectRoutes(app', routeStart));

  assert.match(navigation, /async function imageNavigation\(\s*imageId: number,\s*row: ImageRecordRow,\s*page: GalleryPageData,/s);
  assert.doesNotMatch(navigation, /const page = await pageData\(/);
  assert.match(route, /const page = await pageData\(/);
  assert.match(route, /imageNavigation\(image\.id,\s*row,\s*page,\s*projectId\)/);
});

test('inspector navigation still fetches an adjacent page only when crossing a page boundary', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  const navigation = server.slice(navigationStart, routeStart);

  assert.match(navigation, /if \(!previous && page\.offset > 0\) \{\s*const previousPage = await pageData\(/s);
  assert.match(navigation, /if \(!next && page\.has_more\) \{\s*const nextPage = await pageData\(/s);
});

test('out-of-page gallery navigation uses sorted keyset neighbours with a one-row limit', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  const navigation = server.slice(navigationStart, routeStart);
  const sortOrders = server.slice(server.indexOf('const SORT_ORDERS'), server.indexOf('const IS_PRODUCTION'));

  assert.match(navigation, /const targetSelect = .*AS search_rank/s);
  assert.match(navigation, /buildKeysetPredicate\(keys, movement\)/);
  assert.match(navigation, /ORDER BY ' \+ order \+ ' LIMIT 1/);
  assert.match(sortOrders, /name: .*i\.id ASC/);
  assert.match(sortOrders, /name_desc: .*i\.id ASC/);
  assert.match(sortOrders, /changed: .*i\.id ASC/);
  assert.match(sortOrders, /size: .*i\.id ASC/);
  assert.doesNotMatch(navigation, /const resultIds = rows\.map/);
  assert.match(keyset, /export function buildKeysetPredicate/);
  assert.match(keyset, /export function buildKeysetOrderBy/);
});

test('project inspector navigation uses keyset neighbours without materializing its full membership list', () => {
  const navigationStart = server.indexOf('async function imageNavigation(');
  const routeStart = server.indexOf("app.get('/images/:imageId'");
  const navigation = server.slice(navigationStart, routeStart);

  assert.match(navigation, /SELECT pi\.image_id, pi\.sort_order, pi\.added_at FROM project_images/);
  assert.match(navigation, /projectKeys: KeysetColumn\[\]/);
  assert.match(navigation, /buildKeysetPredicate\(projectKeys, movement\)/);
  assert.match(navigation, /'WHERE pi\\.project_id = \\? AND s\\.visible = 1 AND \\(' \\+ predicate\\.sql \\+ '\\) '/);
  assert.doesNotMatch(navigation, /const ids = projectRows\.map/);
});
