import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapSourcePath, normalizeSourcePathMappings } from '../scripts/source-path-mapping.ts';

test('maps a Windows source root and its nested folders to a Docker library path', () => {
  const mappings = normalizeSourcePathMappings([
    { from: String.raw`D:\D Drive`, to: '/library' },
  ]);

  assert.equal(
    mapSourcePath(String.raw`D:\D Drive\Projects\Brand References`, mappings),
    '/library/Projects/Brand References',
  );
  assert.equal(mapSourcePath(String.raw`D:\D Drive`, mappings), '/library');
});

test('matches Windows source paths case-insensitively', () => {
  const mappings = normalizeSourcePathMappings([
    { from: String.raw`D:\D Drive`, to: '/library' },
  ]);

  assert.equal(
    mapSourcePath(String.raw`d:\d drive\Projects\Brand References`, mappings),
    '/library/Projects/Brand References',
  );
});

test('does not treat a sibling Windows folder as a child of the mapped root', () => {
  const mappings = normalizeSourcePathMappings([
    { from: String.raw`D:\D Drive`, to: '/library' },
  ]);

  assert.equal(mapSourcePath(String.raw`D:\D Drive Backup`, mappings), null);
});

test('uses the most specific mapping when source roots overlap', () => {
  const mappings = normalizeSourcePathMappings([
    { from: String.raw`D:\D Drive`, to: '/library' },
    { from: String.raw`D:\D Drive\Archive`, to: '/library/archive' },
  ]);

  assert.equal(
    mapSourcePath(String.raw`D:\D Drive\Archive\2024`, mappings),
    '/library/archive/2024',
  );
});

test('maps POSIX source paths without treating similarly prefixed siblings as children', () => {
  const mappings = normalizeSourcePathMappings([
    { from: '/mnt/design-library', to: '/library' },
  ]);

  assert.equal(mapSourcePath('/mnt/design-library/Projects/Brand', mappings), '/library/Projects/Brand');
  assert.equal(mapSourcePath('/mnt/design-library-old', mappings), null);
});

test('rejects relative mapping roots and non-POSIX Docker destinations', () => {
  assert.throws(
    () => normalizeSourcePathMappings([{ from: 'relative\\D Drive', to: '/library' }]),
    /absolute/i,
  );
  assert.throws(
    () => normalizeSourcePathMappings([{ from: String.raw`D:\D Drive`, to: 'D:\\D Drive' }]),
    /absolute POSIX/i,
  );
});
