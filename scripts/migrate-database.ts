import { pool } from '../src/database/database.ts';
import { runDatabaseMigrations } from '../src/database/migrations.ts';

try {
  const summary = await runDatabaseMigrations(pool);
  console.info(
    'Folio database schema is ready: ' +
    summary.applied + ' migration(s) applied, ' +
    summary.adopted + ' existing schema(s) adopted, ' +
    summary.skipped + ' migration(s) already applied.',
  );
} catch (error) {
  console.error(
    'Folio database migration failed:',
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => {});
}
