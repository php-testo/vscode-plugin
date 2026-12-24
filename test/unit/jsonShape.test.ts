import { describe, expect, it } from 'vitest';
import { isRecord, isStringList } from '../../src/testo/jsonShape';

describe('isRecord', () => {
  it('takes an object and refuses an array, null and a scalar', () => {
    expect(isRecord(JSON.parse('{"a":1}'))).toBe(true);
    expect(isRecord(JSON.parse('[]'))).toBe(false);
    expect(isRecord(JSON.parse('null'))).toBe(false);
    expect(isRecord(JSON.parse('"text"'))).toBe(false);
  });
});

describe('isStringList', () => {
  it('takes a list of strings, an empty one too, and refuses a mixed list or a string', () => {
    expect(isStringList(['--a', '--b'])).toBe(true);
    expect(isStringList([])).toBe(true);
    expect(isStringList(['--a', 1])).toBe(false);
    expect(isStringList('--a')).toBe(false);
  });
});
