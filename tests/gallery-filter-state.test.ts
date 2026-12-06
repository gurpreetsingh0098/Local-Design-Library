import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendGalleryFilterParams,
  cleanGalleryLocation,
  galleryFilterParamsFromFormData,
} from '../client/gallery-filter-state.ts';

function formData(entries: Array<[string, string]>): FormData {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

test('collects applied filters only, preserving repeated values and their order', () => {
  const params = galleryFilterParamsFromFormData(formData([
    ['orientation', 'landscape'],
    ['format', 'PNG'],
    ['format', 'WEBP'],
    ['color', '#FF8800'],
    ['q', 'logo'],
    ['category', 'Icons'],
    ['sort', 'changed'],
    ['orientation', ''],
    ['unknown', 'ignored'],
  ]));

  assert.deepEqual([...params.entries()], [
    ['orientation', 'landscape'],
    ['format', 'PNG'],
    ['format', 'WEBP'],
    ['color', '#FF8800'],
  ]);
});

test('category navigation adds applied filters without replacing destination context', () => {
  const target = new URLSearchParams('category=Illustrations&q=logo&sort=changed');
  const filters = galleryFilterParamsFromFormData(formData([
    ['format', 'PNG'],
    ['format', 'SVG'],
    ['source_id', '2'],
  ]));

  appendGalleryFilterParams(target, filters);

  assert.deepEqual([...target.entries()], [
    ['category', 'Illustrations'],
    ['q', 'logo'],
    ['sort', 'changed'],
    ['format', 'PNG'],
    ['format', 'SVG'],
    ['source_id', '2'],
  ]);
});

test('canonical gallery location removes filter state but preserves search, category, sorting and hash', () => {
  const location = new URL(
    'https://folio.example/gallery?q=logo&category=Icons&sort=changed&format=PNG&format=SVG&orientation=landscape#results',
  );

  assert.equal(
    cleanGalleryLocation(location),
    '/gallery?q=logo&category=Icons&sort=changed#results',
  );
});

test('missing filter form produces an empty state', () => {
  assert.deepEqual([...galleryFilterParamsFromFormData(null).entries()], []);
});
