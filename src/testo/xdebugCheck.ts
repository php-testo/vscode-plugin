import { spawn } from 'node:child_process';
import type { XdebugCheck } from './debugRun';

/**
 * Runs `<php> --ri xdebug`: exit code 0 means Xdebug is loaded; any other code, that it is not.
 * [leading] goes before `--ri`, for an interpreter that needs a script first.
 */
export function checkXdebug(php: string, leading: readonly string[] = []): Promise<XdebugCheck> {
  return new Promise((resolve) => {
    let child;
    try {
      // spawn throws at once instead of emitting 'error' for some files, such as a .bat on Windows.
      child = spawn(php, [...leading, '--ri', 'xdebug'], { stdio: 'ignore' });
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
