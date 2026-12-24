/** The extension that runs the debug session. */
export const PHP_DEBUG_EXTENSION = 'xdebug.php-debug';

/** The port PHP Debug and Xdebug 3 use when `testo.debug.port` holds no valid port. */
export const DEFAULT_DEBUG_PORT = 9003;

/** The address the debug session listens on and Xdebug connects to: never every interface. */
const DEBUG_HOST = '127.0.0.1';

/** The port in the setting `testo.debug.port`: an integer from 1 to 65535, else the default. */
export function debugPort(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535 ? value : DEFAULT_DEBUG_PORT;
}

/** The arguments after the PHP interpreter of a debugged Testo process: Xdebug settings, the script, Testo's arguments. */
export function debugPhpArguments(port: number, script: string, testoArguments: readonly string[]): string[] {
  return [...debugPhpOptions(port), script, ...testoArguments];
}

/** The Xdebug settings a debugged Testo process gets before its script. */
export function debugPhpOptions(port: number): string[] {
  return [
    '-dxdebug.mode=debug',
    '-dxdebug.start_with_request=yes',
    `-dxdebug.client_host=${DEBUG_HOST}`,
    `-dxdebug.client_port=${String(port)}`,
  ];
}

/**
 * The environment of a debugged Testo process: the inherited one with `XDEBUG_MODE=debug`, which overrides
 * `xdebug.mode`, and without `XDEBUG_CONFIG`, which could override the `-d` settings. Where variable names ignore
 * case (Windows), a name in any case counts.
 */
export function debugEnvironment(
  inherited: Readonly<Record<string, string | undefined>>,
  namesIgnoreCase: boolean,
): Record<string, string | undefined> {
  const same = (name: string, wanted: string): boolean => (namesIgnoreCase ? name.toUpperCase() === wanted : name === wanted);
  const environment = Object.fromEntries(
    Object.entries(inherited).filter(([name]) => !same(name, 'XDEBUG_CONFIG') && !same(name, 'XDEBUG_MODE')),
  );
  environment.XDEBUG_MODE = 'debug';
  return environment;
}

/** A PHP Debug launch that only listens; `testoRunId` lets the extension find the session it started. */
export interface DebugSessionConfiguration {
  readonly type: 'php';
  readonly request: 'launch';
  readonly name: string;
  readonly testoRunId: string;
  readonly port: number;
  readonly hostname: string;
}

/** The PHP Debug session of one debug run: no program, runtime arguments or environment, so it only listens. */
export function debugSessionConfiguration(runId: string, port: number): DebugSessionConfiguration {
  return { type: 'php', request: 'launch', name: 'Testo debug', testoRunId: runId, port, hostname: DEBUG_HOST };
}
