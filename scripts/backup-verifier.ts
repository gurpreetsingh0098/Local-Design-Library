import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';

import { parseRecoveryManifestJson } from '../src/backups/recovery-manifest.ts';
import type { BackupVerificationReceipt } from '../src/backups/verification-evidence.ts';

const execFileAsync = promisify(execFile);
const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MAX_PACKAGE_BYTES = 16 * 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_SQL_BYTES = 16 * 1024 * 1024 * 1024;
const MAX_SQL_LINE_CHARS = 8 * 1024 * 1024;
const VERIFIER_VERSION = '1.0.0';

function fail(message: string): never {
  throw new Error(message);
}
