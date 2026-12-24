import type { FoundTests } from './findTests';
import type { DuplicateClass } from './symbols';
import type { SuiteScope, TestoSuites } from './testoConfig';

/** Where a workspace folder's discovery starts from, for {@link configLines}. */
export interface ConfigReading {
  readonly folder: string;
  readonly runDirectory: string;
  /** The config file, undefined when there is none. */
  readonly configFile: string | undefined;
  readonly config: TestoSuites;
}

/** The lines that say where a folder's tests are looked for: its run directory, config file and suite locations. */
export function configLines(reading: ConfigReading): string[] {
  const { suites } = reading.config;
  return [
    `Folder ${reading.folder}, run directory ${reading.runDirectory}`,
    reading.configFile === undefined ? 'Config file: none' : `Config file ${reading.configFile}`,
    ...(suites === undefined
      ? ['Suites: not readable without running PHP; every PHP file of the folder is scanned']
      : suites.map((suite, index) => `Suite ${String(index + 1)}: ${suiteText(suite)}`)),
  ];
}

function suiteText(suite: SuiteScope): string {
  const excluded = suite.exclude.length === 0 ? '' : `, excluding ${suite.exclude.join(', ')}`;
  const plugins = [
    ...(suite.rules.convention === undefined ? [] : ['naming convention']),
    ...(suite.rules.rectorFixtures === true ? ['Rector fixtures'] : []),
  ];
  return `${suite.include.join(', ')}${excluded}${plugins.length === 0 ? '' : ` (${plugins.join(', ')})`}`;
}

/** How many files of a folder discovery reads. */
export function scanLine(folder: string, count: number): string {
  return `${folder}: ${String(count)} PHP ${count === 1 ? 'file' : 'files'} to scan`;
}

/** The tests found in [path]; [found] is undefined for a file outside every suite location. */
export function fileLine(path: string, found: FoundTests | undefined): string {
  if (found === undefined) {
    return `${path}: outside every suite location, not scanned for tests`;
  }
  const names = [
    ...found.classes.flatMap((cls) => (cls.methods.length === 0 ? [cls.fqn] : cls.methods.map((method) => `${cls.fqn}::${method.name}`))),
    ...found.functions.map((fn) => fn.fqn),
  ];
  return names.length === 0 ? `${path}: no tests` : `${path}: ${String(names.length)} ${names.length === 1 ? 'test' : 'tests'}: ${names.join(', ')}`;
}

/** [what] went wrong, with the message of [error]. */
export function errorLine(what: string, error: unknown): string {
  return `${what}: ${error instanceof Error ? error.message : String(error)}`;
}

/** The warning for a class name two files declare (spec S2, criterion 26). */
export function duplicateLine(duplicate: DuplicateClass): string {
  return `Class ${duplicate.fqn} is declared in ${duplicate.first} and in ${duplicate.other}; discovery follows ${duplicate.first}.`;
}
