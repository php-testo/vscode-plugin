import { describe, expect, it } from 'vitest';
import type { CommandOptions } from '../../src/testo/commandLine';
import { freeArguments } from '../../src/testo/commandLine';
import { argumentsBoxTitle, argumentsText, scopeInContainer, scopeInvocation, scopeLabel, scopeTitle } from '../../src/testo/runScope';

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

describe('the names of a scope (S2 criteria 29–31; S7 0.6, criterion 2)', () => {
  it('titles the lens and its test run «Run …», and labels the history row without «Run»', () => {
    const group = { kind: 'group', groups: ['db', 'slow'] } as const;
    const suite = { kind: 'suite', config: 'testo.php', suite: 'Unit' } as const;
    const config = { kind: 'config', config: 'd:/work/api/conf/testo.php' } as const;

    expect([group, suite, config].map(scopeTitle)).toEqual(['Run group db, slow', 'Run suite Unit', 'Run all']);
    expect([group, suite, config].map(scopeLabel)).toEqual(['Group db, slow', 'Suite Unit', 'testo.php']);
  });
});

describe('the arguments scope (spec S8, criterion 16)', () => {
  it('adds the free arguments after the base, the configured config file included', () => {
    expect(scopeInvocation({ kind: 'arguments', arguments: ['--group', 'a b'] }, { ...OPTIONS, config: 'conf/testo.php' })).toEqual([
      ...BASE,
      '--config',
      'conf/testo.php',
      '--group',
      'a b',
    ]);
  });

  it('runs the base alone with no arguments', () => {
    expect(scopeInvocation({ kind: 'arguments', arguments: [] }, OPTIONS)).toEqual(BASE);
  });

  it('names the run after the arguments, quoting one with a space', () => {
    expect(scopeTitle({ kind: 'arguments', arguments: ['--group', 'a b'] })).toBe('Run with arguments --group "a b"');
    expect(scopeLabel({ kind: 'arguments', arguments: ['--group', 'a b'] })).toBe('Arguments --group "a b"');
    expect(scopeLabel({ kind: 'arguments', arguments: [] })).toBe('Arguments');
  });

  it('is the same in a container: the arguments are the user\'s', () => {
    const scope = { kind: 'arguments', arguments: ['--config', 'd:/p/testo.php'] } as const;
    expect(scopeInContainer(scope, () => '/app/testo.php')).toEqual(scope);
  });
});

describe('the arguments scope and --config (spec S8, criterion 16; S8.5 review 2)', () => {
  it('leaves the configured config file out when the arguments name one, bare or with a value', () => {
    const options = { ...OPTIONS, config: 'conf/testo.php' };
    expect(scopeInvocation({ kind: 'arguments', arguments: ['--config', 'other.php'] }, options)).toEqual([...BASE, '--config', 'other.php']);
    expect(scopeInvocation({ kind: 'arguments', arguments: ['--config=other.php'] }, options)).toEqual([...BASE, '--config=other.php']);
  });
});

describe('argumentsText (S8.5 review 4)', () => {
  it('writes arguments so that freeArguments reads them back', () => {
    const args = ['--group', 'a b', '', 'say "hi"', "it's"];
    expect(argumentsText(args)).toBe(`--group "a b" "" 'say "hi"' "it's"`);
    expect(freeArguments(argumentsText(args))).toEqual(args);
  });

  it('quotes a leading run, which freeArguments would drop', () => {
    expect(freeArguments(argumentsText(['run', 'x']))).toEqual(['run', 'x']);
    expect(freeArguments(argumentsText(['testo', 'run']))).toEqual(['testo', 'run']);
  });
});

describe('argumentsBoxTitle (spec S21, criterion 4)', () => {
  it('keeps the title of a Run and names any other kind', () => {
    expect(argumentsBoxTitle('run')).toBe('Testo: Run with Arguments');
    expect(argumentsBoxTitle('debug')).toBe('Testo: Run with Arguments (Debug)');
    expect(argumentsBoxTitle('coverage')).toBe('Testo: Run with Arguments (Coverage)');
    expect(argumentsBoxTitle('mutation')).toBe('Testo: Run with Arguments (Mutation)');
  });
});
