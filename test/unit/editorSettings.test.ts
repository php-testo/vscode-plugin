import { describe, expect, it } from 'vitest';
import { readEditorSettings } from '../../src/testo/editorSettings';

describe('readEditorSettings (spec S8, criterion 19)', () => {
  it('keeps a boolean value', () => {
    expect(readEditorSettings({ groupNames: false, testFiles: false })).toEqual({ groupNames: false, testFiles: false });
    expect(readEditorSettings({ groupNames: true, testFiles: true })).toEqual({ groupNames: true, testFiles: true });
  });

  it('uses true for a value that is missing or not a boolean', () => {
    expect(readEditorSettings({})).toEqual({ groupNames: true, testFiles: true });
    expect(readEditorSettings({ groupNames: 'false', testFiles: 0 })).toEqual({ groupNames: true, testFiles: true });
    expect(readEditorSettings({ groupNames: null, testFiles: [] })).toEqual({ groupNames: true, testFiles: true });
  });
});
