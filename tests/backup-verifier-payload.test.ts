import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { validateAuthenticatedComponentPayload, validateAuthenticatedPayload } from '../src/backups/backup-payload-verification.ts';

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
  options: { tamperCiphertext?: boolean; includeAlternateRecipient?: boolean } = {},
): Promise<PayloadFixture> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-backup-payload-test-'));
  const identityFile = path.join(root, 'identity.txt');
  const alternateIdentityFile = path.join(root, 'alternate-identity.txt');
  const payloadFile = path.join(root, 'payload.bin');
  const encryptedFile = path.join(root, 'payload.age');
  const recipientsFile = path.join(root, 'recipients.txt');
  const packagePath = path.join(root, 'package.tar');

  try {
    await mkdir(path.join(root, 'package'), { recursive: true });
    execFileSync('age-keygen', ['-o', identityFile], { stdio: 'ignore', timeout: 10_000 });
    execFileSync('age-keygen', ['-o', alternateIdentityFile], { stdio: 'ignore', timeout: 10_000 });
    const recipient = execFileSync('age-keygen', ['-y', identityFile], {
      encoding: 'utf8',
      timeout: 10_000,
    }).trim();
    const alternateRecipient = execFileSync('age-keygen', ['-y', alternateIdentityFile], {
      encoding: 'utf8',
      timeout: 10_000,
    }).trim();
    await writeFile(payloadFile, payload);
    if (options.includeAlternateRecipient) {
      await writeFile(recipientsFile, [recipient, alternateRecipient].join('\n') + '\n');
      execFileSync('age', ['-R', recipientsFile, '-o', encryptedFile, payloadFile], {
        stdio: 'ignore',
        timeout: 10_000,
        env: { ...process.env, AGE_PQC_REQUIRED: 'ALLOW_ONLY_DECRYPT' },
      });
    } else {
      execFileSync('age', ['-r', recipient, '-o', encryptedFile, payloadFile], {
        stdio: 'ignore',
        timeout: 10_000,
        env: { ...process.env },
      });
    }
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

test(
  'authenticated database payload accepts an overlap-recipient archive with both previous and replacement identities',
  integration,
  async (context) => {
    const fixture = await makePayloadFixture(
      await makeGzipPayload(sqlDump('folio')),
      { includeAlternateRecipient: true },
    );
    context.after(() => rm(fixture.root, { recursive: true, force: true }));

    const recipients = (await readFile(path.join(fixture.root, 'recipients.txt'), 'utf8'))
      .trim()
      .split(/\r?\n/);
    assert.equal(recipients.length, 2, 'the overlap recipient file must contain both keys');
    for (const recipient of recipients) {
      assert.match(recipient, /^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+$/);
    }

    await validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.identityFile, 'folio');
    await validateAuthenticatedPayload(fixture.packagePath, 'database.age', fixture.alternateIdentityFile, 'folio');
  },
);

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


type ComponentKind = 'runtime-config' | 'runtime-secrets' | 'caddy-data' | 'caddy-config';

