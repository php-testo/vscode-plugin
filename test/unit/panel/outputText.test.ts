import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel } from '../../../src/panel/model/runModel';
import { fileLinks, foldStackTraces } from '../../../src/panel/model/outputText';

/** The failure text of fail.txt as the Output tab gets it: a real Testo 0.10 comparison failure with its stack. */
function failureText(): string {
  const model = new RunModel();
  for (const line of readFileSync(path.join(__dirname, '../../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/)) {
    model.stdout(0, line);
  }
  return model.state().output.find((chunk) => chunk.level === 'stderr' && chunk.text.includes('Stack trace:'))?.text ?? '';
}

describe('foldStackTraces (criterion 42)', () => {
  it('folds the frames after the first [internal function] frame of a test call', () => {
    const lines = foldStackTraces(failureText());
    const at = lines.findIndex((line) => line.kind === 'line' && line.text.startsWith('#1 [internal function]: '));
    const fold = lines[at + 1];

    // fail.txt's stack has the frames #0 to #52; #2 to #52 are 51 lines.
    expect(at).toBeGreaterThan(0);
    expect(fold).toMatchObject({ kind: 'fold', placeholder: '[internal stacktrace 51 lines]', attached: false });
    expect(fold?.kind === 'fold' ? [fold.lines[0]?.slice(0, 3), fold.lines.at(-1)?.slice(0, 4)] : []).toEqual(['#2 ', '#52 ']);
    // fail.txt's failure carries expected='5' actual='4'.
    expect(lines.slice(at + 2)).toEqual([
      { kind: 'line', text: 'Expected :5' },
      { kind: 'line', text: 'Actual   :4' },
      { kind: 'line', text: '' },
    ]);
  });

  it('stops folding at the first line that is no frame', () => {
    const text = [
      '#0 /app/a.php(1): f()',
      '#1 [internal function]: App\\Tests\\T->test()',
      '#2 /app/b.php(2): g()',
      'Next Exception',
      '#0 /app/c.php(3): h()',
    ].join('\n');

    expect(foldStackTraces(text)).toEqual([
      { kind: 'line', text: '#0 /app/a.php(1): f()' },
      { kind: 'line', text: '#1 [internal function]: App\\Tests\\T->test()' },
      { kind: 'fold', placeholder: '[internal stacktrace 1 lines]', lines: ['#2 /app/b.php(2): g()'], attached: false },
      { kind: 'line', text: 'Next Exception' },
      { kind: 'line', text: '#0 /app/c.php(3): h()' },
    ]);
  });

  it('leaves an [internal function] frame that calls no namespaced test alone', () => {
    const text = ['#0 [internal function]: array_map()', '#1 /app/b.php(2): g()'].join('\n');

    expect(foldStackTraces(text)).toEqual([
      { kind: 'line', text: '#0 [internal function]: array_map()' },
      { kind: 'line', text: '#1 /app/b.php(2): g()' },
    ]);
  });

  it('folds identical consecutive frames onto the line before them as (repeated N times)', () => {
    const text = ['#0 /app/a.php(9): f()', '#1 /app/a.php(9): f()', '#2 /app/a.php(9): f()', '#3 /app/b.php(1): g()'].join('\n');

    expect(foldStackTraces(text)).toEqual([
      { kind: 'line', text: '#0 /app/a.php(9): f()' },
      { kind: 'fold', placeholder: '  (repeated 3 times)', lines: ['#1 /app/a.php(9): f()', '#2 /app/a.php(9): f()'], attached: true },
      { kind: 'line', text: '#3 /app/b.php(1): g()' },
    ]);
  });
});

describe('fileLinks (criterion 43)', () => {
  it('links a path(N) frame, a path:N reference and a path on line N', () => {
    expect(fileLinks('#0 C:\\project\\tests\\CalculatorTest.php(22): Testo\\Assert::same()')).toEqual([
      '#0 ',
      { text: 'C:\\project\\tests\\CalculatorTest.php(22)', path: 'C:\\project\\tests\\CalculatorTest.php', line: 22 },
      ': Testo\\Assert::same()',
    ]);
    expect(fileLinks('File: C:\\project\\vendor\\testo\\assert\\Assert.php:57')).toEqual([
      'File: ',
      { text: 'C:\\project\\vendor\\testo\\assert\\Assert.php:57', path: 'C:\\project\\vendor\\testo\\assert\\Assert.php', line: 57 },
    ]);
    expect(fileLinks('PHP Fatal error: Boom in /app/src/a.php on line 48')).toEqual([
      'PHP Fatal error: Boom in ',
      { text: '/app/src/a.php on line 48', path: '/app/src/a.php', line: 48 },
    ]);
  });

  it('links every reference of a line, in order', () => {
    expect(fileLinks('/a.php:1 and /b.php(2)')).toEqual([
      { text: '/a.php:1', path: '/a.php', line: 1 },
      ' and ',
      { text: '/b.php(2)', path: '/b.php', line: 2 },
    ]);
  });

  it('leaves a line with no path as one text', () => {
    expect(fileLinks('Failed assertion: expected 5, got 4 (line 3)')).toEqual(['Failed assertion: expected 5, got 4 (line 3)']);
  });

  it('starts a path at its first slash, or at the drive just before it', () => {
    expect(fileLinks('see src/a.php:3, at D:/b.php(4)')).toEqual([
      'see src',
      { text: '/a.php:3', path: '/a.php', line: 3 },
      ', at ',
      { text: 'D:/b.php(4)', path: 'D:/b.php', line: 4 },
    ]);
  });

  it('takes a reference right after the digits of the one before', () => {
    expect(fileLinks('/a.php:12/b.php:5')).toEqual([
      { text: '/a.php:12', path: '/a.php', line: 12 },
      { text: '/b.php:5', path: '/b.php', line: 5 },
    ]);
  });

  it('does not link a slash with nothing after it', () => {
    expect(fileLinks('a/ :1 b\\(2)')).toEqual(['a/ :1 b\\(2)']);
  });

  it('cuts a 100 KB line without separators in linear time', () => {
    const line = 'A/'.repeat(50_000);
    const started = performance.now();

    expect(fileLinks(`${line}:7`)).toEqual(['A', { text: `${line.slice(1)}:7`, path: line.slice(1), line: 7 }]);
    expect(fileLinks(line)).toEqual([line]);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
