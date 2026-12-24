import * as vscode from 'vscode';
import { toLogLevel, type LogLevel } from '../panel/model/logLevel';
import { readCommandPrefix, type CommandPrefixSetting } from '../testo/containerCommand';
import { debugPort } from '../testo/debugLaunch';
import { PathMapper, readPathMappings, type PathMappingSettings } from '../testo/pathMapping';

/** The `testo.*` settings of one workspace folder, checked once where they are read. */
export interface TestoSettings {
  /** `testo.php` where the user set it; without it the interpreter is looked up (`src/testo/phpBinary.ts`). */
  readonly php?: string;
  /** The Testo script, relative to the workspace folder or absolute. */
  readonly executable: string;
  readonly config?: string;
  readonly cwd?: string;
  readonly runnerOptions: readonly string[];
  readonly include: string;
  readonly exclude: string;
  /** `testo.commandPrefix`; empty when not set (spec S10). */
  readonly commandPrefix: readonly string[];
  /** `testo.commandPrefix` as checked, with the raw value its warning is keyed on. */
  readonly commandPrefixSetting: CommandPrefixSetting & { readonly raw: unknown };
  /** `testo.pathMappings`, checked, with the raw value the warnings are keyed on. */
  readonly pathMappings: PathMappingSettings & { readonly raw: unknown };
}

export function readSettings(scope: vscode.Uri | undefined): TestoSettings {
  const configuration = vscode.workspace.getConfiguration('testo', scope);
  const rawPrefix = configuration.get<unknown>('commandPrefix');
  const commandPrefixSetting = { ...readCommandPrefix(rawPrefix), raw: rawPrefix };
  const settings: TestoSettings = {
    executable: nonEmptyString(configuration.get<unknown>('executable')) ?? 'vendor/bin/testo',
    runnerOptions: stringArray(configuration.get<unknown>('runnerOptions')) ?? ['-q', '-n', '--teamcity'],
    include: nonEmptyString(configuration.get<unknown>('include')) ?? '**/*.php',
    exclude: nonEmptyString(configuration.get<unknown>('exclude')) ?? '{**/vendor/**,**/node_modules/**,**/.git/**}',
    commandPrefix: commandPrefixSetting.prefix,
    commandPrefixSetting,
    pathMappings: mappingsOf(configuration.get<unknown>('pathMappings'), scope),
  };
  const config = nonEmptyString(configuration.get<unknown>('config'));
  const cwd = nonEmptyString(configuration.get<unknown>('cwd'));
  const php = nonEmptyString(setByUser(configuration.inspect<unknown>('php')));
  return {
    ...settings,
    ...(php === undefined ? {} : { php }),
    ...(config === undefined ? {} : { config }),
    ...(cwd === undefined ? {} : { cwd }),
  };
}

function mappingsOf(raw: unknown, scope: vscode.Uri | undefined): PathMappingSettings & { readonly raw: unknown } {
  return { ...readPathMappings(raw, scope?.fsPath ?? '', process.platform === 'win32'), raw };
}

/** The value of a setting where the user set it, ignoring its default. */
function setByUser(inspected: ReturnType<vscode.WorkspaceConfiguration['inspect']>): unknown {
  return inspected?.workspaceFolderValue ?? inspected?.workspaceValue ?? inspected?.globalValue;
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

/** The `testo.pathMappings` of every workspace folder, for a path whose folder is not known (spec S10, criterion 15). */
export function folderMappers(): PathMapper[] {
  return (vscode.workspace.workspaceFolders ?? []).map(
    (folder) => new PathMapper(readSettings(folder.uri).pathMappings.mappings, process.platform === 'win32'),
  );
}
