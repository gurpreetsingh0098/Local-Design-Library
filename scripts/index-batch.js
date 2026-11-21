require('dotenv').config();
const { pool, initializeDatabase } = require('../database');
const { runOneBatch } = require('../scanner');

(async () => {
  try {
    await initializeDatabase();
    const result = await runOneBatch();
    console.log(result.more ? 'More images are queued for the next scheduled run.' : 'Image indexing is up to date.');
  } catch (error) {
    console.error('Index batch failed:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
})();
