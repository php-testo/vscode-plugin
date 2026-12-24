import { existsSync, readFileSync } from 'node:fs';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { configLines } from '../discovery/discoveryLog';
import type { DiscoveryRules } from '../discovery/findTests';
import { configFileOf, readTestoConfig, rulesForFile, type TestoSuites } from '../discovery/testoConfig';
import { normalizePath } from '../testo/locationHint';
import { runPathsOf } from './runPaths';
import { readSettings } from './settings';

/** Where discovery writes what it read and found: the Testo output channel. */
export type DiscoveryLog = Pick<vscode.LogOutputChannel, 'info' | 'trace' | 'warn' | 'error'>;

/** What the Testo config file of each workspace folder says, read once until {@link clear}. */
export class SuiteConfigs {
  private readonly configs = new Map<string, TestoSuites>();

  constructor(
    private readonly parser: Parser,
    private readonly log: DiscoveryLog,
  ) {}

  /** Forgets every reading, so the next use reads the config files again. */
  clear(): void {
    this.configs.clear();
  }

  /** The rules of the file at [path]; undefined outside every workspace folder and every suite location. */
  rulesFor(path: string): DiscoveryRules | undefined {
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path));
    return folder === undefined ? undefined : rulesForFile(path, this.of(folder));
  }

  /** Whether [uri] is a file the suites were read from, or a `testo.php` that may become the config file. */
  isConfigFile(uri: vscode.Uri): boolean {
    const path = normalizePath(uri.fsPath);
    return path.endsWith('/testo.php') || [...this.configs.values()].some((config) => config.files.includes(path));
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
    const reading = { folder: normalizePath(folder.uri.fsPath), runDirectory: normalizePath(paths.cwd), configFile, config };
    for (const line of configLines(reading)) {
      this.log.info(line);
    }
    return config;
  }
}

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}
