import { describe, expect, it } from 'vitest';
import { isRecord, isStringList, stringRecord } from '../../src/testo/jsonShape';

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

describe('stringRecord', () => {
  it('keeps the string entries of an object and gives an empty one for anything else', () => {
    expect(stringRecord({ APP_ENV: 'test', PORT: 8080, NAME: 'x' })).toEqual({ APP_ENV: 'test', NAME: 'x' });
    expect(stringRecord(['a'])).toEqual({});
    expect(stringRecord(null)).toEqual({});
    expect(stringRecord('text')).toEqual({});
  });
});
