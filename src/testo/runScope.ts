import * as path from 'node:path';
import { baseArguments, namesConfig, type CommandOptions } from './commandLine';
import { normalizePath } from './locationHint';
import type { ProfileKind } from './profiles';

/**
 * What a run from a CodeLens selects instead of test items (spec S2, criteria 29–31): the tests of some groups
 * wherever they are, one suite of a config file, or all of a config file.
 */
export type RunScope =
  | { readonly kind: 'group'; readonly groups: readonly string[] }
  | { readonly kind: 'suite'; readonly config: string; readonly suite: string }
  | { readonly kind: 'config'; readonly config: string }
  /** «Testo: Run with Arguments…» (spec S8, criterion 16): free arguments after the base. */
  | { readonly kind: 'arguments'; readonly arguments: readonly string[] };

/** What a lens for [scope] says, and the name of the test run it starts. */
export function scopeTitle(scope: RunScope): string {
  switch (scope.kind) {
    case 'group':
      return `Run group ${scope.groups.join(', ')}`;
    case 'suite':
      return `Run suite ${scope.suite}`;
    case 'config':
      return 'Run all';
    case 'arguments':
      return `Run with arguments ${argumentsText(scope.arguments)}`.trimEnd();
  }
}

/** The label of a run of [scope] (S7 0.6, criterion 2): «Group a, b», «Suite <name>», or the config file's name. */
export function scopeLabel(scope: RunScope): string {
  switch (scope.kind) {
    case 'group':
      return `Group ${scope.groups.join(', ')}`;
    case 'suite':
      return `Suite ${scope.suite}`;
    case 'config':
      return path.posix.basename(normalizePath(scope.config));
    case 'arguments':
      return `Arguments ${argumentsText(scope.arguments)}`.trimEnd();
  }
}

/**
 * [args] as text that `freeArguments` reads back: an empty argument or one with a space or quote is quoted, and so is
 * a leading `run` (or `testo` before `run`), which it would drop.
 */
export function argumentsText(args: readonly string[]): string {
  const leading = args[0] === 'run' || (args[0] === 'testo' && args[1] === 'run');
  return args.map((arg, index) => quoted(arg, index === 0 && leading)).join(' ');
}

const KIND_NAMES: Readonly<Record<Exclude<ProfileKind, 'run'>, string>> = { debug: 'Debug', coverage: 'Coverage', mutation: 'Mutation' };

/** The title of the «Run with Arguments» input box that runs in [kind] (spec S21, criterion 4): a kind other than Run is named. */
export function argumentsBoxTitle(kind: ProfileKind): string {
  return kind === 'run' ? 'Testo: Run with Arguments' : `Testo: Run with Arguments (${KIND_NAMES[kind]})`;
}

function quoted(arg: string, always: boolean): string {
  if (!always && arg !== '' && !/[ "']/.test(arg)) {
    return arg;
  }
  return arg.includes('"') ? `'${arg}'` : `"${arg}"`;
}

/**
 * The arguments of the one Testo process that runs [scope], with no path or filter. A suite or config scope names its
 * own config file in place of the configured one.
 */
export function scopeInvocation(scope: RunScope, options: CommandOptions): string[] {
  if (scope.kind === 'arguments') {
    // The user's --config wins over testo.config: two would leave the choice to Testo's option parser.
    const base = namesConfig(scope.arguments) ? { runnerOptions: options.runnerOptions } : options;
    return [...baseArguments(base), ...scope.arguments];
  }
  if (scope.kind === 'group') {
    // One `--group` per name: Testo ORs repeated flags (IDEA `TestoCommandLine.kt` selectionArguments).
    return [...baseArguments(options), ...scope.groups.flatMap((group) => ['--group', group])];
  }
  const base = baseArguments({ ...options, config: scope.config });
  return scope.kind === 'suite' ? [...base, '--suite', scope.suite] : base;
}

/** [scope] with its config file as the container sees it, through [toContainer] (spec S10, path mapping). */
export function scopeInContainer(scope: RunScope, toContainer: (hostPath: string) => string): RunScope {
  return scope.kind === 'group' || scope.kind === 'arguments' ? scope : { ...scope, config: toContainer(scope.config) };
}
