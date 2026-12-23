import { describe, expect, it } from 'vitest';
import { workingDirectory } from '../../src/testo/workingDirectory';

function existing(...paths: string[]): (path: string) => boolean {
  return (path) => paths.includes(path);
}

describe('workingDirectory', () => {
  const base = { workspaceFolder: '/w', executable: '/w/vendor/bin/testo' };

  it('takes the directory the user set, relative to the workspace folder', () => {
    expect(workingDirectory({ ...base, cwd: 'app', exists: existing() })).toBe('/w/app');
    expect(workingDirectory({ ...base, cwd: '/elsewhere', exists: existing() })).toBe('/elsewhere');
  });

  it('takes the directory of a configuration file named testo.php', () => {
    expect(workingDirectory({ ...base, config: 'conf/testo.php', exists: existing('/w/composer.json') })).toBe('/w/conf');
  });

  it('ignores the directory of a configuration file with another name', () => {
    expect(workingDirectory({ ...base, config: 'conf/other.php', exists: existing('/w/composer.json') })).toBe('/w');
  });

  it('walks up from the executable to the first folder with testo.php or composer.json', () => {
    const executable = '/w/app/vendor/bin/testo';
    expect(workingDirectory({ ...base, executable, exists: existing('/w/app/composer.json', '/w/composer.json') })).toBe(
      '/w/app',
    );
    expect(workingDirectory({ ...base, executable, exists: existing('/w/app/vendor/testo.php') })).toBe('/w/app/vendor');
  });

  it('falls back to the workspace folder', () => {
    expect(workingDirectory({ ...base, exists: existing() })).toBe('/w');
    expect(workingDirectory({ ...base, executable: '/opt/testo/bin/testo', exists: existing('/opt/testo/composer.json') })).toBe(
      '/w',
    );
  });
});
