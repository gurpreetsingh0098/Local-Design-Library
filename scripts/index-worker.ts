import { setTimeout as delay } from 'node:timers/promises';
import { pool } from '../src/database/database.ts';
import { runOneBatch } from '../src/catalog/scanner.ts';
import { runOneVisualAnalysisBatch } from '../src/catalog/visual-analysis.ts';

const IDLE_INTERVAL_MS = 2_000;
const ACTIVE_INTERVAL_MS = 200;
const INITIAL_RETRY_INTERVAL_MS = 1_000;
const MAX_RETRY_INTERVAL_MS = 30_000;

const shutdown = new AbortController();

function requestShutdown(signal: NodeJS.Signals): void {
  if (shutdown.signal.aborted) return;
  console.info(`Folio indexing worker received ${signal}; stopping after the current file operation.`);
  shutdown.abort();
}

process.once('SIGINT', () => requestShutdown('SIGINT'));
process.once('SIGTERM', () => requestShutdown('SIGTERM'));

async function pause(milliseconds: number): Promise<void> {
  try {
    await delay(milliseconds, undefined, { signal: shutdown.signal });
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'AbortError') throw error;
  }
}

async function runWorker(): Promise<void> {
  let consecutiveFailures = 0;
  console.info('Folio indexing worker started.');

  try {
    while (!shutdown.signal.aborted) {
      let worked = false;

      try {
        const scan = await runOneBatch({ shouldStop: () => shutdown.signal.aborted });
        if (shutdown.signal.aborted) break;

        const visualAnalysis = await runOneVisualAnalysisBatch({
          shouldStop: () => shutdown.signal.aborted,
        });
        worked = scan.worked || visualAnalysis.worked;

        if (consecutiveFailures > 0) {
          console.info('Folio indexing worker recovered its database connection.');
        }
        consecutiveFailures = 0;
      } catch (error) {
        consecutiveFailures += 1;
        const retryInterval = Math.min(
          MAX_RETRY_INTERVAL_MS,
          INITIAL_RETRY_INTERVAL_MS * 2 ** Math.min(consecutiveFailures - 1, 5),
        );
        console.error(
          `Folio indexing worker batch failed; retrying in ${retryInterval}ms:`,
          error instanceof Error ? error.message : String(error),
        );
        await pause(retryInterval);
        continue;
      }

      if (!shutdown.signal.aborted) {
        await pause(worked ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS);
      }
    }
  } finally {
    await pool.end();
    console.info('Folio indexing worker stopped.');
  }
}

runWorker().catch((error: unknown) => {
  console.error('Folio indexing worker could not continue:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
