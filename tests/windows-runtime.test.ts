import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revealFileInExplorer } from '../src/platform/windows-explorer.ts';
import { test } from 'node:test';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requiredGeneratedFiles = [
  'static/js/app.js',
  'static/js/gallery-controls.js',
  'static/js/gallery-density-state.js',
  'static/js/grayscale-preview.js',
  'static/js/inspector-geometry.js',
  'static/js/sidebar-state.js',
  'static/ui/app.js',
  'static/ui/app.css',
];

interface BatchResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

async function createLauncherSandbox(nodeVersion: string | null): Promise<{ root: string; marker: string; path: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-launcher-smoke-'));
  const bin = path.join(root, 'shim-bin');
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(root, 'Start.bat'), await readFile(path.join(projectRoot, 'Start.bat')));
  await writeFile(path.join(root, 'Start-MariaDB.ps1'), 'exit 0');
  await writeFile(path.join(root, '.env.example'), 'DB_HOST=127.0.0.1');

  for (const relativePath of [
    'node_modules/.bin/vite.cmd',
    'node_modules/typescript/package.json',
    'node_modules/@tailwindcss/vite/package.json',
    'node_modules/react/package.json',
    'node_modules/react-dom/package.json',
    ...requiredGeneratedFiles,
  ]) {
    const fullPath = path.join(root, relativePath);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, '');
  }

  const marker = path.join(root, 'server-launches.txt');
  if (nodeVersion) {
    const nodeShim = [
      '@echo off',
      'if "%~1"=="-p" (',
      `  echo ${nodeVersion}`,
      '  exit /b 0',
      ')',
      'exit /b 2',
      '',
    ].join(String.fromCharCode(13, 10));
    await writeFile(path.join(bin, 'node.cmd'), nodeShim);
  } else {
    await writeFile(path.join(root, 'package.json'), '{ "type": "module" }');
    const serverSource = [
      `import { appendFileSync, existsSync } from 'node:fs';`,
      'const marker = process.env.FOLIO_TEST_LAUNCH_MARKER;',
      'const firstRun = !existsSync(marker);',
      `const lineBreak = String.fromCharCode(10);`,
      `appendFileSync(marker, firstRun ? 'first' + lineBreak : 'second' + lineBreak);`,
      `process.stdout.write('APP_LAUNCH_REACHED' + lineBreak, () => process.exit(firstRun ? 75 : 1));`,
      '',
    ].join(String.fromCharCode(10));
    await writeFile(path.join(root, 'server.ts'), serverSource);
  }
  return { root, marker, path: bin };
}
async function runStartBatch(
  sandbox: { root: string; marker: string; path: string },
): Promise<BatchResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'Start.bat'], {
      cwd: sandbox.root,
      env: {
        ...process.env,
        PATH: sandbox.path + path.delimiter + (process.env.PATH || ''),
        FOLIO_MANAGER: '1',
        FOLIO_TEST_LAUNCH_MARKER: sandbox.marker,
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Start.bat smoke test exceeded 20 seconds.'));
    }, 20_000);
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr });
    });
  });
}

test('Start.bat rejects Node versions below 24.15 before starting the server', {
  skip: process.platform !== 'win32',
  timeout: 30_000,
}, async () => {
  const sandbox = await createLauncherSandbox('24.14.9');
  try {
    const result = await runStartBatch(sandbox);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /Node\.js 24\.15 or newer is required/);
    assert.doesNotMatch(result.stdout, /APP_LAUNCH_REACHED/);
  } finally {
    await rm(sandbox.root, { recursive: true, force: true });
  }
});

test('Start.bat restarts the supervised server after exit code 75', {
  skip: process.platform !== 'win32',
  timeout: 30_000,
}, async () => {
  const sandbox = await createLauncherSandbox(null);
  try {
    const result = await runStartBatch(sandbox);
    assert.equal(result.code, 1, result.stdout + result.stderr);
    assert.equal((result.stdout.match(/APP_LAUNCH_REACHED/g) || []).length, 2);
    assert.equal(await readFile(sandbox.marker, 'utf8'), ['first', 'second', ''].join(String.fromCharCode(10)));
    assert.match(result.stdout, /Local Design Library stopped/);
  } finally {
    await rm(sandbox.root, { recursive: true, force: true });
  }
});

test('Windows Explorer accepts an existing absolute image path', {
  skip: process.platform !== 'win32' || process.env.FOLIO_RUN_EXPLORER_INTEGRATION !== '1',
  timeout: 30_000,
}, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-explorer-smoke-'));
  try {
    const filePath = path.join(root, 'image with spaces.png');
    await writeFile(filePath, Buffer.from('not an image; Explorer only needs a selectable file'));
    await revealFileInExplorer(filePath);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
