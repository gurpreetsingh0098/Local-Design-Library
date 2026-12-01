import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, pathHash } from '../database.ts';
import { mapSourcePath, normalizeSourcePathMappings } from './source-path-mapping.ts';
import type { SourcePathMapping } from './source-path-mapping.ts';

interface SourceMigrationRow extends RowDataPacket {
  id: number;
  path: string;
  path_hash: string;
  image_count: number;
}

interface PlannedSourcePath {
  id: number;
  oldPath: string;
  newPath: string;
  oldHash: string;
  newHash: string;
  imageCount: number;
}

function parseArguments(args: string[]): { apply: boolean; mappings: SourcePathMapping[] } {
  let apply = false;
  const mappings: SourcePathMapping[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--apply') {
      apply = true;
      continue;
    }
    if (argument === '--dry-run') continue;
    if (argument === '--map') {
      const value = args[index + 1];
      if (!value) throw new Error('Provide a mapping after --map.');
      index += 1;
      const separator = value.indexOf('=');
      if (separator < 1 || separator === value.length - 1) {
        throw new Error('A source mapping must use the form --map "WINDOWS_OR_POSIX_ROOT=/library/path".');
      }
      mappings.push({ from: value.slice(0, separator), to: value.slice(separator + 1) });
      continue;
    }
    if (argument.startsWith('--map=')) {
      const value = argument.slice('--map='.length);
      const separator = value.indexOf('=');
      if (separator < 1 || separator === value.length - 1) {
        throw new Error('A source mapping must use the form --map "WINDOWS_OR_POSIX_ROOT=/library/path".');
      }
      mappings.push({ from: value.slice(0, separator), to: value.slice(separator + 1) });
      continue;
    }
    throw new Error(`Unknown option: ${argument}`);
  }

  if (apply && args.includes('--dry-run')) throw new Error('Use either --apply or --dry-run, not both.');
  return { apply, mappings };
}

function isInside(root: string, target: string): boolean {
  const relative = path.posix.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.posix.sep}`) && !path.posix.isAbsolute(relative));
}

async function planSourcePaths(mappings: SourcePathMapping[]): Promise<PlannedSourcePath[]> {
  const imageRootValue = process.env.IMAGE_ROOT || '/library';
  if (!path.posix.isAbsolute(imageRootValue)) throw new Error('IMAGE_ROOT must be an absolute Docker path.');
  const imageRoot = await fs.realpath(imageRootValue);
  const imageRootStat = await fs.stat(imageRoot);
  if (!imageRootStat.isDirectory()) throw new Error('IMAGE_ROOT must point to an existing directory.');

  const normalizedMappings = normalizeSourcePathMappings(mappings);
  const [rows] = await pool.query<SourceMigrationRow[]>(
    'SELECT s.id, s.path, s.path_hash, COUNT(i.id) AS image_count ' +
    'FROM sources s LEFT JOIN images i ON i.source_id = s.id ' +
    'GROUP BY s.id, s.path, s.path_hash ORDER BY s.id',
  );

  const planned: PlannedSourcePath[] = [];
  const targets = new Set<string>();
  const hashes = new Set<string>();

  for (const row of rows) {
    const mappedPath = mapSourcePath(row.path, normalizedMappings);
    if (!mappedPath) {
      throw new Error(`No source mapping covers source #${row.id}: ${row.path}`);
    }

    const candidate = path.posix.resolve(mappedPath);
    if (!isInside(imageRoot, candidate)) {
      throw new Error(`Mapped path for source #${row.id} leaves IMAGE_ROOT: ${candidate}`);
    }

    const realPath = await fs.realpath(candidate).catch(() => null);
    if (!realPath) throw new Error(`Mapped folder does not exist for source #${row.id}: ${candidate}`);
    if (!isInside(imageRoot, realPath)) {
      throw new Error(`Mapped folder for source #${row.id} resolves outside IMAGE_ROOT: ${realPath}`);
    }
    const stat = await fs.stat(realPath);
    if (!stat.isDirectory()) throw new Error(`Mapped path is not a directory for source #${row.id}: ${realPath}`);

    const newHash = pathHash(realPath);
    if (targets.has(realPath)) throw new Error(`Multiple source records map to the same Docker folder: ${realPath}`);
    if (hashes.has(newHash)) throw new Error(`Mapped source-path hash collision for source #${row.id}.`);
    targets.add(realPath);
    hashes.add(newHash);

    planned.push({
      id: Number(row.id),
      oldPath: row.path,
      newPath: realPath,
      oldHash: row.path_hash,
      newHash,
      imageCount: Number(row.image_count),
    });
  }

  return planned;
}

function printPlan(plan: PlannedSourcePath[], apply: boolean): void {
  console.log(`Database: ${process.env.DB_NAME || 'local_design_library'}`);
  console.log(apply ? 'Mode: APPLY (database paths will be updated)' : 'Mode: DRY RUN (no database changes)');
  console.log(`Sources: ${plan.length}`);
  console.log(`Indexed images preserved: ${plan.reduce((total, item) => total + item.imageCount, 0)}`);
  for (const item of plan) {
    const status = item.oldPath === item.newPath && item.oldHash === item.newHash ? 'unchanged' : 'remap';
    console.log(`[${status}] source #${item.id} (${item.imageCount} images)`);
    console.log(`  ${item.oldPath}`);
    console.log(`  -> ${item.newPath}`);
  }
}

async function applySourcePaths(plan: PlannedSourcePath[]): Promise<void> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const item of plan) {
      if (item.oldPath === item.newPath && item.oldHash === item.newHash) continue;
      const [result] = await connection.execute<ResultSetHeader>(
        'UPDATE sources SET path = ?, path_hash = ? WHERE id = ? AND path = ? AND path_hash = ?',
        [item.newPath, item.newHash, item.id, item.oldPath, item.oldHash],
      );
      if (result.affectedRows !== 1) {
        throw new Error(`Source #${item.id} changed while the migration was running. No changes were committed.`);
      }
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function run(): Promise<void> {
  const { apply, mappings } = parseArguments(process.argv.slice(2));
  const plan = await planSourcePaths(mappings);
  printPlan(plan, apply);
  if (!apply) {
    console.log('Review the plan. Re-run with --apply to update only sources.path and sources.path_hash.');
    return;
  }

  await applySourcePaths(plan);
  console.log('Source paths updated. Image rows, projects, scan state and visual-analysis records were left unchanged.');
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  run()
    .catch((error: unknown) => {
      console.error('Docker source-path migration failed:', error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(() => pool.end().catch(() => {}));
}
