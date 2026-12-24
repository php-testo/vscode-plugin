import { spawn } from 'node:child_process';
import type { XdebugCheck } from './debugRun';

/**
 * Runs `<php> --ri xdebug`: exit code 0 means Xdebug is loaded; any other code, that it is not.
 * [leading] goes before `--ri`: PHP's options, or a script an interpreter needs first; [environment] is the child's whole
 * environment, absent to inherit the extension's own.
 */
export function checkXdebug(
  php: string,
  leading: readonly string[] = [],
  environment?: Readonly<Record<string, string | undefined>>,
): Promise<XdebugCheck> {
  return new Promise((resolve) => {
    let child;
    try {
      // spawn throws at once instead of emitting 'error' for some files, such as a .bat on Windows.
      child = spawn(php, [...leading, '--ri', 'xdebug'], { stdio: 'ignore', ...(environment === undefined ? {} : { env: environment }) });
    } catch {
      resolve('cannotStart');
      return;
    }
    child.on('error', () => {
      resolve('cannotStart');
    });
    child.on('close', (code) => {
      resolve(code === 0 ? 'loaded' : 'missing');
    });
  });
}
