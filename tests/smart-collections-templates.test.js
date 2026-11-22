'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const nunjucks = require('nunjucks');
const { emptyFilters } = require('../smart-collections');

const templates = nunjucks.configure(path.join(__dirname, '..', 'views'), {
  autoescape: true,
  noCache: true,
});

test('renders the Smart Collection form with empty filter options', () => {
  const html = templates.render('smart-collection-form.html', {
    collection: null,
    filters: emptyFilters(),
    options: { categories: [], sources: [], projects: [] },
    form_error: '',
    form_name: '',
    form_description: '',
    missing_source_id: false,
    missing_project_id: false,
    csrf_token: 'test-token',
  });

  assert.match(html, /Create smart collection/);
  assert.match(html, /Filename or folder contains/);
  assert.match(html, /Create collection/);
});

test('renders unavailable saved source and project rules without clearing them', () => {
  const filters = { ...emptyFilters(), source_id: 91, project_id: 74 };
  const html = templates.render('smart-collection-form.html', {
    collection: { id: 1, name: 'Existing view', description: '' },
    filters,
    options: { categories: [], sources: [], projects: [] },
    form_error: '',
    form_name: 'Existing view',
    form_description: '',
    missing_source_id: true,
    missing_project_id: true,
    csrf_token: 'test-token',
  });

  assert.match(html, /Unavailable folder \(91\)/);
  assert.match(html, /Unavailable project \(74\)/);
});

test('renders a Smart Collection gallery and its empty state', () => {
  const html = templates.render('smart-collection.html', {
    collection: { id: 3, name: 'Wide PNGs', description: '' },
    page: { total: 0, images: [], has_more: false, next_href: '' },
    filter_summary: [],
    csrf_token: 'test-token',
  });

  assert.match(html, /Wide PNGs/);
  assert.match(html, /No images match these rules/);
  assert.match(html, /Edit rules/);
});

test('renders the Smart Collections sidebar list with the active item', () => {
  const html = templates.render('smart-collection-sidebar-list.html', {
    smart_collections_sidebar: [{ id: 5, name: 'Brand references' }],
    active_smart_collection_id: 5,
    csrf_token: 'test-token',
    sidebar_oob: false,
  });

  assert.match(html, /Brand references/);
  assert.match(html, /is-active/);
  assert.match(html, /aria-current="page"/);
});
