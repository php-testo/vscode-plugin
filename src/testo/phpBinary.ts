/** Where the PHP binary of a run came from, in the order they are tried. */
export type PhpSource =
  | 'testo.php'
  | 'DEVSENSE PHP Tools'
  | 'php.executablePath'
  | 'php.validate.executablePath'
  | 'php.debug.executablePath'
  | 'PATH';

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
      const php = pathOf(await lookup.devsense());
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

function pathOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}
