import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { validateAuthenticatedPayload } from '../src/backups/backup-payload-verification.ts';

const requiredTools = ['age', 'age-keygen', 'gzip', 'tar'];
const toolsAvailable = requiredTools.every((tool) => (
  spawnSync(tool, ['--version'], { stdio: 'ignore', timeout: 5_000 }).status === 0
));
const integration = { skip: !toolsAvailable };

type PayloadFixture = {
  root: string;
  packagePath: string;
  identityFile: string;
  alternateIdentityFile: string;
};

function sqlDump(databaseName: string): string {
  return [
    '-- Host: 127.0.0.1    Database: ' + databaseName,
    'CREATE DATABASE `' + databaseName + '`;',
    'USE `' + databaseName + '`;',
    '',
  ].join('\n');
}

async function makePayloadFixture(
  payload: Buffer | string,
  options: { tamperCiphertext?: boolean } = {},
): Promise<PayloadFixture> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-backup-payload-test-'));
  const identityFile = path.join(root, 'identity.txt');
  const alternateIdentityFile = path.join(root, 'alternate-identity.txt');
  const payloadFile = path.join(root, 'payload.bin');
  const encryptedFile = path.join(root, 'payload.age');
  const packagePath = path.join(root, 'package.tar');

  try {
    await mkdir(path.join(root, 'package'), { recursive: true });
    execFileSync('age-keygen', ['-o', identityFile], { stdio: 'ignore', timeout: 10_000 });
    execFileSync('age-keygen', ['-o', alternateIdentityFile], { stdio: 'ignore', timeout: 10_000 });
    const recipient = execFileSync('age-keygen', ['-y', identityFile], {
      encoding: 'utf8',
      timeout: 10_000,
    }).trim();
    await writeFile(payloadFile, payload);
    execFileSync('age', ['-r', recipient, '-o', encryptedFile, payloadFile], {
      stdio: 'ignore',
      timeout: 10_000,
      env: { ...process.env },
    });
    const ciphertext = await readFile(encryptedFile);
    if (options.tamperCiphertext) {
      const lastByte = ciphertext.length - 1;
      ciphertext[lastByte] = (ciphertext[lastByte] ?? 0) ^ 0xff;
    }
    await writeFile(path.join(root, 'package', 'database.age'), ciphertext);
    execFileSync('tar', ['-cf', packagePath, '-C', path.join(root, 'package'), 'database.age'], {
      stdio: 'ignore',
      timeout: 10_000,
    });

    return { root, packagePath, identityFile, alternateIdentityFile };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

async function makeGzipPayload(payload: Buffer | string): Promise<Buffer> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-backup-gzip-test-'));
  const input = path.join(root, 'input.sql');
  try {
    await writeFile(input, payload);
    return execFileSync('gzip', ['-c', input], { timeout: 10_000 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('authenticated database payload accepts a gzip SQL dump for the configured database', integration, async (context) => {
  const fixture = await makePayloadFixture(await makeGzipPayload(sqlDump('folio')));
  context.after(() => rm(fixture.root, { recursive: true, force: true }));

  await validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.identityFile, 'folio');
});

test('authenticated database payload rejects ciphertext encrypted for a different identity', integration, async (context) => {
  const fixture = await makePayloadFixture(await makeGzipPayload(sqlDump('folio')));
  context.after(() => rm(fixture.root, { recursive: true, force: true }));

  await assert.rejects(
    validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.alternateIdentityFile, 'folio'),
  );
});

test('authenticated database payload rejects modified ciphertext with the matching private identity', integration, async (context) => {
  const fixture = await makePayloadFixture(
    await makeGzipPayload(sqlDump('folio')),
    { tamperCiphertext: true },
  );
  context.after(() => rm(fixture.root, { recursive: true, force: true }));

  await assert.rejects(
    validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.identityFile, 'folio'),
  );
});

test('authenticated database payload rejects corrupt gzip after successful age decryption', integration, async (context) => {
  const fixture = await makePayloadFixture(Buffer.from('not a gzip stream'));
  context.after(() => rm(fixture.root, { recursive: true, force: true }));

  await assert.rejects(
    validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.identityFile, 'folio'),
  );
});

test('authenticated database payload rejects a SQL dump for a different database identity', integration, async (context) => {
  const fixture = await makePayloadFixture(await makeGzipPayload(sqlDump('another_database')));
  context.after(() => rm(fixture.root, { recursive: true, force: true }));

  await assert.rejects(
    validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.identityFile, 'folio'),
  );
});
