import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { delay } from './shared.ts';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface SmokeImageRow extends RowDataPacket {
  id: string;
  visual_status: string | null;
  palette_count: string;
}

export interface ChildResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export function databaseName(prefix: string): string {
  return `folio_${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
}

export function childEnvironment(database: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...extra,
    DB_HOST: process.env.DB_HOST || '127.0.0.1',
    DB_PORT: process.env.DB_PORT || '3306',
    DB_USER: process.env.DB_USER || 'root',
    DB_PASSWORD: process.env.DB_PASSWORD || '',
    DB_NAME: database,
  };
}

export function spawnCaptured(
  executable: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): { child: ChildProcess; output: () => string; errors: () => string } {
  const child = spawn(executable, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
  return { child, output: () => stdout, errors: () => stderr };
}

export function waitForExit(child: ChildProcess, timeoutMs = 15_000): Promise<ChildResult> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({
      code: child.exitCode,
      signal: child.signalCode,
      stdout: '',
      stderr: '',
    });
  }
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Child process did not exit within the smoke-test timeout.'));
    }, timeoutMs);
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal, stdout: '', stderr: '' });
    });
  });
}

export async function waitForListeningPort(child: ChildProcess, logs: () => string): Promise<number> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const match = logs().match(/Local Design Library is listening at http:\/\/127\.0\.0\.1:(\d+)\//);
    const port = Number(match?.[1]);
    if (port > 0) return port;
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Server exited before reporting its listening port.\n${logs()}`);
    }
    await delay(250);
  }
  throw new Error(`Server did not report its listening port.\n${logs()}`);
}

export async function waitForHealth(
  child: ChildProcess,
  url: string,
  logs: () => string,
): Promise<void> {
  const deadline = Date.now() + 45_000;
  let lastError = 'Server did not become healthy.';
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Server exited before becoming healthy.\n${logs()}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `Health endpoint returned HTTP ${response.status}.`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await delay(250);
  }
  throw new Error(`${lastError}\n${logs()}`);
}

export async function waitForIndexedPalette(pool: Pool, fileName: string): Promise<SmokeImageRow> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const [rows] = await pool.execute<SmokeImageRow[]>(
      `SELECT i.id, a.status AS visual_status, COUNT(pc.color_rank) AS palette_count
       FROM images i
       LEFT JOIN image_visual_analysis a ON a.image_id = i.id
       LEFT JOIN image_palette_colors pc ON pc.image_id = i.id
       WHERE i.file_name = ?
       GROUP BY i.id, a.status`,
      [fileName],
    );
    const image = rows[0];
    if (image?.visual_status === 'complete' && Number(image.palette_count) > 0) return image;
    await delay(250);
  }
  throw new Error(`Image ${fileName} was not indexed and palette-analysed before the timeout.`);
}

export async function runCommand(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<ChildResult> {
  const process = spawnCaptured(executable, args, { cwd: projectRoot, env });
  const result = await waitForExit(process.child, 90_000);
  return { ...result, stdout: process.output(), stderr: process.errors() };
}
