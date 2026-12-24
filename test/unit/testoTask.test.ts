import { describe, expect, it } from 'vitest';
import { PROVIDED_TASK, readTaskDefinition, taskArguments, terminalText, testoNotFound } from '../../src/testo/testoTask';

describe('readTaskDefinition (spec S8, criterion 17)', () => {
  it('reads args and an optional folder name', () => {
    expect(readTaskDefinition({ type: 'testo', args: ['run', '--group', 'db'] })).toEqual({ args: ['run', '--group', 'db'] });
    expect(readTaskDefinition({ type: 'testo', args: [], folder: 'api' })).toEqual({ args: [], folder: 'api' });
  });

  it('refuses args that are missing or not a string array, and a folder that is not a string', () => {
    expect(readTaskDefinition({ type: 'testo' })).toBeUndefined();
    expect(readTaskDefinition({ type: 'testo', args: 'run' })).toBeUndefined();
    expect(readTaskDefinition({ type: 'testo', args: ['run', 1] })).toBeUndefined();
    expect(readTaskDefinition({ type: 'testo', args: ['run'], folder: 2 })).toBeUndefined();
    expect(readTaskDefinition(null)).toBeUndefined();
  });

  it('provides one task «testo run» with args ["run"]', () => {
    expect(PROVIDED_TASK).toEqual({ name: 'testo run', definition: { type: 'testo', args: ['run'] } });
  });
});

describe('taskArguments (spec S8, criterion 17)', () => {
  it('puts the executable first and the args after it', () => {
    expect(taskArguments('/p/vendor/bin/testo', ['run', '--group', 'db'], undefined)).toEqual(['/p/vendor/bin/testo', 'run', '--group', 'db']);
  });

  it('adds --config when it is set and args hold none', () => {
    expect(taskArguments('/p/vendor/bin/testo', ['run'], '/p/conf/testo.php')).toEqual(['/p/vendor/bin/testo', 'run', '--config', '/p/conf/testo.php']);
  });

  it('leaves --config out when args hold one, bare or with a value', () => {
    expect(taskArguments('t', ['run', '--config', 'a.php'], '/p/testo.php')).toEqual(['t', 'run', '--config', 'a.php']);
    expect(taskArguments('t', ['run', '--config=a.php'], '/p/testo.php')).toEqual(['t', 'run', '--config=a.php']);
  });
});

describe('testoNotFound (spec S8, criterion 18)', () => {
  it('is the runner text', () => {
    expect(testoNotFound('/p/vendor/bin/testo')).toBe(
      'Testo is not found at /p/vendor/bin/testo. Install testo/testo with Composer or set testo.executable.',
    );
  });
});

describe('terminalText', () => {
  it('ends every line with CR LF, as a pseudoterminal needs', () => {
    expect(terminalText('a\nb\r\nc')).toBe('a\r\nb\r\nc');
  });
});
