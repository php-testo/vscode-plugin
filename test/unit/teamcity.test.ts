import { describe, expect, it } from 'vitest';
import { parseServiceMessage } from '../../src/teamcity/serviceMessage';

describe('parseServiceMessage', () => {
  it('reads the message name and its attributes', () => {
    const line =
      "##teamcity[testFinished name='void' duration='0' assertions='1' status='passed' nodeId='36' parentNodeId='34' flowId='36']";

    expect(parseServiceMessage(line)).toEqual({
      name: 'testFinished',
      attributes: {
        name: 'void',
        duration: '0',
        assertions: '1',
        status: 'passed',
        nodeId: '36',
        parentNodeId: '34',
        flowId: '36',
      },
    });
  });

  it('unescapes TeamCity escapes in values', () => {
    const line =
      "##teamcity[testStdOut name='Dataset #0 |[0|]' out='Assertion history:|n  it|'s |||r' nodeId='30']";

    expect(parseServiceMessage(line)?.attributes).toEqual({
      name: 'Dataset #0 [0]',
      out: "Assertion history:\n  it's |\r",
      nodeId: '30',
    });
  });

  it('unescapes the next-line and separator escapes', () => {
    expect(parseServiceMessage("##teamcity[x v='a|xb|lc|pd|qe']")?.attributes['v']).toBe('a\u0085b\u2028c\u2029dqe');
  });

  it('unescapes a unicode escape', () => {
    expect(parseServiceMessage("##teamcity[x v='|0x00e9']")?.attributes['v']).toBe('é');
  });

  it('keeps a Windows path with backslashes as is', () => {
    const line =
      "##teamcity[testStarted name='sum' locationHint='php_qn://D:/a/T.php::\\Tests\\Inline\\T::sum' nodeId='35']";

    expect(parseServiceMessage(line)?.attributes['locationHint']).toBe('php_qn://D:/a/T.php::\\Tests\\Inline\\T::sum');
  });

  it('finds a message behind a colour escape', () => {
    expect(parseServiceMessage("\u001b[0m##teamcity[testCount count='16']")).toEqual({
      name: 'testCount',
      attributes: { count: '16' },
    });
  });

  it('returns undefined for plain output', () => {
    expect(parseServiceMessage('PHP: 8.4.23 NTS')).toBeUndefined();
  });

  it('returns undefined for an unterminated message', () => {
    expect(parseServiceMessage("##teamcity[testStarted name='a")).toBeUndefined();
  });
});
