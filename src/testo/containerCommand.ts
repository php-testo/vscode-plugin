import type { PathMapper } from './pathMapping';
import { baseEnvironment, type Environment } from './profileRun';
import type { HistoryProfile } from './retention';
import type { ContainerLaunch } from './runObserver';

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
  /** The PHP binary: `testo.php` as written, or the one found for it. */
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
  /** Under a prefix or mappings: what the run records of the process (criterion 24). */
  readonly container?: ContainerLaunch;
}

/**
 * The command of one Testo process (criteria 3–5, 9): `testo.php`, PHP's options, the mapped script and Testo's
 * arguments; under a prefix, the prefix runs them through the pid wrapper and `env`.
 */
export function processCommand(input: ProcessCommandInput): ProcessCommand {
  const php = [input.php, ...input.phpOptions, input.mapper.toContainer(input.script), ...input.testoArguments];
  const containerCwd = input.mapper.toContainer(input.cwd);
  const recorded = (made: ProcessCommand): ProcessCommand =>
    input.prefix.length === 0 && !input.mapper.active
      ? made
      : { ...made, container: { prefix: input.prefix, mappings: input.mapper.mappings, echo: made.echo, cwd: containerCwd } };
  const [client, ...rest] = withContainerCwd(input.prefix, containerCwd);
  if (client === undefined) {
    const [file = input.php, ...args] = php;
    return recorded(command(file, args));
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
  return recorded(command(client, args));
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

/**
 * Why a job of [kind] must not start, before any process (spec S21, criterion 5): its preset's [presetRefusal], else for
 * Debug a folder with a command prefix. The same for a run of tests and for a CodeLens scope.
 */
export function jobRefusal(kind: HistoryProfile, presetRefusal: string | undefined, prefixes: readonly (readonly string[])[]): string | undefined {
  return presetRefusal ?? (kind === 'debug' ? debugRefusal(prefixes) : undefined);
}

/**
 * The module probe of S6 criterion 27 (criterion 12): under a prefix, the prefix with `${containerCwd}` replaced runs
 * `testo.php`; [leading] goes before `-m`. PHP gets [phpOptions] as a run does, and under a prefix the [variables]
 * of `testo.env` through `env` (spec S11, criterion 3); without one the caller passes them in the environment.
 */
export function probeCommand(
  prefix: readonly string[],
  php: string,
  containerCwd: string,
  phpOptions: readonly string[] = [],
  variables: Readonly<Record<string, string>> = {},
): { file: string; leading: string[] } {
  const [client, ...rest] = withContainerCwd(prefix, containerCwd);
  if (client === undefined) {
    return { file: php, leading: [...phpOptions] };
  }
  const assignments = Object.entries(variables).map(([name, value]) => `${name}=${value}`);
  return { file: client, leading: [...rest, ...(assignments.length === 0 ? [] : ['env', ...assignments]), php, ...phpOptions] };
}

/** The settings a PHP probe is built from. */
export interface ProbeSettings {
  readonly commandPrefix: readonly string[];
  readonly phpOptions: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/**
 * The {@link probeCommand} of [php] in [containerCwd], with the environment the host PHP starts in: [inherited] with
 * the settings' env on top. A container client gets none, since the env goes into the container on its command line.
 */
export function hostProbe(
  settings: ProbeSettings,
  php: string,
  containerCwd: string,
  inherited: Environment,
  namesIgnoreCase: boolean,
): { file: string; leading: string[]; environment?: Environment } {
  const probe = probeCommand(settings.commandPrefix, php, containerCwd, settings.phpOptions, settings.env);
  return settings.commandPrefix.length > 0 || Object.keys(settings.env).length === 0
    ? probe
    : { ...probe, environment: baseEnvironment(inherited, settings.env, namesIgnoreCase) };
}
