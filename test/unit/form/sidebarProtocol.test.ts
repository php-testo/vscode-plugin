import { describe, expect, it } from 'vitest';
import { parseSettingsMessage } from '../../../src/form/sidebarProtocol';

// The Settings view's messages are checked where they enter the extension host.

describe('parseSettingsMessage', () => {
  it('takes the bare messages', () => {
    expect(parseSettingsMessage({ type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseSettingsMessage({ type: 'allOptions' })).toEqual({ type: 'allOptions' });
  });

  it('takes a folder choice with its URI', () => {
    expect(parseSettingsMessage({ type: 'chooseFolder', uri: 'file:///b' })).toEqual({ type: 'chooseFolder', uri: 'file:///b' });
    expect(parseSettingsMessage({ type: 'chooseFolder' })).toBeUndefined();
  });

  it('takes an edit of a field of the view, a text or on or off', () => {
    expect(parseSettingsMessage({ type: 'set', key: 'cwd', value: 'tests' })).toEqual({ type: 'set', key: 'cwd', value: 'tests' });
    expect(parseSettingsMessage({ type: 'set', key: 'reports.html', value: false })).toEqual({ type: 'set', key: 'reports.html', value: false });
    expect(parseSettingsMessage({ type: 'set', key: 'env', value: 'A=1' })).toBeUndefined();
    expect(parseSettingsMessage({ type: 'set', key: 'cwd', value: 3 })).toBeUndefined();
  });

  it('takes Browse… on the PHP interpreter and the configuration file only', () => {
    expect(parseSettingsMessage({ type: 'browse', key: 'php' })).toEqual({ type: 'browse', key: 'php' });
    expect(parseSettingsMessage({ type: 'browse', key: 'config' })).toEqual({ type: 'browse', key: 'config' });
    expect(parseSettingsMessage({ type: 'browse', key: 'cwd' })).toBeUndefined();
  });

  it('refuses what it does not know', () => {
    expect(parseSettingsMessage(null)).toBeUndefined();
    expect(parseSettingsMessage({ type: 'save' })).toBeUndefined();
    expect(parseSettingsMessage('ready')).toBeUndefined();
  });
});
