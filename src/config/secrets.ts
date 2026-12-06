import { readFileSync } from 'node:fs';
import { TextDecoder } from 'node:util';

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Resolve one application secret from a file-backed source.
 *
 * Production requires the *_FILE form. Direct environment values
 * remain available only for local development and tests.
 */
export function readSecret(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const fileKey = `${name}_FILE`;
  const directValue = env[name];
  const filePath = env[fileKey];

  if (directValue !== undefined && filePath !== undefined) {
    throw new Error(`Both ${name} and ${fileKey} are set; provide only one.`);
  }

  if (env.NODE_ENV === 'production' && directValue !== undefined) {
    throw new Error(`${name} must be provided using ${fileKey} in production.`);
  }

  if (filePath === undefined) {
    if (env.NODE_ENV === 'production') {
      throw new Error(`${fileKey} is required in production.`);
    }
    return directValue;
  }

  if (filePath.length === 0) {
    throw new Error(`${fileKey} must reference a readable UTF-8 secret file.`);
  }

  let value: string;
  try {
    value = strictUtf8.decode(readFileSync(filePath));
  } catch {
    throw new Error(`${fileKey} must reference a readable UTF-8 secret file.`);
  }

  if (value.endsWith('\r\n')) {
    value = value.slice(0, -2);
  } else if (value.endsWith('\n')) {
    value = value.slice(0, -1);
  }

  if (value.length === 0) {
    throw new Error(`${fileKey} must not be empty.`);
  }
  if (value.includes('\n') || value.includes('\r')) {
    throw new Error(`${fileKey} must contain a single-line secret value.`);
  }

  return value;
}
