import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { createDatabaseBackup } from '../scripts/export-windows-catalog.ts';

test('exports a compressed MariaDB dump with matching checksum and metadata', async () => {
  const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-db-export-'));
  const sql = 'CREATE DATABASE `local_design_library`;\nCREATE TABLE `sources` (id INT);\n';

  try {
    const backup = await createDatabaseBackup({
      dumpExecutable: process.execPath,
      dumpArguments: ['-e', `process.stdout.write(${JSON.stringify(sql)})`],
      outputDirectory,
      databaseName: 'local_design_library',
      password: '',
    });

    assert.equal(gunzipSync(await fs.readFile(backup.archivePath)).toString('utf8'), sql);
    const archive = await fs.readFile(backup.archivePath);
    const expectedDigest = createHash('sha256').update(archive).digest('hex');
    assert.equal(await fs.readFile(backup.checksumPath, 'utf8'), expectedDigest + '\n');

    const metadata = await fs.readFile(backup.metadataPath, 'utf8');
    assert.match(metadata, /^format=1$/m);
    assert.match(metadata, /^database=local_design_library$/m);
    assert.match(metadata, /^created_at_utc=\d{4}-\d{2}-\d{2}T/m);
    assert.deepEqual((await fs.readdir(outputDirectory)).sort(), [
      path.basename(backup.archivePath),
      path.basename(backup.checksumPath),
      path.basename(backup.metadataPath),
    ].sort());
  } finally {
    await fs.rm(outputDirectory, { recursive: true, force: true });
  }
});

test('does not publish a backup or sidecars when the dump process fails', async () => {
  const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-db-export-failed-'));

  try {
    await assert.rejects(
      createDatabaseBackup({
        dumpExecutable: process.execPath,
        dumpArguments: ['-e', "process.stdout.write('partial dump'); process.exit(7)"],
        outputDirectory,
        databaseName: 'local_design_library',
        password: '',
      }),
      /exit code 7/,
    );
    assert.deepEqual(await fs.readdir(outputDirectory), []);
  } finally {
    await fs.rm(outputDirectory, { recursive: true, force: true });
  }
});
