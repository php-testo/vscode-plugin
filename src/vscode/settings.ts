import * as vscode from 'vscode';
import { toLogLevel, type LogLevel } from '../panel/model/logLevel';
import { debugPort } from '../testo/debugLaunch';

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

const MIN_LOG_LEVEL = 'console.minLogLevel';

/** `testo.console.minLogLevel`, checked: the default level for a value that names none (spec S4, criterion 36). */
export function readMinLogLevel(): LogLevel {
  return toLogLevel(vscode.workspace.getConfiguration('testo').get<unknown>(MIN_LOG_LEVEL));
}

/** Stores the level the user picked in the panel as a user setting. */
export function storeMinLogLevel(level: LogLevel): Thenable<void> {
  return vscode.workspace.getConfiguration('testo').update(MIN_LOG_LEVEL, level, vscode.ConfigurationTarget.Global);
}

/** Whether a configuration change touches `testo.console.minLogLevel`. */
export function affectsMinLogLevel(event: vscode.ConfigurationChangeEvent): boolean {
  return event.affectsConfiguration(`testo.${MIN_LOG_LEVEL}`);
}

/** The port of debug runs (`testo.debug.port`, scope `window`): one for every folder of the workspace. */
export function readDebugPort(): number {
  return debugPort(vscode.workspace.getConfiguration('testo').get<unknown>('debug.port'));
}
