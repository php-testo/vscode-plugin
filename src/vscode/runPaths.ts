import { existsSync } from 'node:fs';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import { workingDirectory } from '../testo/workingDirectory';
import type { TestoSettings } from './settings';

/** Where Testo runs for one workspace folder: its script, the configured config file and the run directory. */
export interface RunPaths {
  readonly executable: string;
  /** The `testo.config` setting, absolute; undefined when not set. */
  readonly config?: string;
  readonly cwd: string;
}

export function runPathsOf(folder: vscode.WorkspaceFolder, settings: TestoSettings): RunPaths {
  const executable = path.resolve(folder.uri.fsPath, settings.executable);
  const config = settings.config === undefined ? undefined : path.resolve(folder.uri.fsPath, settings.config);
  const cwd = workingDirectory({
    workspaceFolder: folder.uri.fsPath,
    executable,
    ...(settings.cwd === undefined ? {} : { cwd: settings.cwd }),
    ...(config === undefined ? {} : { config }),
    exists: existsSync,
  });
  return { executable, cwd, ...(config === undefined ? {} : { config }) };
}
