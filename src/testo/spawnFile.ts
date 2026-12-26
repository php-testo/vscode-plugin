import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams, type SpawnOptions, type SpawnOptionsWithoutStdio } from 'node:child_process';
import { statSync } from 'node:fs';
import * as path from 'node:path';
import { commandOnPath } from './pathLookup';

/** A command line ready for `child_process.spawn`. */
export interface SpawnCommand {
  readonly file: string;
  readonly args: readonly string[];
  /** The arguments are one command line already quoted for cmd.exe: Node must pass them on unchanged. */
  readonly verbatim?: true;
}

/** What {@link windowsCommand} needs of the machine. */
export interface CommandHost {
  readonly platform: NodeJS.Platform;
  /** The `ComSpec` variable: cmd.exe. */
  readonly comSpec: string | undefined;
  /** The file a bare command name names on the `PATH`, as the shell finds it. */
  readonly onPath: (name: string) => string | undefined;
  /** Whether [path] is a file, a relative one read against the spawn's working directory. */
  readonly isFile: (path: string) => boolean;
}

/**
 * The characters cmd.exe gives a meaning to, escaped with `^`. This escaping, and the quoting of {@link quoteForCmd},
 * are adapted from the npm package `cross-spawn` 7.0 (MIT; see THIRD-PARTY-NOTICES.md).
 */
const CMD_SPECIAL = /([()\][%!^"`<>&|;, *?])/g;
const BATCH_FILE = /\.(bat|cmd)$/i;
const LINE_BREAK = /[\r\n]/;
const BARE_NAME = /^[^\\/:]+$/;

/**
 * How [file] with [args] is started (#628). Since CVE-2024-27980 Node refuses to start a `.bat` or `.cmd` file without
 * a shell, and it looks a bare name up on the `PATH` as `.com` or `.exe` only. So on Windows a `.bat` or `.cmd`, given
 * or found on the `PATH` for a bare name such as `php`, runs through cmd.exe with every argument quoted and escaped for
 * it; any other file is started as it is. Throws for an argument with a line break that would pass through cmd.exe, as
 * `spawn` throws for an argument it cannot pass: callers then say that the command cannot start.
 */
export function windowsCommand(file: string, args: readonly string[], host: CommandHost): SpawnCommand {
  if (host.platform !== 'win32') {
    return { file, args };
  }
  const batch = BATCH_FILE.test(file) ? file : BARE_NAME.test(file) ? host.onPath(file) : undefined;
  // A batch file that is not there is started as it is, so the spawn fails (Node refuses it) and the caller says it could
  // not start, instead of cmd.exe answering in the OEM code page with exit code 1.
  if (batch === undefined || !BATCH_FILE.test(batch) || !host.isFile(batch)) {
    return { file, args };
  }
  // cmd.exe ends a command line at CR or LF, with no escape for either: the rest, other arguments too, would be lost.
  if (args.some((arg) => LINE_BREAK.test(arg))) {
    throw new Error('an argument contains a line break');
  }
  // The wrapper hands the arguments on with %*, so cmd.exe parses them twice: once for the line below, once in the
  // wrapper. Each is escaped for both; the path of the batch file is parsed once only.
  const line = [quoteForCmd(batch.replace(/\//g, '\\')), ...args.map((arg) => escapeForCmd(quoteForCmd(arg)))].join(' ');
  return { file: host.comSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
}

/** `child_process.spawn` that also starts a `.bat` or `.cmd` file on Windows, given or found on the `PATH` (#628). */
export function spawnFile(file: string, args: readonly string[], options?: SpawnOptionsWithoutStdio): ChildProcessWithoutNullStreams;
export function spawnFile(file: string, args: readonly string[], options: SpawnOptions): ChildProcess;
export function spawnFile(file: string, args: readonly string[], options: SpawnOptions = {}): ChildProcess {
  const environment = options.env ?? process.env;
  const isFile = (candidate: string): boolean => statSync(candidate, { throwIfNoEntry: false })?.isFile() === true;
  const cwd = options.cwd === undefined ? process.cwd() : String(options.cwd);
  const command = windowsCommand(file, args, {
    platform: process.platform,
    comSpec: process.env['ComSpec'],
    onPath: (name) =>
      commandOnPath(name, {
        path: variable(environment, 'PATH'),
        pathExt: variable(environment, 'PATHEXT'),
        platform: process.platform,
        isFile,
      }),
    isFile: (candidate) => isFile(path.resolve(cwd, candidate)),
  });
  return spawn(command.file, [...command.args], { ...options, ...(command.verbatim === true ? { windowsVerbatimArguments: true } : {}) });
}

/** The variable [name] of [environment], whose names Windows reads whatever their case. */
function variable(environment: NodeJS.ProcessEnv, name: string): string | undefined {
  return Object.entries(environment).find(([key]) => key.toUpperCase() === name)?.[1];
}

/**
 * [arg] as the C runtime reads one argument (backslashes doubled before a quote and at the end, quotes escaped,
 * the whole quoted), then with cmd.exe's special characters escaped.
 */
function quoteForCmd(arg: string): string {
  const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
  return escapeForCmd(quoted);
}

/** [text] with cmd.exe's special characters escaped with `^` for one parse. */
function escapeForCmd(text: string): string {
  return text.replace(CMD_SPECIAL, '^$1');
}
