import * as vscode from 'vscode';
import { filesExcludeGlobs } from '../discovery/fileScope';
import { toLogLevel, type LogLevel } from '../panel/model/logLevel';
import { readCommandPrefix, type CommandPrefixSetting } from '../testo/containerCommand';
import { debugPort } from '../testo/debugLaunch';
import { PathMapper, readPathMappings, type PathMappingSettings } from '../testo/pathMapping';
import { chosenPhp, profileSettings } from '../testo/profileRun';
import { readProfiles, type ProfilesRead } from '../testo/profiles';
import { readFolderFilter, type RunFilter } from '../testo/runPresets/activePreset';
import { stringRecord } from '../testo/jsonShape';

/** A named profile's run-time keys without `testo.` (spec S11, criterion 7); absent for a built-in profile. */
export type ProfileValues = Readonly<Record<string, unknown>>;

/** Reads `testo.<key>` of [scope], the profile's [values] over the folder's. */
export function settingReader(scope: vscode.Uri | undefined, values: ProfileValues = {}): (key: string) => unknown {
  const configuration = vscode.workspace.getConfiguration('testo', scope);
  return profileSettings((key) => configuration.get(key), values, process.platform === 'win32');
}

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
  /** `testo.env`: variables for every Testo process (spec S11, criterion 3). */
  readonly env: Readonly<Record<string, string>>;
  /** `testo.phpOptions`: PHP's arguments before the extension's own (spec S11, criterion 3). */
  readonly phpOptions: readonly string[];
  /** `testo.filter.*`: what a whole-folder run with no active preset sends (spec S20, criterion 2). */
  readonly filter: RunFilter;
}

/** The settings of [scope]; a run under a named profile gives its [values] (spec S11, criterion 7). */
export function readSettings(scope: vscode.Uri | undefined, values?: ProfileValues): TestoSettings {
  const configuration = { get: settingReader(scope, values) };
  const rawPrefix = configuration.get('commandPrefix');
  const commandPrefixSetting = { ...readCommandPrefix(rawPrefix), raw: rawPrefix };
  const settings: TestoSettings = {
    executable: nonEmptyString(configuration.get('executable')) ?? 'vendor/bin/testo',
    runnerOptions: stringArray(configuration.get('runnerOptions')) ?? ['-q', '-n', '--teamcity'],
    include: nonEmptyString(configuration.get('include')) ?? '**/*.php',
    exclude: nonEmptyString(configuration.get('exclude')) ?? '{**/vendor/**,**/node_modules/**,**/.git/**}',
    commandPrefix: commandPrefixSetting.prefix,
    commandPrefixSetting,
    pathMappings: mappingsOf(configuration.get('pathMappings'), scope),
    env: stringRecord(configuration.get('env')),
    phpOptions: stringArray(configuration.get('phpOptions')) ?? [],
    filter: readFolderFilter(configuration.get),
  };
  const config = nonEmptyString(configuration.get('config'));
  const cwd = nonEmptyString(configuration.get('cwd'));
  const php = chosenPhp(values?.['php'], setByUser(vscode.workspace.getConfiguration('testo', scope).inspect<unknown>('php')));
  return {
    ...settings,
    ...(php === undefined ? {} : { php }),
    ...(config === undefined ? {} : { config }),
    ...(cwd === undefined ? {} : { cwd }),
  };
}

/** The `files.exclude` globs of [scope] that always hide. */
export function readFilesExclude(scope: vscode.Uri): string[] {
  return filesExcludeGlobs(vscode.workspace.getConfiguration('files', scope).get<unknown>('exclude'));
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

/** `testo.profiles` from the user and the workspace list of `inspect()` together (spec S11, criterion 5). */
export function readProfilesSetting(): ProfilesRead {
  const inspected = vscode.workspace.getConfiguration('testo').inspect<unknown>('profiles');
  return readProfiles({ user: inspected?.globalValue, workspace: inspected?.workspaceValue });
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

/**
 * The `testo.pathMappings` of every workspace folder, for a path whose folder is not known (spec S10, criterion 15),
 * with a named profile's [values] over them (spec S11, criterion 7).
 */
export function folderMappers(values?: ProfileValues): PathMapper[] {
  return (vscode.workspace.workspaceFolders ?? []).map(
    (folder) => new PathMapper(readSettings(folder.uri, values).pathMappings.mappings, process.platform === 'win32'),
  );
}
