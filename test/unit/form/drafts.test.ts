import { describe, expect, it } from 'vitest';
import { folderEnv, folderWriteLevel } from '../../../src/form/model/drafts';

describe('the levels the form reads and writes (criteria 15, 16; review point 11)', () => {
  const levels = { globalValue: { A: 'user', B: 'user' }, workspaceValue: { B: 'workspace', C: 'workspace' }, workspaceFolderValue: { D: 'folder' } };

  it('takes the workspace level as the folder\'s own in a single-folder workspace, the user level as wider', () => {
    expect(folderEnv(levels, false)).toEqual({
      ownEnv: { B: 'workspace', C: 'workspace' },
      widerEnv: [
        { name: 'A', value: 'user', level: 'User' },
        { name: 'B', value: 'user', level: 'User' },
      ],
    });
    expect(folderWriteLevel(false)).toBe('workspace');
  });

  it('takes the folder level as its own in a multi-root workspace; a workspace variable hides a user one of its name', () => {
    expect(folderEnv(levels, true)).toEqual({
      ownEnv: { D: 'folder' },
      widerEnv: [
        { name: 'A', value: 'user', level: 'User' },
        { name: 'B', value: 'workspace', level: 'Workspace' },
        { name: 'C', value: 'workspace', level: 'Workspace' },
      ],
    });
    expect(folderWriteLevel(true)).toBe('workspaceFolder');
  });

  it('skips a level that is not an object and a variable that is not a string', () => {
    expect(folderEnv({ globalValue: ['A'], workspaceValue: { A: 1, B: 'b' } }, false)).toEqual({ ownEnv: { B: 'b' }, widerEnv: [] });
  });
});
