import { describe, expect, it } from 'vitest';
import type { CommandOptions } from '../../src/testo/commandLine';
import { scopeInContainer, scopeInvocation } from '../../src/testo/runScope';

// testo-plugin testData/baseline/command-run.txt: `run -q -n --teamcity` with the default runner options.
const OPTIONS: CommandOptions = { runnerOptions: ['-q', '-n', '--teamcity'] };
const BASE = ['run', '-q', '-n', '--teamcity'];

describe('scopeInvocation (spec S2, criteria 29-31)', () => {
  it('runs a group by its names alone, one --group per name, with the configured config file', () => {
    // command-run.txt:80 `--group db --group "a b"`: one flag per name.
    expect(scopeInvocation({ kind: 'group', groups: ['db', 'a b'] }, OPTIONS)).toEqual([...BASE, '--group', 'db', '--group', 'a b']);
    expect(scopeInvocation({ kind: 'group', groups: ['db'] }, { ...OPTIONS, config: 'conf/testo.php' })).toEqual([
      ...BASE,
      '--config',
      'conf/testo.php',
      '--group',
      'db',
    ]);
  });

  it('runs a suite of the config file the lens sits in, whatever config file the settings name', () => {
    expect(scopeInvocation({ kind: 'suite', config: 'd:/p/testo.php', suite: 'My Suite' }, { ...OPTIONS, config: 'other.php' })).toEqual([
      ...BASE,
      '--config',
      'd:/p/testo.php',
      '--suite',
      'My Suite',
    ]);
  });

  it('runs a whole config file', () => {
    expect(scopeInvocation({ kind: 'config', config: 'd:/p/testo.php' }, OPTIONS)).toEqual([...BASE, '--config', 'd:/p/testo.php']);
  });

  it('adds --teamcity when the runner options lack it', () => {
    expect(scopeInvocation({ kind: 'config', config: 'd:/p/testo.php' }, { runnerOptions: [] })).toEqual([
      'run',
      '--teamcity',
      '--config',
      'd:/p/testo.php',
    ]);
  });
});

describe('scopeInContainer (spec S10 path mapping of a lens run)', () => {
  const toContainer = (hostPath: string): string => hostPath.replace('d:/p', '/app');

  it('maps the config file of a suite or config scope', () => {
    expect(scopeInContainer({ kind: 'suite', config: 'd:/p/testo.php', suite: 'Unit' }, toContainer)).toEqual({
      kind: 'suite',
      config: '/app/testo.php',
      suite: 'Unit',
    });
    expect(scopeInContainer({ kind: 'config', config: 'd:/p/testo.php' }, toContainer)).toEqual({ kind: 'config', config: '/app/testo.php' });
  });

  it('leaves a group scope alone', () => {
    expect(scopeInContainer({ kind: 'group', groups: ['db'] }, toContainer)).toEqual({ kind: 'group', groups: ['db'] });
  });
});
