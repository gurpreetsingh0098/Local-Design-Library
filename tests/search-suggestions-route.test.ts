import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import express from 'express';
import { test } from 'node:test';
import {
  createSearchSuggestionsRouter,
  relativeFolderHint,
} from '../src/http/routes/search-suggestions.ts';

test('derives only a safe relative folder hint from an indexed relative path', () => {
  assert.equal(relativeFolderHint('brand/marks/logo.svg', 'logo.svg'), 'brand/marks');
  assert.equal(relativeFolderHint('logo.svg', 'logo.svg'), '');
  assert.equal(relativeFolderHint('brand\\marks\\logo.svg', 'logo.svg'), 'brand/marks');
  assert.equal(relativeFolderHint('/private/brand/logo.svg', 'logo.svg'), '');
  assert.equal(relativeFolderHint('C:\\private\\logo.svg', 'logo.svg'), '');
  assert.equal(relativeFolderHint('../private/logo.svg', 'logo.svg'), '');
  assert.equal(relativeFolderHint('brand/../private/logo.svg', 'logo.svg'), '');
  assert.equal(relativeFolderHint('brand/other.svg', 'logo.svg'), '');
  assert.equal(relativeFolderHint('brand/marks/logo.svg', '../logo.svg'), '');
  assert.equal(relativeFolderHint('brand/marks/logo.svg', 'folder/logo.svg'), '');
  assert.equal(relativeFolderHint('brand/\u0000/logo.svg', 'logo.svg'), '');
});

test('serves bounded filename-only suggestions after the authentication boundary', async () => {
  const lookups: string[] = [];
  const app = express();
  app.use((req, res, next) => {
    if (req.header('x-folio-test-authenticated') !== 'yes') {
      res.status(401).json({ error: 'Sign in to use the library.' });
      return;
    }
    next();
  });
  app.use(createSearchSuggestionsRouter(async (query) => {
    lookups.push(query);
    return Array.from({ length: 8 }, (_, index) => ({
      file_name: 'logo-' + index + '.svg',
      relative_path: 'brand/marks/logo-' + index + '.svg',
      id: index + 1,
      source_path: '/private/library',
    })) as Array<{ file_name: string; relative_path: string }>;
  }));
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  try {
    const root = 'http://127.0.0.1:' + address.port;

    const anonymous = await fetch(root + '/search/suggestions?q=logo');
    assert.equal(anonymous.status, 401);
    assert.equal(lookups.length, 0);

    const response = await fetch(root + '/search/suggestions?q=' + encodeURIComponent(' logo '), {
      headers: { 'x-folio-test-authenticated': 'yes' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const payload = await response.json() as {
      suggestions: Array<Record<string, unknown>>;
    };
    assert.equal(payload.suggestions.length, 6);
    assert.deepEqual(payload.suggestions[0], {
      fileName: 'logo-0.svg',
      relativeFolder: 'brand/marks',
    });
    assert.deepEqual(Object.keys(payload.suggestions[0] ?? {}).sort(), ['fileName', 'relativeFolder']);
    assert.equal(JSON.stringify(payload).includes('/private/library'), false);
    assert.deepEqual(lookups, ['logo']);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test('returns safe no-store validation errors without querying the index', async () => {
  let lookups = 0;
  const app = express();
  app.use(createSearchSuggestionsRouter(async () => {
    lookups += 1;
    return [];
  }));
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  try {
    const root = 'http://127.0.0.1:' + address.port;
    for (const query of ['', 'a', '___', 'x'.repeat(161)]) {
      const response = await fetch(root + '/search/suggestions?q=' + encodeURIComponent(query));
      assert.equal(response.status, 400);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.match((await response.json() as { error: string }).error, /at least two/);
    }
    assert.equal(lookups, 0);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
