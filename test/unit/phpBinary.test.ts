import { afterEach, describe, expect, it, vi } from 'vitest';
import { choosePhp, DEVSENSE_TIMEOUT_MS, describePhp, phpOnPath, type PhpLookup } from '../../src/testo/phpBinary';

const none: PhpLookup = {
  prefixed: false,
  testoSetting: undefined,
  devsense: undefined,
  executablePath: undefined,
  validateExecutablePath: undefined,
  debugExecutablePath: undefined,
};

describe('choosePhp', () => {
  it('takes php from the PATH when nothing names an interpreter', async () => {
    expect(await choosePhp(none)).toEqual({ php: 'php', source: 'PATH' });
  });

  it('keeps testo.php first, without asking DEVSENSE PHP Tools', async () => {
    let asked = false;
    const lookup: PhpLookup = {
      ...none,
      testoSetting: 'C:\\php\\php-8.4\\php.exe',
      devsense: () => {
        asked = true;
        return Promise.resolve('C:\\php\\php-8.1\\php.exe');
      },
      executablePath: '/usr/bin/php8.2',
    };
    expect(await choosePhp(lookup)).toEqual({ php: 'C:\\php\\php-8.4\\php.exe', source: 'testo.php' });
    expect(asked).toBe(false);
  });

  it('takes the binary of DEVSENSE PHP Tools before the php.* settings', async () => {
    const lookup: PhpLookup = {
      ...none,
      devsense: () => Promise.resolve('/opt/php/8.3/bin/php'),
      executablePath: '/usr/bin/php8.2',
      validateExecutablePath: '/usr/bin/php8.1',
    };
    expect(await choosePhp(lookup)).toEqual({ php: '/opt/php/8.3/bin/php', source: 'DEVSENSE PHP Tools' });
  });

  it('goes on to php.executablePath when DEVSENSE PHP Tools fails, and says why', async () => {
    const lookup: PhpLookup = {
      ...none,
      devsense: () => Promise.reject(new Error('phpBin is not a function')),
      executablePath: '/usr/bin/php8.2',
    };
    expect(await choosePhp(lookup)).toEqual({
      php: '/usr/bin/php8.2',
      source: 'php.executablePath',
      devsenseFailure: 'phpBin is not a function',
    });
  });

  describe('with a DEVSENSE PHP Tools that does not answer', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('goes on to the settings after DEVSENSE_TIMEOUT_MS, and says why', async () => {
      vi.useFakeTimers();
      const lookup: PhpLookup = { ...none, devsense: () => new Promise(() => undefined), executablePath: '/usr/bin/php8.2' };
      const chosen = choosePhp(lookup);
      await vi.advanceTimersByTimeAsync(DEVSENSE_TIMEOUT_MS);
      expect(await chosen).toEqual({
        php: '/usr/bin/php8.2',
        source: 'php.executablePath',
        devsenseFailure: 'no answer in 3 s',
      });
    });

    it('takes an answer that comes before the limit', async () => {
      vi.useFakeTimers();
      const lookup: PhpLookup = {
        ...none,
        devsense: () => new Promise((resolve) => setTimeout(() => { resolve('/opt/php/bin/php'); }, DEVSENSE_TIMEOUT_MS - 1)),
      };
      const chosen = choosePhp(lookup);
      await vi.advanceTimersByTimeAsync(DEVSENSE_TIMEOUT_MS);
      expect(await chosen).toEqual({ php: '/opt/php/bin/php', source: 'DEVSENSE PHP Tools' });
    });
  });

  it('goes on when DEVSENSE PHP Tools gives no usable path', async () => {
    for (const answer of [undefined, '', '  ', 42, { path: '/usr/bin/php' }]) {
      const lookup: PhpLookup = { ...none, devsense: () => Promise.resolve(answer), validateExecutablePath: '/usr/bin/php8.1' };
      expect(await choosePhp(lookup)).toEqual({ php: '/usr/bin/php8.1', source: 'php.validate.executablePath' });
    }
  });

  it('takes php.validate.executablePath, then php.debug.executablePath', async () => {
    expect(await choosePhp({ ...none, validateExecutablePath: '/a/php', debugExecutablePath: '/b/php' })).toEqual({
      php: '/a/php',
      source: 'php.validate.executablePath',
    });
    expect(await choosePhp({ ...none, debugExecutablePath: '/b/php' })).toEqual({ php: '/b/php', source: 'php.debug.executablePath' });
  });

  it('skips settings that are empty or not strings, and trims the rest', async () => {
    const lookup: PhpLookup = {
      ...none,
      testoSetting: ' ',
      executablePath: 7,
      validateExecutablePath: ['php'],
      debugExecutablePath: '  /b/php  ',
    };
    expect(await choosePhp(lookup)).toEqual({ php: '/b/php', source: 'php.debug.executablePath' });
  });

  it('under a command prefix looks at no binary of the host: testo.php, else php of the container', async () => {
    const host: PhpLookup = {
      ...none,
      prefixed: true,
      devsense: () => Promise.reject(new Error('must not be called')),
      executablePath: 'C:\\php\\php.exe',
      validateExecutablePath: 'C:\\php\\php.exe',
      debugExecutablePath: 'C:\\php\\php.exe',
    };
    expect(await choosePhp(host)).toEqual({ php: 'php', source: 'PATH' });
    expect(await choosePhp({ ...host, testoSetting: '/usr/local/bin/php' })).toEqual({ php: '/usr/local/bin/php', source: 'testo.php' });
  });
});

describe('describePhp', () => {
  it('names the binary and where it came from', () => {
    expect(describePhp('/w/app', { php: '/usr/bin/php8.2', source: 'php.executablePath' })).toBe(
      'PHP for /w/app: /usr/bin/php8.2 (from php.executablePath)',
    );
    expect(describePhp('/w/app', { php: 'php', source: 'PATH' })).toBe('PHP for /w/app: php (from the PATH)');
  });
});

describe('phpOnPath (S12 criterion 19, «Detected: <path>»)', () => {
  const files = new Set(['/usr/local/bin/php', 'C:\\php\\php.exe', 'C:\\tools\\php.bat']);
  const isFile = (path: string): boolean => files.has(path);

  it('finds php in the first PATH directory that holds it', () => {
    expect(phpOnPath({ path: '/usr/bin:/usr/local/bin', platform: 'linux', isFile })).toBe('/usr/local/bin/php');
  });

  it('on Windows tries the PATHEXT extensions in order, folders split at «;»', () => {
    expect(phpOnPath({ path: 'C:\\tools;C:\\php', pathExt: '.EXE;.BAT', platform: 'win32', isFile })).toBe('C:\\tools\\php.bat');
    expect(phpOnPath({ path: 'C:\\tools;C:\\php', pathExt: '.EXE', platform: 'win32', isFile })).toBe('C:\\php\\php.exe');
  });

  it('finds nothing when no directory holds php', () => {
    expect(phpOnPath({ path: '/usr/bin', platform: 'linux', isFile })).toBeUndefined();
    expect(phpOnPath({ path: undefined, platform: 'linux', isFile })).toBeUndefined();
  });
});
