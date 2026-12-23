import { describe, expect, it } from 'vitest';
import { inScope } from '../../src/discovery/fileScope';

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
