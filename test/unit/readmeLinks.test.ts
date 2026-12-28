import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../..');

// vsce rewrites relative links and images to the GitHub repository, so each must name a file that is there.
const relativeTargets = (path: string): string[] => {
  const text = readFileSync(join(root, path), 'utf8');
  const targets = [...text.matchAll(/\]\(([^)\s]+)\)|src="([^"]+)"/g)].map((match) => match[1] ?? match[2] ?? '');
  return targets
    .filter((target) => !/^[a-z]+:|^#/.test(target))
    .map((target) => join(dirname(path), target.replace(/#.*$/, '')));
};

describe('the user documentation', () => {
  it.each(['README.md', 'docs/features.md', 'docs/settings.md', 'CONTRIBUTING.md'])(
    'links only to files of the repository from %s',
    (path) => {
      const missing = relativeTargets(path).filter((target) => !existsSync(join(root, target)));
      expect(missing).toEqual([]);
    },
  );

  // vsce leaves srcset alone, so the dark copy is named by its URL on 1.x; it must be a file of the repository.
  it('names only files of the repository by their URL on 1.x', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const urls = [...readme.matchAll(/https:\/\/raw\.githubusercontent\.com\/php-testo\/vscode-plugin\/1\.x\/([^"'\s)]+)/g)];
    const missing = urls.map((match) => match[1] ?? '').filter((target) => !existsSync(join(root, target)));
    expect(urls.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it('shows each screenshot of the README in a picture with its dark copy', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const pictures = [...readme.matchAll(/<picture>([\s\S]*?)<\/picture>/g)].map((match) => match[1] ?? '');
    const pairs = pictures.map((picture) => ({
      dark: /<source media="\(prefers-color-scheme: dark\)" srcset="https:\/\/raw\.githubusercontent\.com\/php-testo\/vscode-plugin\/1\.x\/([^"]+)"/.exec(picture)?.[1],
      light: /<img [^>]*src="([^"]+)"/.exec(picture)?.[1],
    }));
    const outside = readme.replace(/<picture>[\s\S]*?<\/picture>/g, '').match(/docs\/images\/[^")\s]+/g) ?? [];

    expect(outside).toEqual([]);
    expect(pairs.length).toBeGreaterThan(0);
    for (const { light, dark } of pairs) {
      expect(dark).toBe(light?.replace(/\.(png|gif)$/, '-dark.$1'));
    }
  });
});
