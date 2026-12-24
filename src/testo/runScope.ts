import * as path from 'node:path';
import { baseArguments, type CommandOptions } from './commandLine';
import { normalizePath } from './locationHint';

/**
 * What a run from a CodeLens selects instead of test items (spec S2, criteria 29–31): the tests of some groups
 * wherever they are, one suite of a config file, or all of a config file.
 */
export type RunScope =
  | { readonly kind: 'group'; readonly groups: readonly string[] }
  | { readonly kind: 'suite'; readonly config: string; readonly suite: string }
  | { readonly kind: 'config'; readonly config: string };

/** What a lens for [scope] says, and the name of the test run it starts. */
export function scopeTitle(scope: RunScope): string {
  switch (scope.kind) {
    case 'group':
      return `Run group ${scope.groups.join(', ')}`;
    case 'suite':
      return `Run suite ${scope.suite}`;
    case 'config':
      return 'Run all';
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
  }
}

/**
 * The arguments of the one Testo process that runs [scope], with no path or filter. A suite or config scope names its
 * own config file in place of the configured one.
 */
export function scopeInvocation(scope: RunScope, options: CommandOptions): string[] {
  if (scope.kind === 'group') {
    // One `--group` per name: Testo ORs repeated flags (IDEA `TestoCommandLine.kt` selectionArguments).
    return [...baseArguments(options), ...scope.groups.flatMap((group) => ['--group', group])];
  }
  const base = baseArguments({ ...options, config: scope.config });
  return scope.kind === 'suite' ? [...base, '--suite', scope.suite] : base;
}

/** [scope] with its config file as the container sees it, through [toContainer] (spec S10, path mapping). */
export function scopeInContainer(scope: RunScope, toContainer: (hostPath: string) => string): RunScope {
  return scope.kind === 'group' ? scope : { ...scope, config: toContainer(scope.config) };
}
