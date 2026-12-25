import { describe, expect, it } from 'vitest';
import { nodeIdOf, parseWebviewMessage } from '../../../src/panel/protocol';

describe('parseWebviewMessage', () => {
  it.each([
    [{ type: 'ready' }],
    [{ type: 'filter', status: 'failed' }],
    [{ type: 'filter', status: null }],
    [{ type: 'select', nodeId: '0:3' }],
    [{ type: 'select', nodeId: null }],
    [{ type: 'open', nodeId: '0:3' }],
    [{ type: 'setLevel', level: 'debug' }],
    [{ type: 'openFile', path: 'C:\\p\\T.php', line: 22 }],
    [{ type: 'report', path: '/r/report.html', action: 'press' }],
    [{ type: 'report', path: '/r/report.html', action: 'tab' }],
    [{ type: 'report', path: '/r/report.html', action: 'browser' }],
    [{ type: 'report', path: '/r/report.html', action: 'reveal' }],
    [{ type: 'report', path: '/r/report.html', action: 'copy' }],
  ])('accepts %j', (message) => {
    expect(parseWebviewMessage(message)).toEqual(message);
  });

  it.each([
    [undefined],
    ['ready'],
    [{}],
    [{ type: 'unknown' }],
    [{ type: 'filter', status: 'green' }],
    [{ type: 'filter' }],
    [{ type: 'select', nodeId: 3 }],
    [{ type: 'open' }],
    [{ type: 'setLevel', level: 'loud' }],
    [{ type: 'setLevel', level: 'Debug' }],
    [{ type: 'setLevel' }],
    [{ type: 'openFile', path: '/a.php' }],
    [{ type: 'openFile', path: '/a.php', line: 0 }],
    [{ type: 'openFile', path: '/a.php', line: 1.5 }],
    [{ type: 'openFile', path: '', line: 1 }],
    [{ type: 'openFile', line: 1 }],
    [{ type: 'report', path: '/r/report.html', action: 'open' }],
    [{ type: 'report', path: '', action: 'press' }],
    [{ type: 'report', action: 'press' }],
  ])('rejects %j', (message) => {
    expect(parseWebviewMessage(message)).toBeUndefined();
  });

  it('takes a toolbar button or a split button menu entry by its command (S12 criterion 2, S13 criteria 4, 7), and no other command', () => {
    const commands = [
      'testo.runAll.run',
      'testo.runAll.debug',
      'testo.runAll.coverage',
      'testo.runAll.mutation',
      'testo.runAll.withConfiguration',
      'testo.history.repeat',
      'testo.rerun.run',
      'testo.rerun.debug',
      'testo.rerun.coverage',
      'testo.rerun.mutation',
      'testing.reRunFailTests',
      'testing.cancelRun',
      'testo.refresh',
      'workbench.view.testing.focus',
    ];
    for (const command of commands) {
      expect(parseWebviewMessage({ type: 'command', command })).toEqual({ type: 'command', command });
    }
    expect(parseWebviewMessage({ type: 'command', command: 'testing.runAll' })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'command', command: 'workbench.action.quit' })).toBeUndefined();
    expect(parseWebviewMessage({ type: 'command' })).toBeUndefined();
  });

  it('drops fields the protocol does not know', () => {
    expect(parseWebviewMessage({ type: 'open', nodeId: '0:3', extra: true })).toEqual({ type: 'open', nodeId: '0:3' });
  });
});

describe('nodeIdOf (S12 criteria 12–15)', () => {
  it('reads the node id of the context VS Code hands a Tests view menu command', () => {
    const context = { webview: 'testo.results', webviewSection: 'node', nodeId: '0:3', testoNodeRunnable: true, preventDefaultContextMenuItems: true };
    expect(nodeIdOf(context)).toBe('0:3');
  });

  it.each([[undefined], [null], ['0:3'], [{}], [{ nodeId: 3 }], [{ webview: 'testo.panel', nodeId: '0:3' }]])(
    'reads no node id from %j',
    (value) => {
      expect(nodeIdOf(value)).toBeUndefined();
    },
  );
});
