import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');

/** A `.vscodeignore` glob as a regular expression: `**` any path, `*` any name part. */
function patternOf(glob: string): RegExp {
  const source = glob
    .split('**')
    .map((part) => part.split('*').map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*'))
    .join('.*');
  return new RegExp(`^${source}$`);
}

/** Whether vsce leaves [file] out of the package: the last rule that matches it decides, as in .gitignore. */
function ignored(rules: readonly string[], file: string): boolean {
  let result = false;
  for (const rule of rules) {
    const negated = rule.startsWith('!');
    if (patternOf(negated ? rule.slice(1) : rule).test(file)) {
      result = !negated;
    }
  }
  return result;
}

// A file the extension loads at run time but the package leaves out works in the tests, which run from the
// repository, and fails in the installed extension: a webview without its script shows an empty page.
describe('.vscodeignore', () => {
  const rules = readFileSync(path.join(root, '.vscodeignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

  it('ships every bundle and copied file of scripts/bundles.mjs', async () => {
    const { bundles, copies } = (await import('../../scripts/bundles.mjs')) as {
      bundles: readonly { outfile: string }[];
      copies: readonly (readonly [string, string])[];
    };
    const shipped = [...bundles.map((bundle) => bundle.outfile), ...copies.map(([, to]) => to)];
    expect(shipped).toContain('dist/form.js');
    expect(shipped.filter((file) => ignored(rules, file))).toEqual([]);
  });

  it('ships the style sheet of every webview', () => {
    const sheets = readdirSync(path.join(root, 'media'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) =>
        readdirSync(path.join(root, 'media', entry.name))
          .filter((name) => name.endsWith('.css'))
          .map((name) => `media/${entry.name}/${name}`),
      );
    expect(sheets).toContain('media/form/form.css');
    expect(sheets.filter((file) => ignored(rules, file))).toEqual([]);
  });

  it('leaves the sources out', () => {
    expect(ignored(rules, 'src/extension.ts')).toBe(true);
    expect(ignored(rules, 'media/form/form.ts')).toBe(true);
  });
});
