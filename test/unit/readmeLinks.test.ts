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
});
