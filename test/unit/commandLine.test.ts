import { describe, expect, it } from 'vitest';
import { buildInvocations, filterOf, type CommandOptions } from '../../src/testo/commandLine';

// testo-plugin testData/baseline/command-run.txt: `run -q -n --teamcity` with the default runner options.
const OPTIONS: CommandOptions = { runnerOptions: ['-q', '-n', '--teamcity'] };
const BASE = ['run', '-q', '-n', '--teamcity'];

describe('buildInvocations', () => {
  it('runs everything with no targets', () => {
    expect(buildInvocations(undefined, 'd:/p', OPTIONS)).toEqual({ argumentLists: [BASE], outside: [] });
  });

  it('narrows to files by relative path', () => {
    const result = buildInvocations([{ path: 'd:/p/tests/ATest.php' }, { path: 'd:/p/tests/B.php' }], 'D:\\p', OPTIONS);
    expect(result.argumentLists).toEqual([[...BASE, '--path', 'tests/ATest.php', '--path', 'tests/B.php']]);
  });

  it('narrows to classes, methods and functions by path and filter', () => {
    const result = buildInvocations(
      [
        { path: '/p/tests/ATest.php', symbol: '\\Tests\\ATest', member: 'adds' },
        { path: '/p/tests/ATest.php', symbol: '\\Tests\\ATest', member: 'subtracts' },
        { path: '/p/tests/f.php', symbol: '\\Tests\\sum' },
      ],
      '/p',
      OPTIONS,
    );
    expect(result.argumentLists).toEqual([
      [
        ...BASE,
        '--path',
        'tests/ATest.php',
        '--path',
        'tests/f.php',
        '--filter',
        'Tests\\ATest::adds',
        '--filter',
        'Tests\\ATest::subtracts',
        '--filter',
        'Tests\\sum',
      ],
    ]);
  });

  it('runs whole files apart from filtered targets, so a filter never narrows a whole file', () => {
    const result = buildInvocations([{ path: '/p/a.php' }, { path: '/p/b.php', symbol: '\\B' }], '/p', OPTIONS);
    expect(result.argumentLists).toEqual([
      [...BASE, '--path', 'a.php'],
      [...BASE, '--path', 'b.php', '--filter', 'B'],
    ]);
  });

  it('passes the configuration file', () => {
    expect(buildInvocations(undefined, '/p', { ...OPTIONS, config: '/p/conf/testo.php' }).argumentLists).toEqual([
      [...BASE, '--config', '/p/conf/testo.php'],
    ]);
  });

  it('always asks for TeamCity output, whatever the runner options say', () => {
    expect(buildInvocations(undefined, '/p', { runnerOptions: ['--no-ansi'] }).argumentLists).toEqual([
      ['run', '--no-ansi', '--teamcity'],
    ]);
  });

  it('reports targets outside the working directory instead of running everything', () => {
    const result = buildInvocations([{ path: '/elsewhere/a.php' }], '/p', OPTIONS);
    expect(result).toEqual({ argumentLists: [], outside: ['/elsewhere/a.php'] });
  });

  it('sends no path for a target that is the working directory itself', () => {
    expect(buildInvocations([{ path: '/p' }], '/p/', OPTIONS).argumentLists).toEqual([BASE]);
  });
});

describe('filterOf', () => {
  it('drops the leading backslash and joins the method', () => {
    expect(filterOf({ path: '/p/a.php', symbol: '\\Ns\\A', member: 'm' })).toBe('Ns\\A::m');
    expect(filterOf({ path: '/p/a.php' })).toBeUndefined();
  });
});
