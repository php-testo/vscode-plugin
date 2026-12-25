import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { configLines } from '../discovery/discoveryLog';
import { hiddenBy } from '../discovery/fileScope';
import type { DiscoveryRules } from '../discovery/findTests';
import type { ConfigReach } from '../discovery/runLenses';
import { configCandidateOf, configFileOf, isConfigPath, readTestoConfig, rulesForFile, type TestoSuites } from '../discovery/testoConfig';
import { normalizePath } from '../testo/locationHint';
import { runPathsOf } from './runPaths';
import { readFilesExclude, readSettings } from './settings';

/** Where discovery writes what it read and found: the Testo output channel. */
export type DiscoveryLog = Pick<vscode.LogOutputChannel, 'info' | 'trace' | 'warn' | 'error'>;

/** What the Testo config file of each workspace folder says, read once until {@link clear}. */
export class SuiteConfigs implements vscode.Disposable {
  private readonly configs = new Map<string, TestoSuites>();
  private readonly configFiles = new Map<string, string | undefined>();
  private readonly filesExclude = new Map<string, readonly string[]>();
  private readonly clearedEmitter = new vscode.EventEmitter<void>();
  /** Fires when the readings are forgotten, because a config file may have changed. */
  readonly onDidClear = this.clearedEmitter.event;

  constructor(
    private readonly parser: Parser,
    private readonly log: DiscoveryLog,
  ) {}

  /** Forgets every reading, so the next use reads the config files again. */
  clear(): void {
    this.configs.clear();
    this.configFiles.clear();
    this.filesExclude.clear();
    this.clearedEmitter.fire();
  }

  dispose(): void {
    this.clearedEmitter.dispose();
  }

  /** The config file of [folder] and the files its reading reached; undefined when the folder has none. */
  reachOf(folder: vscode.WorkspaceFolder): ConfigReach | undefined {
    const reached = this.of(folder).files;
    const configFile = this.configFiles.get(folder.uri.fsPath);
    return configFile === undefined ? undefined : { configFile, reached };
  }

  /**
   * The rules of the file at [path]; undefined outside every workspace folder and every suite location, and, when the
   * whole folder is scanned, for a file its `files.exclude` hides.
   */
  rulesFor(path: string): DiscoveryRules | undefined {
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path));
    return folder === undefined ? undefined : rulesForFile(path, this.of(folder), (file) => this.hidden(folder, file));
  }

  private hidden(folder: vscode.WorkspaceFolder, file: string): boolean {
    const key = folder.uri.fsPath;
    const globs = this.filesExclude.get(key) ?? readFilesExclude(folder.uri);
    this.filesExclude.set(key, globs);
    return hiddenBy(relative(folder.uri.fsPath, file), globs);
  }

  /** Whether [uri] is a file the suites were read from, or the file of its folder that is or may become the config. */
  isConfigFile(uri: vscode.Uri): boolean {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const candidates = folder === undefined ? [] : [candidateOf(folder)];
    return isConfigPath(uri.fsPath, candidates, [...this.configs.values()].flatMap((config) => config.files));
  }

  /** What the Testo config of [folder] says, logged when read. */
  of(folder: vscode.WorkspaceFolder): TestoSuites {
    const known = this.configs.get(folder.uri.fsPath);
    if (known !== undefined) {
      return known;
    }
    const paths = runPathsOf(folder, readSettings(folder.uri));
    const configFile = configFileOf({
      runDirectory: paths.cwd,
      ...(paths.config === undefined ? {} : { config: paths.config }),
      exists: existsSync,
    });
    const config = readTestoConfig({ runDirectory: paths.cwd, configFile, readFile, parser: this.parser });
    this.configs.set(folder.uri.fsPath, config);
    this.configFiles.set(folder.uri.fsPath, configFile);
    const reading = { folder: normalizePath(folder.uri.fsPath), runDirectory: normalizePath(paths.cwd), configFile, config };
    for (const line of configLines(reading)) {
      this.log.info(line);
    }
    return config;
  }
}

function candidateOf(folder: vscode.WorkspaceFolder): string {
  const paths = runPathsOf(folder, readSettings(folder.uri));
  return configCandidateOf({ runDirectory: paths.cwd, config: paths.config });
}

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}
