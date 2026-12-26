import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnFile, windowsCommand, type CommandHost } from '../../src/testo/spawnFile';

// #628: `testo.php` set to a `.bat` wrapper (`C:\bin\php84.bat`) started no test: since CVE-2024-27980 Node refuses to
// spawn a `.bat` or `.cmd` without a shell (EINVAL). The round trip below runs a real wrapper through cmd.exe, so the
// expected arguments are what the wrapped program receives, not what the code computes.

/** What the wrapped program printed: its arguments as JSON. */
function run(file: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<{ readonly out: string; readonly code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawnFile(file, args, { cwd: tmpdir(), ...(env === undefined ? {} : { env }) });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      out += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => { resolve({ out, code }); });
  });
}

describe.runIf(process.platform === 'win32')('spawnFile with a .bat or .cmd wrapper on Windows (#628)', () => {
  let folder: string;
  const echo = (dir: string): string => path.join(dir, 'echo.js');

  beforeAll(() => {
    folder = path.join(mkdtempSync(path.join(tmpdir(), 'testo-bat-')), 'with space & (parens)');
    mkdirSync(folder, { recursive: true });
    writeFileSync(echo(folder), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
    // A wrapper like the person's: it calls the real binary with %*.
    for (const name of ['php84.bat', 'php84.cmd']) {
      writeFileSync(path.join(folder, name), `@echo off\r\n"${process.execPath}" "%~dp0echo.js" %*\r\n`);
    }
  });

  afterAll(() => {
    rmSync(path.dirname(folder), { recursive: true, force: true });
  });

  it('runs the wrapper and passes plain arguments', async () => {
    for (const name of ['php84.bat', 'php84.cmd']) {
      const result = await run(path.join(folder, name), ['vendor/bin/testo', '--teamcity', '--path=tests/Unit']);
      expect(result).toEqual({ out: JSON.stringify(['vendor/bin/testo', '--teamcity', '--path=tests/Unit']), code: 0 });
    }
  });

  it('keeps arguments with spaces, quotes and cmd.exe special characters intact', async () => {
    const args = ['with space', 'a "quoted" word', 'amp&pipe|less<more>', 'paren(s)', 'caret^', 'trailing\\', 'back\\"slash', 'pct%PATH%', 'bang!', '-dxdebug.mode=debug,coverage;x', ''];
    const result = await run(path.join(folder, 'php84.bat'), args);
    expect(JSON.parse(result.out)).toEqual(args);
  });

  it('passes an argument with a quote and a cmd.exe special character on alone, though the wrapper parses it again with %*', async () => {
    const injections = ['a"&echo INJECTED&"b', '--filter=x"|whoami|"', 'x"', '"'];
    for (const arg of injections) {
      const result = await run(path.join(folder, 'php84.bat'), [arg, 'next']);
      expect(result).toEqual({ out: JSON.stringify([arg, 'next']), code: 0 });
    }
    const all = await run(path.join(folder, 'php84.bat'), injections);
    expect(JSON.parse(all.out)).toEqual(injections);
  });

  it('finds a bare command name on the PATH of the environment given, a .bat as the shell would (php on the PATH as C:\\bin\\php.bat)', async () => {
    const rest = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'path'));
    const result = await run('php84', ['with space', 'a&b'], { ...rest, Path: `${folder};${process.env['PATH'] ?? ''}` });
    expect(result).toEqual({ out: JSON.stringify(['with space', 'a&b']), code: 0 });
  });

  it('fails to start a .bat that does not exist, instead of running cmd.exe on it, which answers in the OEM code page and exits with 1', async () => {
    await expect(run(path.join(folder, 'missing.bat'), ['-v'])).rejects.toThrow(/^spawn /);
  });

  it('fails to start a wrapper with an argument that holds a line break, instead of passing a cut command line', () => {
    expect(() => spawnFile(path.join(folder, 'php84.bat'), ['a\nb', 'next'])).toThrow('an argument contains a line break');
  });

  it('runs the wrapper given with forward slashes', async () => {
    const result = await run(path.join(folder, 'php84.bat').replace(/\\/g, '/'), ['-v']);
    expect(JSON.parse(result.out)).toEqual(['-v']);
  });
});

const CMD = 'C:\\Windows\\system32\\cmd.exe';
const windows = (found: Readonly<Record<string, string>> = {}): CommandHost => ({ platform: 'win32', comSpec: CMD, onPath: (name) => found[name], isFile: () => true });

describe('windowsCommand (#628)', () => {
  it('leaves an executable, and any file off Windows, as it is', () => {
    expect(windowsCommand('C:\\php\\php.exe', ['-m'], windows())).toEqual({ file: 'C:\\php\\php.exe', args: ['-m'] });
    expect(windowsCommand('/usr/bin/php.bat', ['-m'], { platform: 'linux', comSpec: undefined, onPath: () => '/usr/bin/php.bat', isFile: () => true })).toEqual({ file: '/usr/bin/php.bat', args: ['-m'] });
  });

  it('runs a bare name the PATH resolves to a .bat or .cmd through ComSpec, and leaves one it resolves to an executable or not at all', () => {
    const command = windowsCommand('php', ['-m'], windows({ php: 'C:\\bin\\php.bat' }));
    expect(command).toMatchObject({ file: CMD, verbatim: true });
    expect(command.args[3]).toContain('C:\\bin\\php.bat');
    expect(windowsCommand('php', ['-m'], windows({ php: 'C:\\php\\php.exe' }))).toEqual({ file: 'php', args: ['-m'] });
    expect(windowsCommand('php', ['-m'], windows())).toEqual({ file: 'php', args: ['-m'] });
  });

  it('starts a .bat or .cmd that is not a file as it is, so the spawn fails', () => {
    expect(windowsCommand('C:\\bin\\missing.bat', ['-m'], { ...windows(), isFile: () => false })).toEqual({ file: 'C:\\bin\\missing.bat', args: ['-m'] });
  });

  it('refuses an argument with a line break when it runs through cmd.exe, which would end the command line there and drop the rest', () => {
    for (const arg of ['a\nb', 'a\rb', 'a\r\n&echo INJECTED']) {
      expect(() => windowsCommand('C:\\bin\\php.bat', ['vendor/bin/testo', arg], windows())).toThrow(new Error('an argument contains a line break'));
    }
    expect(windowsCommand('C:\\php\\php.exe', ['a\nb'], windows())).toEqual({ file: 'C:\\php\\php.exe', args: ['a\nb'] });
  });

  it('looks up only a bare name: a path is taken as given', () => {
    expect(windowsCommand('bin\\php', ['-m'], windows({ 'bin\\php': 'C:\\x\\php.bat' }))).toEqual({ file: 'bin\\php', args: ['-m'] });
  });

  it('runs a .bat or .cmd file through ComSpec with verbatim arguments, whatever the case of its extension', () => {
    for (const file of ['C:\\bin\\php84.bat', 'C:\\bin\\PHP.CMD']) {
      const command = windowsCommand(file, ['-m'], windows());
      expect(command.file).toBe(CMD);
      expect(command.args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
      expect(command.verbatim).toBe(true);
    }
    expect(windowsCommand('C:\\bin\\php84.bat', [], { ...windows(), comSpec: undefined }).file).toBe('cmd.exe');
  });
});
