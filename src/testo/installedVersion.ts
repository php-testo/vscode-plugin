import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const PACKAGE = 'testo/testo';
const INSTALLED = path.join('composer', 'installed.json');

/**
 * The version of `testo/testo` Composer installed for [executable]: from the first folder above it that holds
 * `composer/installed.json` (Q4). Undefined when there is none, it cannot be read, or the version is a `dev-` branch.
 */
export function installedTestoVersion(executable: string): string | undefined {
  for (let folder = path.dirname(executable); ; folder = path.dirname(folder)) {
    const text = readOrUndefined(path.join(folder, INSTALLED));
    if (text !== undefined) {
      return versionIn(text);
    }
    if (path.dirname(folder) === folder) {
      return undefined;
    }
  }
}

/** Whether [version] is [minimum] or later, part by part; an unknown version counts as too old. */
export function isAtLeast(version: string | undefined, minimum: string): boolean {
  if (version === undefined) {
    return false;
  }
  const have = version.split('.').map(Number);
  const need = minimum.split('.').map(Number);
  for (let i = 0; i < Math.max(have.length, need.length); i++) {
    const difference = (have[i] ?? 0) - (need[i] ?? 0);
    if (difference !== 0) {
      return difference > 0;
    }
  }
  return true;
}

function readOrUndefined(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

function versionIn(text: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  // Composer 2 writes `{ "packages": [...] }`, Composer 1 the list alone.
  const packages: unknown = Array.isArray(parsed) ? parsed : isRecord(parsed) ? parsed['packages'] : undefined;
  if (!Array.isArray(packages)) {
    return undefined;
  }
  const entry: unknown = packages.find((each: unknown) => isRecord(each) && each['name'] === PACKAGE);
  const version = isRecord(entry) ? entry['version'] : undefined;
  return typeof version === 'string' ? /^v?(\d+(?:\.\d+)*)$/.exec(version)?.[1] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
