import { describe, expect, it } from 'vitest';
import { isTestoProject, namesTestoPackage } from '../../src/testo/testoProject';

describe('namesTestoPackage', () => {
  it('finds testo/testo in require or require-dev of composer.json', () => {
    expect(namesTestoPackage('composer.json', '{"require-dev": {"testo/testo": "^0.10"}}')).toBe(true);
    expect(namesTestoPackage('composer.json', '{"require": {"php": ">=8.1", "testo/testo": "*"}}')).toBe(true);
  });

  it('finds testo/testo among the packages of composer.lock', () => {
    expect(namesTestoPackage('composer.lock', '{"packages": [], "packages-dev": [{"name": "testo/testo"}]}')).toBe(true);
    expect(namesTestoPackage('composer.lock', '{"packages": [{"name": "testo/testo"}]}')).toBe(true);
  });

  it('does not take another package, a suggestion or a broken file for Testo', () => {
    expect(namesTestoPackage('composer.json', '{"require-dev": {"testo/testo-bridge": "*"}}')).toBe(false);
    expect(namesTestoPackage('composer.json', '{"suggest": {"testo/testo": "for tests"}}')).toBe(false);
    expect(namesTestoPackage('composer.lock', '{"packages": [{"name": "phpunit/phpunit"}]}')).toBe(false);
    expect(namesTestoPackage('composer.json', '{"require": ')).toBe(false);
    expect(namesTestoPackage('composer.json', '["testo/testo"]')).toBe(false);
  });
});

describe('isTestoProject', () => {
  const files = (texts: Record<string, string>) => (path: string): Promise<string | undefined> =>
    Promise.resolve(texts[path]);

  it('is a Testo project with a testo.php, without reading any file', async () => {
    const read = (): Promise<string | undefined> => Promise.reject(new Error('nothing to read'));
    expect(await isTestoProject({ configs: ['/w/testo.php'], installed: [], composerFiles: ['/w/composer.json'] }, read)).toBe(
      true,
    );
  });

  it('is a Testo project with testo/testo installed in vendor', async () => {
    expect(await isTestoProject({ configs: [], installed: ['/w/vendor/testo/testo/composer.json'], composerFiles: [] }, files({}))).toBe(
      true,
    );
  });

  it('is a Testo project when one of its composer files names testo/testo', async () => {
    const read = files({
      '/w/a/composer.json': '{"require": {"php": "^8.1"}}',
      '/w/b/composer.lock': '{"packages-dev": [{"name": "testo/testo"}]}',
    });
    expect(await isTestoProject({ configs: [], installed: [], composerFiles: ['/w/a/composer.json', '/w/b/composer.lock'] }, read)).toBe(
      true,
    );
  });

  it('is no Testo project for a PHP project without any of them, or with unreadable composer files', async () => {
    const read = files({ '/w/composer.json': '{"require-dev": {"phpunit/phpunit": "^11"}}' });
    expect(await isTestoProject({ configs: [], installed: [], composerFiles: ['/w/composer.json', '/w/gone/composer.lock'] }, read)).toBe(
      false,
    );
    expect(await isTestoProject({ configs: [], installed: [], composerFiles: [] }, read)).toBe(false);
  });
});
