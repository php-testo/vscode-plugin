import type { PathMapper } from './pathMapping';

/** The placeholder of `testo.commandPrefix` for the working directory as the container sees it. */
export const CONTAINER_CWD = '${containerCwd}';

/**
 * The script `sh -c` runs around PHP in the container (spec S10, criterion 9): it writes its own pid, which `exec`
 * hands to PHP, into the file named by its first argument, then runs the rest. `testo` fills `$0`.
 */
export const WRAPPER_SCRIPT = 'echo $$ > "$1"; shift; exec "$@"';

export const DEBUG_UNDER_PREFIX = 'Debugging through testo.commandPrefix is not supported yet.';

/** What one Testo process runs, before the prefix and the mappings are applied. */
export interface ProcessCommandInput {
  /** `testo.commandPrefix`; empty when not set. */
  readonly prefix: readonly string[];
  /** `testo.php` as written. */
  readonly php: string;
  /** PHP's own arguments (`-d …`), passed as written. */
  readonly phpOptions: readonly string[];
  /** The Testo script on the host. */
  readonly script: string;
  readonly testoArguments: readonly string[];
  readonly mapper: PathMapper;
  /** The working directory on the host. */
  readonly cwd: string;
  /** The pid file on the host; used under a prefix only. */
  readonly pidFile: string;
  /** Variables the extension sets for PHP; under a prefix they go through `env` (criterion 11). */
  readonly variables?: Readonly<Record<string, string>>;
}

/** The program to spawn, its arguments, and the line that echoes them (criterion 8). */
export interface ProcessCommand {
  readonly file: string;
  readonly args: readonly string[];
  readonly echo: string;
}

/**
 * The command of one Testo process (criteria 3–5, 9): `testo.php`, PHP's options, the mapped script and Testo's
 * arguments; under a prefix, the prefix runs them through the pid wrapper and `env`.
 */
export function processCommand(input: ProcessCommandInput): ProcessCommand {
  const php = [input.php, ...input.phpOptions, input.mapper.toContainer(input.script), ...input.testoArguments];
  const [client, ...rest] = withContainerCwd(input.prefix, input.mapper.toContainer(input.cwd));
  if (client === undefined) {
    const [file = input.php, ...args] = php;
    return command(file, args);
  }
  const variables = Object.entries(input.variables ?? {}).map(([name, value]) => `${name}=${value}`);
  const args = [
    ...rest,
    'sh',
    '-c',
    WRAPPER_SCRIPT,
    'testo',
    input.mapper.toContainer(input.pidFile),
    ...(variables.length === 0 ? [] : ['env', ...variables]),
    ...php,
  ];
  return command(client, args);
}

function command(file: string, args: readonly string[]): ProcessCommand {
  return { file, args, echo: [file, ...args].map(shellQuote).join(' ') };
}

/** [argument] as a POSIX shell reads it back: bare when it holds no special character, else in single quotes. */
export function shellQuote(argument: string): string {
  return /^[\w@%+=:,./-]+$/.test(argument) ? argument : `'${argument.replaceAll("'", `'\\''`)}'`;
}

/** [elements] with every `${containerCwd}` replaced by [containerCwd]. */
export function withContainerCwd(elements: readonly string[], containerCwd: string): string[] {
  return elements.map((element) => element.split(CONTAINER_CWD).join(containerCwd));
}

/** `testo.commandPrefix` checked: the prefix to use, and why the value was ignored when it was. */
export interface CommandPrefixSetting {
  /** Empty when not set or ignored. */
  readonly prefix: string[];
  /** The warning to show once per settings change, like criterion 2's. */
  readonly problem?: string;
}

/** `testo.commandPrefix` checked: a string array whose first element names a program, else none. */
export function readCommandPrefix(value: unknown): CommandPrefixSetting {
  if (value === undefined || value === null) {
    return { prefix: [] };
  }
  if (!Array.isArray(value) || !value.every((element): element is string => typeof element === 'string')) {
    return { prefix: [], problem: 'testo.commandPrefix is ignored: it must be an array of strings, such as ["docker", "compose", "exec", "app"].' };
  }
  if (value.length === 0) {
    return { prefix: [] };
  }
  if (value[0]?.trim() === '') {
    return { prefix: [], problem: 'testo.commandPrefix is ignored: its first element must name a program.' };
  }
  return { prefix: [...value] };
}

/** The warning of criterion 7: mappings are set but the prefix never says where in the container to run. */
export function containerCwdWarning(prefix: readonly string[], mapper: PathMapper): string | undefined {
  if (prefix.length === 0 || !mapper.active || prefix.some((element) => element.includes(CONTAINER_CWD))) {
    return undefined;
  }
  return `testo.commandPrefix has no ${CONTAINER_CWD}: Testo runs in the container's default directory.`;
}

/** The message when the prefix's client cannot start (criterion 10). */
export function prefixStartError(prefix: readonly string[], reason: string): string {
  return `Could not start ${prefix[0] ?? ''}: ${reason}. Check testo.commandPrefix.`;
}

/** Why a debug run must not start (criterion 22): a prefix in any of its folders. */
export function debugRefusal(prefixes: readonly (readonly string[])[]): string | undefined {
  return prefixes.some((prefix) => prefix.length > 0) ? DEBUG_UNDER_PREFIX : undefined;
}

export const COVERAGE_UNDER_PREFIX = 'Coverage through testo.commandPrefix is not supported yet.';

/**
 * Why a Coverage run must not start: a prefix in any of its folders. A stopgap until S10.2 (criteria 11, 12, 17) maps
 * the probe, `XDEBUG_MODE` and the report paths into the container; without them the coverage comes out empty.
 */
export function coverageRefusal(prefixes: readonly (readonly string[])[]): string | undefined {
  return prefixes.some((prefix) => prefix.length > 0) ? COVERAGE_UNDER_PREFIX : undefined;
}

/**
 * The module probe of S6 criterion 27 (criterion 12): under a prefix, the prefix with `${containerCwd}` replaced runs
 * `testo.php`; [leading] goes before `-m`.
 */
export function probeCommand(prefix: readonly string[], php: string, containerCwd: string): { file: string; leading: string[] } {
  const [client, ...rest] = withContainerCwd(prefix, containerCwd);
  return client === undefined ? { file: php, leading: [] } : { file: client, leading: [...rest, php] };
}