async function makeComponentFixture(
  component: ComponentKind,
  files: Array<{ name: string; content: string; mode?: number }>,
  options: { trailingPaddingBytes?: number } = {},
): Promise<{ root: string; packagePath: string; identityFile: string; wrongIdentityFile: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-backup-component-test-'));
  const identityFile = path.join(root, 'identity.txt');
  const wrongIdentityFile = path.join(root, 'wrong-identity.txt');
  const sourceDirectory = path.join(root, 'source');
  const componentTar = path.join(root, 'component.tar');
  const encryptedFile = path.join(root, 'component.age');
  const packageDirectory = path.join(root, 'package');
  const packagePath = path.join(root, 'package.tar');

  try {
    await mkdir(sourceDirectory, { recursive: true });
    await mkdir(packageDirectory, { recursive: true });
    execFileSync('age-keygen', ['-o', identityFile], { stdio: 'ignore', timeout: 10_000 });
    execFileSync('age-keygen', ['-o', wrongIdentityFile], { stdio: 'ignore', timeout: 10_000 });
    const recipient = execFileSync('age-keygen', ['-y', identityFile], { encoding: 'utf8', timeout: 10_000 }).trim();

    for (const file of files) {
      const destination = path.join(sourceDirectory, ...file.name.split('/'));
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, file.content, { mode: file.mode ?? 0o600 });
    }

    const caddyOwnership = component === 'caddy-data' || component === 'caddy-config'
      ? ['--owner=10001', '--group=10001']
      : [];
    const tarEntries = component === 'runtime-config' && files.some((file) => file.name.startsWith('caddy/'))
      ? [...new Set([...files.map((file) => file.name.split('/')[0] === 'caddy' ? 'caddy' : file.name)])]
      : files.map((file) => file.name);
    const created = spawnSync('tar', [
      '--create', '--file', componentTar, '--directory', sourceDirectory,
      '--numeric-owner', '--acls', '--xattrs', '--xattrs-include=*', '--format=posix',
      ...caddyOwnership, ...tarEntries,
    ], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(created.status, 0, created.stderr || created.stdout);

    if (options.trailingPaddingBytes !== undefined) {
      assert.ok(
        Number.isSafeInteger(options.trailingPaddingBytes)
          && options.trailingPaddingBytes >= 0
          && options.trailingPaddingBytes <= 4 * 1024 * 1024,
        'the component fixture padding must stay within its small test-only bound',
      );
      await appendFile(componentTar, Buffer.alloc(options.trailingPaddingBytes));
    }

    execFileSync('age', ['-r', recipient, '-o', encryptedFile, componentTar], {
      stdio: 'ignore',
      timeout: 10_000,
      env: { ...process.env },
    });
    const member = 'components/' + component + '/component.age';
    const memberPath = path.join(packageDirectory, ...member.split('/'));
    await mkdir(path.dirname(memberPath), { recursive: true });
    await writeFile(memberPath, await readFile(encryptedFile));
    const packaged = spawnSync('tar', ['--create', '--file', packagePath, '--directory', packageDirectory, member], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(packaged.status, 0, packaged.stderr || packaged.stdout);
    return { root, packagePath, identityFile, wrongIdentityFile };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

test('authenticated component payload accepts the complete runtime configuration and secret inventories', integration, async (context) => {
  const runtimeConfig = await makeComponentFixture('runtime-config', [
    { name: '.env', content: 'FOLIO_PORT=5057' },
    { name: 'compose.yaml', content: 'services: {}' },
    { name: 'compose.recovery.yaml', content: 'services: {}' },
    { name: 'caddy/Caddyfile', content: ':5057' },
    { name: 'caddy/entrypoint.sh', content: '#!/bin/sh' },
  ]);
  context.after(() => rm(runtimeConfig.root, { recursive: true, force: true }));
  await validateAuthenticatedComponentPayload(
    runtimeConfig.packagePath,
    'components/runtime-config/component.age',
    runtimeConfig.identityFile,
    'runtime-config',
  );

  const runtimeSecrets = await makeComponentFixture('runtime-secrets', [
    'db_password', 'db_worker_password', 'db_migrator_password',
    'db_root_password', 'auth_password', 'session_secret',
  ].map((name) => ({ name, content: 'synthetic-secret-value' })));
  context.after(() => rm(runtimeSecrets.root, { recursive: true, force: true }));
  await validateAuthenticatedComponentPayload(
    runtimeSecrets.packagePath,
    'components/runtime-secrets/component.age',
    runtimeSecrets.identityFile,
    'runtime-secrets',
  );
});

test(
  'authenticated component payload drains legal POSIX tar zero-block padding without closing the age stream early',
  integration,
  async (context) => {
    const fixture = await makeComponentFixture('runtime-config', [
      { name: '.env', content: 'FOLIO_PORT=5057' },
      { name: 'compose.yaml', content: 'services: {}' },
      { name: 'compose.recovery.yaml', content: 'services: {}' },
      { name: 'caddy/Caddyfile', content: ':5057' },
      { name: 'caddy/entrypoint.sh', content: '#!/bin/sh' },
    ], { trailingPaddingBytes: 4 * 1024 * 1024 });
    context.after(() => rm(fixture.root, { recursive: true, force: true }));

    await validateAuthenticatedComponentPayload(
      fixture.packagePath,
      'components/runtime-config/component.age',
      fixture.identityFile,
      'runtime-config',
    );
  },
);

test('authenticated component payload accepts Caddy archives owned by the dedicated non-root volume user', integration, async (context) => {
  for (const component of ['caddy-data', 'caddy-config'] as const) {
    const fixture = await makeComponentFixture(component, [
      { name: 'caddy/state.txt', content: 'synthetic-caddy-state', mode: 0o600 },
    ]);
    context.after(() => rm(fixture.root, { recursive: true, force: true }));
    await validateAuthenticatedComponentPayload(
      fixture.packagePath,
      'components/' + component + '/component.age',
      fixture.identityFile,
      component,
    );
  }
});

test('authenticated component payload rejects an unexpected runtime secret entry', integration, async (context) => {
  const fixture = await makeComponentFixture('runtime-secrets', [
    'db_password', 'db_worker_password', 'db_migrator_password',
    'db_root_password', 'auth_password', 'session_secret', 'unexpected.txt',
  ].map((name) => ({ name, content: 'synthetic-secret-value' })));
  context.after(() => rm(fixture.root, { recursive: true, force: true }));
  await assert.rejects(validateAuthenticatedComponentPayload(
    fixture.packagePath,
    'components/runtime-secrets/component.age',
    fixture.identityFile,
    'runtime-secrets',
  ));
});

test('authenticated Caddy component payload rejects a private key readable by group users', integration, async (context) => {
  const fixture = await makeComponentFixture('caddy-data', [
    { name: 'caddy/issuer.key', content: 'synthetic-private-key', mode: 0o640 },
  ]);
  context.after(() => rm(fixture.root, { recursive: true, force: true }));
  await assert.rejects(validateAuthenticatedComponentPayload(
    fixture.packagePath,
    'components/caddy-data/component.age',
    fixture.identityFile,
    'caddy-data',
  ));
});

test('authenticated component payload rejects a ciphertext encrypted for another identity', integration, async (context) => {
  const fixture = await makeComponentFixture('caddy-config', [
    { name: 'caddy/Caddyfile', content: ':5057' },
  ]);
  context.after(() => rm(fixture.root, { recursive: true, force: true }));
  await assert.rejects(validateAuthenticatedComponentPayload(
    fixture.packagePath,
    'components/caddy-config/component.age',
    fixture.wrongIdentityFile,
    'caddy-config',
  ));
});
