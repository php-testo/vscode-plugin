import * as vscode from 'vscode';

/** The `testo.*` settings of one workspace folder, checked once where they are read. */
export interface TestoSettings {
  /** The PHP interpreter (`testo.php`). */
  readonly php: string;
  /** The Testo script, relative to the workspace folder or absolute. */
  readonly executable: string;
  readonly config?: string;
  readonly cwd?: string;
  readonly runnerOptions: readonly string[];
  readonly include: string;
  readonly exclude: string;
}

export function readSettings(scope: vscode.Uri | undefined): TestoSettings {
  const configuration = vscode.workspace.getConfiguration('testo', scope);
  const settings: TestoSettings = {
    php: nonEmptyString(configuration.get<unknown>('php')) ?? 'php',
    executable: nonEmptyString(configuration.get<unknown>('executable')) ?? 'vendor/bin/testo',
    runnerOptions: stringArray(configuration.get<unknown>('runnerOptions')) ?? ['-q', '-n', '--teamcity'],
    include: nonEmptyString(configuration.get<unknown>('include')) ?? '**/*.php',
    exclude: nonEmptyString(configuration.get<unknown>('exclude')) ?? '{**/vendor/**,**/node_modules/**,**/.git/**}',
  };
  const config = nonEmptyString(configuration.get<unknown>('config'));
  const cwd = nonEmptyString(configuration.get<unknown>('cwd'));
  return {
    ...settings,
    ...(config === undefined ? {} : { config }),
    ...(cwd === undefined ? {} : { cwd }),
  };
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;
}
