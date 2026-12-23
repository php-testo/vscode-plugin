import { describe, expect, it } from 'vitest';
import { normalizePath, parseLocationHint, testId } from '../../src/testo/locationHint';

describe('parseLocationHint', () => {
  it('reads a method address', () => {
    expect(
      parseLocationHint('php_qn://D:/git/p/tests/T.php::\\Tests\\Inline\\T::sum'),
    ).toEqual({ path: 'd:/git/p/tests/T.php', symbol: '\\Tests\\Inline\\T', member: 'sum' });
  });

  it('reads a class or function address', () => {
    expect(parseLocationHint('php_qn:///home/p/t.php::\\Ns\\medianOf')).toEqual({
      path: '/home/p/t.php',
      symbol: '\\Ns\\medianOf',
    });
  });

  it('reads a file address', () => {
    expect(parseLocationHint('php_qn:///home/p/t.php')).toEqual({ path: '/home/p/t.php' });
  });

  it('keeps the data set coordinates apart from the method name', () => {
    expect(parseLocationHint('php_qn://D:/p/T.php::\\T::privateMul:1:0')).toEqual({
      path: 'd:/p/T.php',
      symbol: '\\T',
      member: 'privateMul',
      coordinates: '1:0',
    });
  });

  it('keeps the coordinates of a data set of a function', () => {
    expect(parseLocationHint('php_qn:///p/t.php::\\Ns\\med:3:0')).toEqual({
      path: '/p/t.php',
      symbol: '\\Ns\\med',
      coordinates: '3:0',
    });
  });

  it('rejects an address of another scheme or with too many parts', () => {
    expect(parseLocationHint('file:///p/t.php')).toBeUndefined();
    expect(parseLocationHint('php_qn:///p/t.php::\\A::b::c')).toBeUndefined();
  });
});

describe('normalizePath', () => {
  it('turns a Windows path into forward slashes with a lower-case drive', () => {
    expect(normalizePath('D:\\git\\p\\T.php')).toBe('d:/git/p/T.php');
  });

  it('leaves a POSIX path alone', () => {
    expect(normalizePath('/home/p/T.php')).toBe('/home/p/T.php');
  });
});

describe('testId', () => {
  it('gives a reported test and its declaration the same id', () => {
    const reported = parseLocationHint('php_qn://D:/p/T.php::\\Ns\\T::sum');
    expect(reported && testId(reported)).toBe(testId({ path: 'd:\\p\\T.php', symbol: '\\Ns\\T', member: 'sum' }));
  });

  it('separates the data set coordinates', () => {
    expect(testId({ path: '/p/t.php', symbol: '\\T', member: 'm', coordinates: '1:0' })).toBe('/p/t.php::\\T::m:1:0');
  });

  // S2 assumption 1 and criterion 13: a child made from an attribute, or an item made from a result, ends in @<testType>.
  it('ends with the kind when the location has one', () => {
    expect(testId({ path: '/p/t.php', symbol: '\\T', member: 'm', coordinates: '0:1', kind: 'test' })).toBe(
      '/p/t.php::\\T::m:0:1@test',
    );
    expect(testId({ path: '/p/t.php', symbol: '\\T', member: 'm', kind: 'bench' })).toBe('/p/t.php::\\T::m@bench');
  });
});
