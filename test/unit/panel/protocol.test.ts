import { describe, expect, it } from 'vitest';
import { parseWebviewMessage } from '../../../src/panel/protocol';

describe('parseWebviewMessage', () => {
  it.each([
    [{ type: 'ready' }],
    [{ type: 'filter', status: 'failed' }],
    [{ type: 'filter', status: null }],
    [{ type: 'select', nodeId: '0:3' }],
    [{ type: 'select', nodeId: null }],
    [{ type: 'open', nodeId: '0:3' }],
    [{ type: 'setLevel', level: 'debug' }],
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
  ])('rejects %j', (message) => {
    expect(parseWebviewMessage(message)).toBeUndefined();
  });

  it('drops fields the protocol does not know', () => {
    expect(parseWebviewMessage({ type: 'open', nodeId: '0:3', extra: true })).toEqual({ type: 'open', nodeId: '0:3' });
  });
});
