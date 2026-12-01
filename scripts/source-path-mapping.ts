import * as path from 'node:path';

function isAbsoluteWindowsPath(value: string): boolean {
  return /^[A-Za-z]:[\\\\/]/.test(value) || /^\\\\\\\\[^\\\\]+\\\\[^\\\\]+/.test(value);
}

export interface SourcePathMapping {
  from: string;
  to: string;
}

interface NormalizedSourcePathMapping {
  from: string;
  fromKey: string;
  to: string;
  windows: boolean;
}

export function normalizeSourcePathMappings(
  mappings: readonly SourcePathMapping[],
): NormalizedSourcePathMapping[] {
  if (!mappings.length) throw new Error('Add at least one absolute source-root mapping.');

  const normalized = mappings.map((mapping) => {
    const from = mapping.from.trim();
    const to = mapping.to.trim();
    const windows = isAbsoluteWindowsPath(from);
    const posix = !windows && path.posix.isAbsolute(from);

    if (!windows && !posix) throw new Error(`Source mapping root must be absolute: ${from}`);
    if (!path.posix.isAbsolute(to)) throw new Error(`Docker destination must be an absolute POSIX path: ${to}`);

    const normalizedFrom = windows ? path.win32.normalize(from) : path.posix.normalize(from);
    const normalizedTo = path.posix.normalize(to);
    const fromKey = windows ? normalizedFrom.toLowerCase() : normalizedFrom;

    return { from: normalizedFrom, fromKey, to: normalizedTo, windows };
  });

  const seen = new Set<string>();
  for (const mapping of normalized) {
    const key = `${mapping.windows ? 'win' : 'posix'}:${mapping.fromKey}`;
    if (seen.has(key)) throw new Error(`Duplicate source mapping root: ${mapping.from}`);
    seen.add(key);
  }

  return normalized.sort((left, right) => right.from.length - left.from.length);
}

export function mapSourcePath(
  sourcePath: string,
  mappings: readonly NormalizedSourcePathMapping[],
): string | null {
  const windows = isAbsoluteWindowsPath(sourcePath);
  const posix = !windows && path.posix.isAbsolute(sourcePath);
  if (!windows && !posix) return null;

  const normalizedSource = windows
    ? path.win32.normalize(sourcePath)
    : path.posix.normalize(sourcePath);
  const sourceKey = windows ? normalizedSource.toLowerCase() : normalizedSource;

  for (const mapping of mappings) {
    if (mapping.windows !== windows) continue;

    let relative: string;
    if (sourceKey === mapping.fromKey) {
      relative = '';
    } else if (windows) {
      const prefix = mapping.fromKey.endsWith('\\') ? mapping.fromKey : `${mapping.fromKey}\\`;
      if (!sourceKey.startsWith(prefix)) continue;
      relative = normalizedSource.slice(mapping.from.length).replace(/^[\\/]+/, '');
    } else {
      relative = path.posix.relative(mapping.from, normalizedSource);
      if (relative === '..' || relative.startsWith(`..${path.posix.sep}`) || path.posix.isAbsolute(relative)) continue;
    }

    const segments = windows ? relative.split(/[\\/]+/).filter(Boolean) : relative.split('/').filter(Boolean);
    if (segments.some((segment) => segment === '.' || segment === '..')) return null;
    return path.posix.join(mapping.to, ...segments);
  }

  return null;
}
