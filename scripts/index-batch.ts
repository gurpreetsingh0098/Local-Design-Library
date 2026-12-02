import 'dotenv/config';
import { pool, initializeDatabase } from '../src/database/database.ts';
import { runOneBatch } from '../src/catalog/scanner.ts';
import { runOneVisualAnalysisBatch } from '../src/catalog/visual-analysis.ts';

(async () => {
  try {
    await initializeDatabase();
    const indexResult = await runOneBatch();
    const visualResult = await runOneVisualAnalysisBatch();
    const more = Boolean(indexResult.more || visualResult.more);
    const indexed = indexResult.worked ? 'Image indexing processed a batch.' : 'No image-indexing batch was available.';
    const analysed = visualResult.processed
      ? ' Visual analysis processed ' + visualResult.processed + ' image(s).'
      : ' No visual-analysis batch was available.';
    console.log(indexed + analysed + (more ? ' More background work is queued for the next scheduled run.' : ' Background processing is up to date.'));
  } catch (error) {
    console.error('Background batch failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
})();
