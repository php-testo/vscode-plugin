import * as vscode from 'vscode';
import { choosePhp, describePhp } from '../testo/phpBinary';
import type { TestoSettings } from './settings';
import type { DiscoveryLog } from './suiteConfigs';

const DEVSENSE_PHP_TOOLS = 'devsense.phptools-vscode';

/** Finds the PHP binary of a folder's runs, and says in the «Testo» output channel which one and where from. */
export class PhpLocator {
  /** The last line written for each folder, so that a line is written only when the choice changes. */
  private readonly told = new Map<string, string>();

  constructor(private readonly log?: Pick<DiscoveryLog, 'info' | 'warn'>) {}

  async binaryOf(folder: vscode.WorkspaceFolder, settings: TestoSettings): Promise<string> {
    const php = vscode.workspace.getConfiguration('php', folder.uri);
    const chosen = await choosePhp({
      prefixed: settings.commandPrefix.length > 0,
      testoSetting: settings.php,
      devsense: devsensePhpBin(),
      executablePath: php.get<unknown>('executablePath'),
      validateExecutablePath: php.get<unknown>('validate.executablePath'),
      debugExecutablePath: php.get<unknown>('debug.executablePath'),
    });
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
