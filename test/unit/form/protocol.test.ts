import { describe, expect, it } from 'vitest';
import { parseFormMessage } from '../../../src/form/protocol';

describe('parseFormMessage', () => {
  it.each(['ready', 'add', 'duplicate', 'remove', 'save', 'run', 'reload'])('takes the bare button %s', (type) => {
    expect(parseFormMessage({ type, id: 'ignored' })).toEqual({ type });
  });

  it('takes a select, a folder choice and a rename', () => {
    expect(parseFormMessage({ type: 'select', id: 'p1' })).toEqual({ type: 'select', id: 'p1' });
    expect(parseFormMessage({ type: 'chooseFolder', uri: 'file:///app' })).toEqual({ type: 'chooseFolder', uri: 'file:///app' });
    expect(parseFormMessage({ type: 'setName', id: 'p1', name: 'Unit' })).toEqual({ type: 'setName', id: 'p1', name: 'Unit' });
  });

  it('takes kinds of the profile kinds only', () => {
    expect(parseFormMessage({ type: 'setKinds', id: 'p1', kinds: ['run', 'coverage'] })).toEqual({ type: 'setKinds', id: 'p1', kinds: ['run', 'coverage'] });
    expect(parseFormMessage({ type: 'setKinds', id: 'p1', kinds: ['run', 'profile'] })).toBeUndefined();
    expect(parseFormMessage({ type: 'setKinds', id: 'p1', kinds: 'run' })).toBeUndefined();
  });

  it('takes a field edit with a text, a flag, a list, environment rows or null to unset it', () => {
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'php', value: '/usr/bin/php' })).toEqual({ type: 'setField', id: 'p1', key: 'php', value: '/usr/bin/php' });
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'php', value: null })).toEqual({ type: 'setField', id: 'p1', key: 'php', value: null });
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'phpOptions', value: ['-d', 'memory_limit=-1'] })?.type).toBe('setField');
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'env', value: [{ name: 'APP_ENV', value: 'test' }] })?.type).toBe('setField');
  });

  it('refuses a field edit with an unknown key or a value of no field shape', () => {
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'commandPrefix', value: 'docker' })).toBeUndefined();
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'php', value: 3 })).toBeUndefined();
    expect(parseFormMessage({ type: 'setField', id: 'p1', key: 'env', value: [{ name: 'A' }] })).toBeUndefined();
    expect(parseFormMessage({ type: 'setField', key: 'php', value: 'php' })).toBeUndefined();
  });

  it('refuses what is not a message of the protocol', () => {
    expect(parseFormMessage(null)).toBeUndefined();
    expect(parseFormMessage('save')).toBeUndefined();
    expect(parseFormMessage({ type: 7 })).toBeUndefined();
    expect(parseFormMessage({ type: 'delete' })).toBeUndefined();
    expect(parseFormMessage({ type: 'select' })).toBeUndefined();
    expect(parseFormMessage({ type: 'chooseFolder', uri: 1 })).toBeUndefined();
    expect(parseFormMessage({ type: 'setName', id: 'p1' })).toBeUndefined();
  });
});
