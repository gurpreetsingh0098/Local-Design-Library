import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { buildImageSuggestionQuery } from '../../src/catalog/search-suggestions.ts';

interface VisibleSourceRow extends RowDataPacket {
  id: number;
}

interface SearchSuggestionPayload {
  suggestions: Array<{
    fileName: string;
    relativeFolder: string;
  }>;
}

export async function verifySearchSuggestionsRuntime(baseUrl: string, pool: Pool): Promise<void> {
  const [sources] = await pool.execute<VisibleSourceRow[]>(
    'SELECT id FROM sources WHERE visible = 1 ORDER BY id LIMIT 1',
  );
  const sourceId = sources[0]?.id;
  assert.ok(sourceId, 'the runtime fixture has a visible image source');

  const scanId = randomUUID();
  const prefix = 'folio-search-suggestion-';
  const batchSize = 500;
  const insertColumns = [
    'source_id',
    'relative_path',
    'relative_path_hash',
    'file_name',
    'category',
    'extension',
    'size_bytes',
    'modified_ns',
    'scan_id',
  ].join(', ');
  const placeholders = '(' + Array.from({ length: 9 }, () => '?').join(', ') + ')';

  let hiddenSourceId: number | null = null;
  try {
    for (let batchStart = 0; batchStart < 10_000; batchStart += batchSize) {
      const values: Array<string | number> = [];
      const tupleList: string[] = [];
      for (
        let index = batchStart;
        index < Math.min(batchStart + batchSize, 10_000);
        index += 1
      ) {
        const fileName = prefix + String(index).padStart(5, '0') + '.svg';
        const relativePath = 'search-suggestion-benchmark/' + fileName;
        tupleList.push(placeholders);
        values.push(
          sourceId,
          relativePath,
          createHash('sha256').update(relativePath).digest('hex'),
          fileName,
          'search-suggestion-benchmark',
          'svg',
          128,
          '1700000000000000000',
          scanId,
        );
      }
      await pool.execute<ResultSetHeader>(
        'INSERT INTO images (' + insertColumns + ') VALUES ' + tupleList.join(', '),
        values,
      );
    }

    const hiddenPath = '/folio-search-suggestions-hidden-' + randomUUID();
    const hiddenHash = createHash('sha256').update(hiddenPath).digest('hex');
    const [hiddenInsert] = await pool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 0)',
      [hiddenPath, hiddenHash],
    );
    hiddenSourceId = hiddenInsert.insertId;
    const hiddenFileName = 'folio-hidden-suggestion-private.svg';
    const hiddenRelativePath = 'private/' + hiddenFileName;
    await pool.execute<ResultSetHeader>(
      'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        hiddenSourceId,
        hiddenRelativePath,
        createHash('sha256').update(hiddenRelativePath).digest('hex'),
        hiddenFileName,
        'hidden',
        'svg',
        128,
        '1700000000000000000',
        scanId,
      ],
    );

    const query = buildImageSuggestionQuery(prefix);
    assert.ok(query);
    const [planRows] = await pool.execute<RowDataPacket[]>(
      'ANALYZE FORMAT=JSON ' + query.sql,
      query.values,
    );
    assert.ok(planRows.length > 0, 'MariaDB returns an executed query plan');
    console.log('SEARCH_SUGGESTIONS_ANALYZE_FORMAT_JSON=' + JSON.stringify(planRows));

    const url = baseUrl + '/search/suggestions?q=' + encodeURIComponent(prefix);
    for (let index = 0; index < 3; index += 1) {
      const warmup = await fetch(url);
      assert.equal(warmup.status, 200);
      const payload = await warmup.json() as SearchSuggestionPayload;
      assert.equal(payload.suggestions.length, 6);
    }

    const samples: number[] = [];
    let firstPayload: SearchSuggestionPayload | null = null;
    for (let index = 0; index < 25; index += 1) {
      const startedAt = performance.now();
      const response = await fetch(url);
      const elapsed = performance.now() - startedAt;
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const payload = await response.json() as SearchSuggestionPayload;
      assert.equal(payload.suggestions.length, 6);
      if (index === 0) firstPayload = payload;
      samples.push(elapsed);
    }

    assert.deepEqual(firstPayload?.suggestions[0], {
      fileName: prefix + '00000.svg',
      relativeFolder: 'search-suggestion-benchmark',
    });
    samples.sort((left, right) => left - right);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1] ?? Number.POSITIVE_INFINITY;
    console.log('SEARCH_SUGGESTIONS_P95_MS=' + JSON.stringify({
      sampleCount: samples.length,
      p50: Number((samples[Math.floor(samples.length * 0.5)] ?? 0).toFixed(2)),
      p95: Number(p95.toFixed(2)),
      maximum: Number((samples.at(-1) ?? 0).toFixed(2)),
      targetMs: 150,
    }));
    assert.ok(p95 <= 150, '10k-image autocomplete server response p95 must be <= 150ms; measured ' + p95.toFixed(2) + 'ms');

    const hiddenResponse = await fetch(
      baseUrl + '/search/suggestions?q=' + encodeURIComponent('folio-hidden-suggestion-private'),
    );
    assert.equal(hiddenResponse.status, 200);
    const hiddenPayload = await hiddenResponse.json() as SearchSuggestionPayload;
    assert.deepEqual(hiddenPayload.suggestions, [], 'hidden source rows never appear in search suggestions');
  } finally {
    await pool.execute('DELETE FROM images WHERE scan_id = ?', [scanId]);
    if (hiddenSourceId !== null) {
      await pool.execute('DELETE FROM sources WHERE id = ?', [hiddenSourceId]);
    }
  }
}
