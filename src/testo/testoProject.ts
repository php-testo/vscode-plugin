/** The Composer package of Testo. */
const TESTO_PACKAGE = 'testo/testo';

/** The files that tell a workspace is a Testo project, as a search of the workspace found them. */
export interface TestoMarkers {
  /** `testo.php` files. */
  readonly configs: readonly string[];
  /** `vendor/testo/testo/composer.json` files: Testo is installed. */
  readonly installed: readonly string[];
  /** `composer.json` and `composer.lock` files, which may name Testo. */
  readonly composerFiles: readonly string[];
}

/**
 * Whether the workspace with [markers] is a Testo project: it has a `testo.php`, Testo is installed in `vendor`, or a
 * composer file names `testo/testo`. Composer files are read with [read] only when nothing else tells, and one at a
 * time until one names Testo; a file [read] cannot give counts as not naming it.
 */
export async function isTestoProject(
  markers: TestoMarkers,
  read: (path: string) => Promise<string | undefined>,
): Promise<boolean> {
  if (markers.configs.length > 0 || markers.installed.length > 0) {
    return true;
  }
  for (const path of markers.composerFiles) {
    const text = await read(path).catch(() => undefined);
    if (text !== undefined && namesTestoPackage(path, text)) {
      return true;
    }
  }
  return false;
}

/**
 * Whether [text] of the composer file at [path] names `testo/testo`: in `require` or `require-dev` of a
 * `composer.json`, among `packages` or `packages-dev` of a `composer.lock`. A file that is not JSON names nothing.
 */
export function namesTestoPackage(path: string, text: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isRecord(parsed)) {
    return false;
  }
  if (path.endsWith('.lock')) {
    return ['packages', 'packages-dev'].some((key) => {
      const packages = parsed[key];
      return Array.isArray(packages) && packages.some((each) => isRecord(each) && each.name === TESTO_PACKAGE);
    });
  }
  return ['require', 'require-dev'].some((key) => {
    const required = parsed[key];
    return isRecord(required) && Object.hasOwn(required, TESTO_PACKAGE);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
