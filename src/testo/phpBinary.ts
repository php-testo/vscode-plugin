import { posix, win32 } from 'node:path';

/** Where the PHP binary of a run came from, in the order they are tried. */
export type PhpSource =
  | 'testo.php'
  | 'DEVSENSE PHP Tools'
  | 'php.executablePath'
  | 'php.validate.executablePath'
  | 'php.debug.executablePath'
  | 'PATH';

/** How long a run waits for DEVSENSE PHP Tools to activate and name its PHP before it goes on to the settings. */
export const DEVSENSE_TIMEOUT_MS = 3000;

/** What may name the PHP binary of one workspace folder, each value as read, not yet checked. */
export interface PhpLookup {
  /** Whether `testo.commandPrefix` runs PHP elsewhere, such as in a container, where no binary of the host applies. */
  readonly prefixed: boolean;
  /** `testo.php` where the user set it; `undefined` where only its default applies. */
  readonly testoSetting: unknown;
  /** `phpBin()` of DEVSENSE PHP Tools; `undefined` when that extension is not installed. */
  readonly devsense: (() => Promise<unknown>) | undefined;
  readonly executablePath: unknown;
  readonly validateExecutablePath: unknown;
  readonly debugExecutablePath: unknown;
}

export interface ChosenPhp {
  readonly php: string;
  readonly source: PhpSource;
  /** Why `phpBin()` of DEVSENSE PHP Tools was passed over when it failed. */
  readonly devsenseFailure?: string;
}

/**
 * The PHP binary of a run: `testo.php`, then DEVSENSE PHP Tools, then the `php.*` settings of other PHP extensions,
 * then `php` from the `PATH`.
 */
export async function choosePhp(lookup: PhpLookup): Promise<ChosenPhp> {
  const own = pathOf(lookup.testoSetting);
  if (own !== undefined) {
    return { php: own, source: 'testo.php' };
  }
  if (lookup.prefixed) {
    return { php: 'php', source: 'PATH' };
  }
  let devsenseFailure: string | undefined;
  if (lookup.devsense !== undefined) {
    // `phpBin()` is not a documented API of DEVSENSE PHP Tools: any failure falls through to the settings.
    try {
      const php = pathOf(await withinLimit(lookup.devsense()));
      if (php !== undefined) {
        return { php, source: 'DEVSENSE PHP Tools' };
      }
    } catch (error) {
      devsenseFailure = error instanceof Error ? error.message : String(error);
    }
  }
  const settings: readonly [PhpSource, unknown][] = [
    ['php.executablePath', lookup.executablePath],
    ['php.validate.executablePath', lookup.validateExecutablePath],
    ['php.debug.executablePath', lookup.debugExecutablePath],
  ];
  const failure = devsenseFailure === undefined ? {} : { devsenseFailure };
  for (const [source, value] of settings) {
    const php = pathOf(value);
    if (php !== undefined) {
      return { php, source, ...failure };
    }
  }
  return { php: 'php', source: 'PATH', ...failure };
}

/** The line of the «Testo» output channel that says which PHP runs the tests of [folder]. */
export function describePhp(folder: string, chosen: ChosenPhp): string {
  const from = chosen.source === 'PATH' ? 'the PATH' : chosen.source;
  return `PHP for ${folder}: ${chosen.php} (from ${from})`;
}

function withinLimit(answer: Promise<unknown>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer in ${String(DEVSENSE_TIMEOUT_MS / 1000)} s`));
    }, DEVSENSE_TIMEOUT_MS);
  });
  return Promise.race([answer, limit]).finally(() => {
    clearTimeout(timer);
  });
}

function pathOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** What [phpOnPath] reads of the process and the file system. */
export interface PathLookup {
  /** The `PATH` variable. */
  readonly path: string | undefined;
  /** The `PATHEXT` variable; Windows only. */
  readonly pathExt?: string | undefined;
  readonly platform: NodeJS.Platform;
  readonly isFile: (path: string) => boolean;
}

/** The file `php` from the `PATH` names, as a shell would find it; undefined when no directory of the `PATH` holds it. */
export function phpOnPath(lookup: PathLookup): string | undefined {
  const windows = lookup.platform === 'win32';
  const paths = windows ? win32 : posix;
  const extensions = windows ? (lookup.pathExt ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((each) => each !== '') : [''];
  for (const directory of (lookup.path ?? '').split(paths.delimiter)) {
    if (directory === '') {
      continue;
    }
    for (const extension of extensions) {
      const candidate = paths.join(directory, `php${extension.toLowerCase()}`);
      if (lookup.isFile(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}
