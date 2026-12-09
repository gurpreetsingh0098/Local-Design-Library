import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { buildImageSearch } from '../../src/catalog/search.ts';

export async function verifyInspectorKeysetNavigation(
  baseUrl: string,
  pool: Pool,
  sourcePath: string,
  projectId: string,
): Promise<void> {
  const [sourceRows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
    'SELECT id FROM sources WHERE path = ? AND visible = 1',
    [sourcePath],
  );
  assert.equal(sourceRows.length, 1, 'the keyset fixture uses the visible runtime source');
  const sourceId = Number(sourceRows[0].id);

  const insertFixtures = async (
    rows: Array<{ relativePath: string; fileName: string; sizeBytes: string; modifiedNs: string }>,
  ): Promise<void> => {
    const placeholders = rows.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const values = rows.flatMap((fixture) => [
      sourceId,
      fixture.relativePath,
      createHash('sha256').update(fixture.relativePath).digest('hex'),
      fixture.fileName,
      'Keyset fixture',
      'png',
      fixture.sizeBytes,
      fixture.modifiedNs,
      randomUUID(),
      32,
      24,
      'image/png',
      'pending',
    ]);
    await pool.execute(
      'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height, mime_type, preview_status) VALUES ' +
      placeholders,
      values,
    );
  };

  const galleryFixtures = Array.from({ length: 86 }, (_unused, index) => ({
    relativePath: `keyset-gallery/${String(index).padStart(3, '0')}.png`,
    fileName: `gallery-fixture-${String(index).padStart(3, '0')}.png`,
    sizeBytes: String(100_000 + index),
    modifiedNs: String(1_700_000_000_000_000_000n + BigInt(index)),
  }));
  await insertFixtures(galleryFixtures);

  const orderBySort = {
    name: 'i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
    name_desc: 'i.file_name COLLATE utf8mb4_unicode_ci DESC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
    changed: 'i.modified_ns DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
    size: 'i.size_bytes DESC, i.file_name COLLATE utf8mb4_unicode_ci ASC, i.relative_path COLLATE utf8mb4_unicode_ci ASC, i.id ASC',
  } as const;

  const readNavigation = async (url: string): Promise<{ previous: string; next: string }> => {
    const response = await fetch(url);
    assert.equal(response.status, 200, 'the image inspector accepts a target outside the requested gallery page');
    const html = await response.text();
    const readId = (direction: 'previous' | 'next'): string => {
      const anchor = html.match(new RegExp(`<a\\b(?=[^>]*data-inspector-nav="${direction}")[^>]*>`, 's'))?.[0];
      const href = anchor?.match(/\bhref="([^"]+)"/)?.[1];
      assert.ok(href, `the inspector renders a ${direction} neighbor`);
      const id = new URL(href, baseUrl).pathname.match(/\/images\/(\d+)$/)?.[1];
      assert.ok(id, `the ${direction} neighbor links to an image`);
      return id;
    };
    return { previous: readId('previous'), next: readId('next') };
  };

  for (const sort of ['name', 'name_desc', 'changed', 'size'] as const) {
    const [orderedRows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
      'SELECT i.id FROM images i JOIN sources s ON s.id = i.source_id ' +
      'WHERE i.source_id = ? AND s.visible = 1 ORDER BY ' + orderBySort[sort],
      [sourceId],
    );
    assert.ok(orderedRows.length >= 86);
    const targetIndex = 82;
    const targetId = orderedRows[targetIndex].id;
    const neighbors = await readNavigation(`${baseUrl}/images/${targetId}?page=1&sort=${sort}`);
    assert.equal(neighbors.previous, orderedRows[targetIndex - 1].id, `${sort} predecessor follows the selected sort order`);
    assert.equal(neighbors.next, orderedRows[targetIndex + 1].id, `${sort} successor follows the selected sort order`);
  }

  const searchFixtures = [
    ...Array.from({ length: 82 }, (_unused, index) => ({
      relativePath: `keyset-search/exact/${String(index).padStart(3, '0')}.png`,
      fileName: 'needle',
      sizeBytes: String(200_000 + index),
      modifiedNs: String(1_710_000_000_000_000_000n + BigInt(index)),
    })),
    ...Array.from({ length: 4 }, (_unused, index) => ({
      relativePath: `keyset-search/prefix/${String(index).padStart(3, '0')}.png`,
      fileName: `needle-addon-${String(index).padStart(2, '0')}.png`,
      sizeBytes: String(300_000 + index),
      modifiedNs: String(1_720_000_000_000_000_000n + BigInt(index)),
    })),
  ];
  await insertFixtures(searchFixtures);

  const search = buildImageSearch('needle');
  assert.ok(search);
  const [rankedRows] = await pool.execute<Array<RowDataPacket & { id: string; search_rank: number }>>(
    'SELECT i.id, ' + search.orderBy + ' AS search_rank FROM images i JOIN sources s ON s.id = i.source_id ' +
    'WHERE i.source_id = ? AND s.visible = 1 AND ' + search.condition +
    ' ORDER BY search_rank ASC, ' + orderBySort.name,
    [...search.orderValues, sourceId, ...search.whereValues],
  );
  assert.equal(Number(rankedRows[81].search_rank), 0);
  assert.equal(Number(rankedRows[82].search_rank), 4);
  const searchTargetId = rankedRows[82].id;
  const searchNeighbors = await readNavigation(`${baseUrl}/images/${searchTargetId}?page=1&q=needle`);
  assert.equal(searchNeighbors.previous, rankedRows[81].id, 'fuzzy search navigation crosses the exact-to-prefix rank boundary');
  assert.equal(searchNeighbors.next, rankedRows[83].id, 'fuzzy search navigation stays within the matching rank and filename order');

  const [projectFixtureRows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
    "SELECT id FROM images WHERE source_id = ? AND relative_path LIKE 'keyset-gallery/%' ORDER BY relative_path ASC LIMIT 5",
    [sourceId],
  );
  assert.equal(projectFixtureRows.length, 5);
  const projectTimestamps = '2026-12-08 12:00:00';
  const projectSortOrders = [0, 1, 1, 1, 2];
  const projectPlaceholders = projectFixtureRows.map(() => '(?, ?, ?, ?)').join(', ');
  const projectValues = projectFixtureRows.flatMap((fixture, index) => [
    Number(projectId),
    fixture.id,
    projectSortOrders[index],
    projectTimestamps,
  ]);
  await pool.execute(
    'INSERT INTO project_images (project_id, image_id, sort_order, added_at) VALUES ' + projectPlaceholders,
    projectValues,
  );
  const [orderedProjectRows] = await pool.execute<Array<RowDataPacket & { image_id: string }>>(
    'SELECT pi.image_id FROM project_images pi JOIN images i ON i.id = pi.image_id JOIN sources s ON s.id = i.source_id ' +
    'WHERE pi.project_id = ? AND s.visible = 1 ORDER BY pi.sort_order ASC, pi.added_at DESC, pi.image_id DESC',
    [Number(projectId)],
  );
  const projectTargetIndex = orderedProjectRows.findIndex((row) => row.image_id === projectFixtureRows[2].id);
  assert.ok(projectTargetIndex > 0 && projectTargetIndex < orderedProjectRows.length - 1,
    'the selected fixture is inside the three-member sort-order tie group');
  const projectTarget = orderedProjectRows[projectTargetIndex];
  const projectNeighbors = await readNavigation(
    `${baseUrl}/images/${projectTarget.image_id}?page=1&project_id=${projectId}`,
  );
  assert.equal(projectNeighbors.previous, orderedProjectRows[projectTargetIndex - 1].image_id, 'project predecessor retains manual order and descending image-id tie break');
  assert.equal(projectNeighbors.next, orderedProjectRows[projectTargetIndex + 1].image_id, 'project successor retains manual order and descending image-id tie break');

  // Keep this DB-backed fixture isolated from later gallery screenshots and smoke checks.
  // Cascades remove project membership and visual-analysis rows; palette rows have no FK.
  await pool.execute(
    "DELETE FROM image_palette_colors WHERE image_id IN (SELECT id FROM images WHERE source_id = ? AND (relative_path LIKE 'keyset-gallery/%' OR relative_path LIKE 'keyset-search/%'))",
    [sourceId],
  );
  await pool.execute(
    "DELETE FROM images WHERE source_id = ? AND (relative_path LIKE 'keyset-gallery/%' OR relative_path LIKE 'keyset-search/%')",
    [sourceId],
  );
}
