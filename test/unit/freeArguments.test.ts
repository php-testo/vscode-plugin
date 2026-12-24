import { describe, expect, it } from 'vitest';
import { freeArguments, splitArguments } from '../../src/testo/commandLine';

describe('splitArguments (spec S8, criterion 16, Q4)', () => {
  it('splits at spaces, runs of them included', () => {
    expect(splitArguments('  --group db   --suite Unit ')).toEqual(['--group', 'db', '--suite', 'Unit']);
  });

  it('keeps spaces inside double or single quotes and drops the quotes', () => {
    expect(splitArguments('--group "a b" --filter \'Calc Test\'')).toEqual(['--group', 'a b', '--filter', 'Calc Test']);
  });

  it('joins a quoted part to the text around it', () => {
    expect(splitArguments('--filter="My Test"::run x"y z"w')).toEqual(['--filter=My Test::run', 'xy zw']);
  });

  it('keeps one kind of quote inside the other', () => {
    expect(splitArguments(`"it's" 'say "hi"'`)).toEqual(["it's", 'say "hi"']);
  });

  it('keeps an empty quoted argument', () => {
    expect(splitArguments('--group ""')).toEqual(['--group', '']);
  });

  it('takes an unclosed quote to the end of the text', () => {
    expect(splitArguments('--group "a b')).toEqual(['--group', 'a b']);
  });

  it('gives nothing for blank text', () => {
    expect(splitArguments('   ')).toEqual([]);
  });
});

describe('freeArguments (spec S8, criterion 16)', () => {
  it('drops a leading `testo run`', () => {
    expect(freeArguments('testo run --group db')).toEqual(['--group', 'db']);
  });

  it('drops a leading `run`', () => {
    expect(freeArguments('run --suite Unit')).toEqual(['--suite', 'Unit']);
  });

  it('keeps `testo` that is not followed by `run`, and `run` that is not first', () => {
    expect(freeArguments('testo --group db')).toEqual(['testo', '--group', 'db']);
    expect(freeArguments('--group run')).toEqual(['--group', 'run']);
  });

  it('drops only one leading `run`', () => {
    expect(freeArguments('run run')).toEqual(['run']);
  });

  it('keeps a quoted "run": it is an argument the user wrote', () => {
    expect(freeArguments('"run x"')).toEqual(['run x']);
  });
});
