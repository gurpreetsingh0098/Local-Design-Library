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
    options: { categories: [], sources: [], projects: [], tags: [] },
    form_error: '',
    form_name: '',
    form_description: '',
    missing_source_id: false,
    missing_project_id: false,
    missing_tag_id: false,
    csrf_token: 'test-token',
  });

  assert.match(html, /Create smart collection/);
  assert.match(html, /Filename or folder contains/);
  assert.match(html, /Create collection/);
  assert.match(html, /Minimum rating/);
  assert.match(html, /Colour label/);
  assert.match(html, /name="favorites_only"/);
});

test('renders unavailable saved source and project rules without clearing them', () => {
  const filters = { ...emptyFilters(), source_id: 91, project_id: 74 };
  const html = templates.render('smart-collection-form.html', {
    collection: { id: 1, name: 'Existing view', description: '' },
    filters,
    options: { categories: [], sources: [], projects: [], tags: [] },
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

test('renders an unavailable saved tag without clearing it', () => {
  const filters = { ...emptyFilters(), tag_id: 55 };
  const html = templates.render('smart-collection-form.html', {
    collection: { id: 2, name: 'Tagged view', description: '' },
    filters,
    options: { categories: [], sources: [], projects: [], tags: [] },
    form_error: '',
    form_name: 'Tagged view',
    form_description: '',
    missing_source_id: false,
    missing_project_id: false,
    missing_tag_id: true,
    csrf_token: 'test-token',
  });
  assert.match(html, /Unavailable tag \(55\)/);
});

test('renders image bulk actions with the supported review controls', () => {
  const html = templates.render('image-bulk-toolbar.html');
  assert.match(html, /data-apply-image-bulk/);
  assert.match(html, /Add tag/);
  assert.match(html, /Remove tag/);
});

test('renders image gallery selection and review metadata', () => {
  const html = templates.render('gallery_items.html', {
    page: { images: [{
      id: 7,
      rating: 3,
      color_label: 'blue',
      tags: [{ id: 1, name: 'Hero' }],
      file_name: 'hero.png',
      category: 'Web',
      extension: 'PNG',
      width: 1600,
      height: 900,
      thumbnail_url: '/thumbnails/7',
      detail_url: '/images/7',
    }] },
  });
  assert.match(html, /data-image-select/);
  assert.match(html, /data-image-favorite/);
  assert.match(html, /3 out of 5 stars/);
  assert.match(html, /Hero/);
  assert.match(html, /image-label-dot--blue/);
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


test('renders the Favorites empty state when the saved list has no images', () => {
  const html = templates.render('gallery.html', {
    page: {
      favorite_view: true,
      heading: 'Favorites',
      subheading: 'Your saved design references.',
      total: 0,
      q: '',
      category: '',
      sort: 'name',
      filters_active: false,
      refresh_href: '/favorites',
      indexing: false,
      index_error: '',
      index_warning: '',
      source_count: 1,
      visible_source_count: 1,
      source_available: true,
      categories: [],
      images: [],
      has_more: false,
    },
  });

  assert.match(html, /No favorites yet/);
  assert.match(html, /Tap the heart/);
  assert.match(html, /Browse the library/);
});
