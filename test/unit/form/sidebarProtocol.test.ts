import { describe, expect, it } from 'vitest';
import { parseSettingsMessage } from '../../../src/form/sidebarProtocol';

// The Settings view's messages are checked where they enter the extension host.

describe('parseSettingsMessage', () => {
  it('takes the bare messages', () => {
    expect(parseSettingsMessage({ type: 'ready' })).toEqual({ type: 'ready' });
    expect(parseSettingsMessage({ type: 'allOptions' })).toEqual({ type: 'allOptions' });
  });

  it('takes Save, Save As…, Delete and Reload of the shown preset (S14 criteria 13, 15, 16, 18)', () => {
    for (const type of ['save', 'saveAs', 'delete', 'reload']) {
      expect(parseSettingsMessage({ type, extra: 1 })).toEqual({ type });
    }
  });

  it('takes a folder choice with its URI', () => {
    expect(parseSettingsMessage({ type: 'chooseFolder', uri: 'file:///b' })).toEqual({ type: 'chooseFolder', uri: 'file:///b' });
    expect(parseSettingsMessage({ type: 'chooseFolder' })).toBeUndefined();
  });

  it('takes an edit of a field of the view: a text, on or off, or a filter list', () => {
    expect(parseSettingsMessage({ type: 'set', key: 'config', value: 'testo.php' })).toEqual({ type: 'set', key: 'config', value: 'testo.php' });
    expect(parseSettingsMessage({ type: 'set', key: 'codeLens.run', value: false })).toEqual({ type: 'set', key: 'codeLens.run', value: false });
    expect(parseSettingsMessage({ type: 'set', key: 'groups', value: ['db, write'] })).toEqual({ type: 'set', key: 'groups', value: ['db, write'] });
    expect(parseSettingsMessage({ type: 'set', key: 'groups', value: ['a', 1] })).toBeUndefined();
    expect(parseSettingsMessage({ type: 'set', key: 'cwd', value: 'tests' })).toBeUndefined();
    expect(parseSettingsMessage({ type: 'set', key: 'config', value: 3 })).toBeUndefined();
  });

  it('takes a preset choice by its relative path, the empty path being «Default» (S14 criterion 10)', () => {
    expect(parseSettingsMessage({ type: 'choosePreset', preset: '.run/Unit.run.xml' })).toEqual({ type: 'choosePreset', preset: '.run/Unit.run.xml' });
    expect(parseSettingsMessage({ type: 'choosePreset', preset: '' })).toEqual({ type: 'choosePreset', preset: '' });
    expect(parseSettingsMessage({ type: 'choosePreset' })).toBeUndefined();
  });

  it('takes Browse… on the PHP interpreter and the configuration file only', () => {
    expect(parseSettingsMessage({ type: 'browse', key: 'php' })).toEqual({ type: 'browse', key: 'php' });
    expect(parseSettingsMessage({ type: 'browse', key: 'config' })).toEqual({ type: 'browse', key: 'config' });
    expect(parseSettingsMessage({ type: 'browse', key: 'cwd' })).toBeUndefined();
  });

  it('refuses what it does not know', () => {
    expect(parseSettingsMessage(null)).toBeUndefined();
    expect(parseSettingsMessage({ type: 'publish' })).toBeUndefined();
    expect(parseSettingsMessage('ready')).toBeUndefined();
  });
});
