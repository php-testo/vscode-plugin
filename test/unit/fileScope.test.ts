import { describe, expect, it } from 'vitest';
import { filesExcludeGlobs, hiddenBy, inScope } from '../../src/discovery/fileScope';

// The defaults of `testo.include` and `testo.exclude` in package.json.
const defaults = { include: '**/*.php', exclude: '{**/vendor/**,**/node_modules/**,**/.git/**}' };

describe('inScope', () => {
  it('takes PHP files outside the excluded folders', () => {
    expect(inScope('tests/CalculatorTest.php', defaults)).toBe(true);
    expect(inScope('CalculatorTest.php', defaults)).toBe(true);
    expect(inScope('.hidden/CalculatorTest.php', defaults)).toBe(true);
  });

  it('leaves out files that the include glob does not match', () => {
    expect(inScope('tests/notes.txt', defaults)).toBe(false);
    expect(inScope('src/math.php', { ...defaults, include: 'tests/**/*.php' })).toBe(false);
    expect(inScope('tests/unit/MathTest.php', { ...defaults, include: 'tests/**/*.php' })).toBe(true);
  });

  it('leaves out files that the exclude glob matches, at any depth', () => {
    expect(inScope('vendor/testo/testo/src/Test.php', defaults)).toBe(false);
    expect(inScope('app/node_modules/x/Test.php', defaults)).toBe(false);
    expect(inScope('.git/hooks/Test.php', defaults)).toBe(false);
    expect(inScope('tests/Legacy/OldTest.php', { ...defaults, exclude: 'tests/Legacy/**' })).toBe(false);
  });

  it('reads Windows separators as folder separators', () => {
    expect(inScope('vendor\\testo\\Test.php', defaults)).toBe(false);
    expect(inScope('tests\\unit\\MathTest.php', { ...defaults, include: 'tests/**/*.php' })).toBe(true);
  });
});

describe('filesExcludeGlobs', () => {
  it('takes the globs set to true, and leaves out those set to false or to a sibling condition', () => {
    // VS Code's default `files.exclude`, with one entry turned off and one conditional entry added.
    const raw = {
      '**/.git': true,
      '**/.svn': true,
      '**/.hg': true,
      '**/.DS_Store': true,
      '**/Thumbs.db': true,
      '**/.trunk': false,
      '**/*.js': { when: '$(basename).ts' },
    };
    expect(filesExcludeGlobs(raw)).toEqual(['**/.git', '**/.svn', '**/.hg', '**/.DS_Store', '**/Thumbs.db']);
  });

  it('reads a value that is not an object as no globs', () => {
    expect(filesExcludeGlobs(undefined)).toEqual([]);
    expect(filesExcludeGlobs(['**/.trunk'])).toEqual([]);
    expect(filesExcludeGlobs('**/.trunk')).toEqual([]);
  });
});

describe('hiddenBy', () => {
  it('hides a file that a glob matches, or that lies in a folder a glob matches', () => {
    expect(hiddenBy('.trunk/tmp/trunk/2wnawlh/testo.php', ['.trunk'])).toBe(true);
    expect(hiddenBy('app/.trunk/tmp/ClientTest.php', ['**/.trunk'])).toBe(true);
    expect(hiddenBy('tests/Old.generated.php', ['**/*.generated.php'])).toBe(true);
  });

  it('keeps a file that no glob reaches', () => {
    expect(hiddenBy('tests/Unit/ClientTest.php', ['**/.git', '.trunk'])).toBe(false);
    expect(hiddenBy('app/.trunk/ClientTest.php', ['.trunk'])).toBe(false);
    expect(hiddenBy('tests/ClientTest.php', [])).toBe(false);
  });

  it('reads Windows separators as folder separators', () => {
    expect(hiddenBy('.trunk\\tmp\\testo.php', ['**/.trunk'])).toBe(true);
  });
});
