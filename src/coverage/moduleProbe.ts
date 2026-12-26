import { spawnFile } from '../testo/spawnFile';
import type { StopToken } from '../testo/debugRun';
import type { CoverageEngine } from './settings';

/** How `<php> -m` went: its output, PHP not starting, or another failure. */
export type ProbeResult =
  | { readonly kind: 'listed'; readonly output: string }
  | { readonly kind: 'cannotStart'; readonly reason: string }
  | { readonly kind: 'failed'; readonly reason: string };

/** What the probe means for a folder's coverage run: run it, start no process and show why, or warn and run it. */
export type ProbeVerdict =
  | { readonly kind: 'run' }
  | { readonly kind: 'refuse' | 'warn'; readonly message: string };

/** The module and the name shown of each engine that needs a PHP extension. */
const MODULES: Readonly<Record<Exclude<CoverageEngine, 'none'>, { module: string; name: string }>> = {
  xdebug: { module: 'xdebug', name: 'Xdebug' },
  pcov: { module: 'pcov', name: 'PCOV' },
  turbocov: { module: 'turbocov', name: 'turbocov' },
};

/** The name shown of [engine]: Xdebug, PCOV or turbocov. */
export function engineName(engine: Exclude<CoverageEngine, 'none'>): string {
  return MODULES[engine].name;
}

/** The lower-case module names `php -m` lists, its section headers left out. */
export function listedModules(output: string): Set<string> {
  return new Set(
    output
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter((line) => line !== '' && !line.startsWith('[')),
  );
}

/** The verdict of criterion 27 on the probe of [php] for [engine]; turbocov next to Xdebug warns (S16 criterion 5). */
export function probeVerdict(result: ProbeResult, engine: Exclude<CoverageEngine, 'none'>, php: string): ProbeVerdict {
  switch (result.kind) {
    case 'listed': {
      const { module, name } = MODULES[engine];
      const modules = listedModules(result.output);
      if (!modules.has(module)) {
        return { kind: 'refuse', message: `Cannot collect coverage: ${name} is not loaded in ${php}.` };
      }
      return engine === 'turbocov' && modules.has('xdebug')
        ? { kind: 'warn', message: `turbocov cannot collect while Xdebug is loaded in ${php}; Testo falls back to PCOV or Xdebug.` }
        : { kind: 'run' };
    }
    case 'cannotStart':
      return { kind: 'refuse', message: `Could not start ${php}: ${result.reason}. Set testo.php to the PHP interpreter.` };
    case 'failed':
      return { kind: 'warn', message: `Cannot list the PHP modules of ${php} (${result.reason}), so the coverage run goes on unchecked.` };
  }
}

/** How long `php -m` may take before it counts as failed. */
const PROBE_TIMEOUT = 30_000;

/**
 * Runs `<php> -m` in [cwd]; [leading] goes before `-m`, for an interpreter that needs a script first. Undefined when
 * [cancel] stops the run: the probe is killed at once.
 */
export function listPhpModules(
  php: string,
  cwd: string,
  leading: readonly string[] = [],
  cancel?: StopToken,
  environment?: Readonly<Record<string, string | undefined>>,
): Promise<ProbeResult | undefined> {
  if (cancel?.isCancellationRequested === true) {
    return Promise.resolve(undefined);
  }
  return new Promise<ProbeResult | undefined>((resolve) => {
    let child;
    try {
      // spawn throws at once instead of emitting 'error' for some files.
      child = spawnFile(php, [...leading, '-m'], { cwd, stdio: ['ignore', 'pipe', 'ignore'], ...(environment === undefined ? {} : { env: environment }) });
    } catch (error) {
      resolve({ kind: 'cannotStart', reason: error instanceof Error ? error.message : String(error) });
      return;
    }
    let output = '';
    const stop = cancel?.onCancellationRequested(() => {
      child.kill();
      resolve(undefined);
    });
    const timer = setTimeout(() => {
      child.kill();
      resolve({ kind: 'failed', reason: `no answer in ${String(PROBE_TIMEOUT / 1000)} s` });
    }, PROBE_TIMEOUT);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      output += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      stop?.dispose();
      resolve({ kind: 'cannotStart', reason: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      stop?.dispose();
      resolve(code === 0 ? { kind: 'listed', output } : { kind: 'failed', reason: `exit code ${String(code)}` });
    });
  });
}
