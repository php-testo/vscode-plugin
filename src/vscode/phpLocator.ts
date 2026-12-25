import * as vscode from 'vscode';
import { statSync } from 'node:fs';
import { choosePhp, describePhp, phpOnPath, type PhpLookup } from '../testo/phpBinary';
import { readSettings, type TestoSettings } from './settings';
import type { DiscoveryLog } from './suiteConfigs';

const DEVSENSE_PHP_TOOLS = 'devsense.phptools-vscode';

/** Finds the PHP binary of a folder's runs, and says in the «Testo» output channel which one and where from. */
export class PhpLocator {
  /** The last line written for each folder, so that a line is written only when the choice changes. */
  private readonly told = new Map<string, string>();

  constructor(private readonly log?: Pick<DiscoveryLog, 'info' | 'warn'>) {}

  async binaryOf(folder: vscode.WorkspaceFolder, settings: TestoSettings): Promise<string> {
    const chosen = await choosePhp(lookupOf(folder, settings, settings.php));
    const line = describePhp(folder.uri.fsPath, chosen);
    const failure = chosen.devsenseFailure === undefined ? undefined : `DEVSENSE PHP Tools gave no PHP: ${chosen.devsenseFailure}`;
    if (this.told.get(folder.uri.fsPath) !== `${line}\n${failure ?? ''}`) {
      this.told.set(folder.uri.fsPath, `${line}\n${failure ?? ''}`);
      if (failure !== undefined) {
        this.log?.warn(failure);
      }
      this.log?.info(line);
    }
    return chosen.php;
  }

  /**
   * The PHP a run of [folder] would use if `testo.php` were empty, for «Detected: <path>» (spec S12, criterion 19):
   * `php` from the `PATH` as the file it names, undefined when the `PATH` has none. Nothing is written to the log.
   */
  async detected(folder: vscode.WorkspaceFolder): Promise<string | undefined> {
    const settings = readSettings(folder.uri);
    const chosen = await choosePhp(lookupOf(folder, settings, undefined));
    if (chosen.source !== 'PATH' || settings.commandPrefix.length > 0) {
      return chosen.php;
    }
    return phpOnPath({
      path: process.env['PATH'],
      pathExt: process.env['PATHEXT'],
      platform: process.platform,
      isFile: (path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true,
    });
  }
}

function lookupOf(folder: vscode.WorkspaceFolder, settings: TestoSettings, testoSetting: unknown): PhpLookup {
  const php = vscode.workspace.getConfiguration('php', folder.uri);
  return {
    prefixed: settings.commandPrefix.length > 0,
    testoSetting,
    devsense: devsensePhpBin(),
    executablePath: php.get<unknown>('executablePath'),
    validateExecutablePath: php.get<unknown>('validate.executablePath'),
    debugExecutablePath: php.get<unknown>('debug.executablePath'),
  };
}

/** `phpBin()` from the `activate()` export of DEVSENSE PHP Tools, when that extension is installed. */
function devsensePhpBin(): (() => Promise<unknown>) | undefined {
  const extension = vscode.extensions.getExtension<unknown>(DEVSENSE_PHP_TOOLS);
  if (extension === undefined) {
    return undefined;
  }
  return async () => {
    const api = await extension.activate();
    if (typeof api !== 'object' || api === null || !('phpBin' in api) || typeof api.phpBin !== 'function') {
      throw new Error('its API has no phpBin()');
    }
    const phpBin = api.phpBin as (this: object) => unknown;
    return await phpBin.call(api);
  };
}
