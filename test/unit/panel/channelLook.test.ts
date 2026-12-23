import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHANNEL_ICONS, channelIcon, channelTint, ICON_POOL } from '../../../src/panel/model/channelLook';

// Hash slots and hues below come from a real JVM (PhpStorm's JBR): `name.hashCode()`, `Math.floorMod(…, 11)`,
// `Math.floorMod(…, 360)` and `Color.getHSBColor(hue / 360f, s, b)`.

describe('channelIcon (criterion 40)', () => {
  it('matches the icon hint first, then the channel name, as a whole and then by token', () => {
    expect(channelIcon('payments', 'sql')).toEqual({ kind: 'codicon', name: CHANNEL_ICONS['sql'] });
    expect(channelIcon('SQL', undefined)).toEqual({ kind: 'codicon', name: CHANNEL_ICONS['sql'] });
    expect(channelIcon('assert_history', undefined)).toEqual({ kind: 'codicon', name: CHANNEL_ICONS['assert'] });
    expect(channelIcon('queue-workers', undefined)).toEqual({ kind: 'codicon', name: CHANNEL_ICONS['queue'] });
  });

  it('falls back to the channel name when the hint matches nothing', () => {
    expect(channelIcon('sql', 'unknown-thing')).toEqual({ kind: 'codicon', name: CHANNEL_ICONS['sql'] });
  });

  it('takes slot floorMod(hashCode, 11) of the pool for an unmatched name, the last slot being a dot', () => {
    // delta: slot 0, kappa: 3, rho: 7, gamma: 10.
    expect(channelIcon('delta', undefined)).toEqual({ kind: 'codicon', name: ICON_POOL[0] });
    expect(channelIcon('kappa', undefined)).toEqual({ kind: 'codicon', name: ICON_POOL[3] });
    expect(channelIcon('rho', undefined)).toEqual({ kind: 'codicon', name: ICON_POOL[7] });
    expect(channelIcon('gamma', undefined)).toEqual({ kind: 'dot' });
  });

  it('keeps the order of testo-plugin pool: Filter, Lightning, Refresh, Add, Settings, Information, Branch, Execute, Tag, Note', () => {
    expect(ICON_POOL).toEqual(['filter', 'zap', 'refresh', 'add', 'settings-gear', 'info', 'git-branch', 'play', 'tag', 'note']);
  });

  it('names only codicons the shipped font has', () => {
    const css = readFileSync(path.join(__dirname, '../../../node_modules/@vscode/codicons/dist/codicon.css'), 'utf8');
    const missing = [...new Set([...Object.values(CHANNEL_ICONS), ...ICON_POOL])].filter(
      (name) => !css.includes(`.codicon-${name}:before`),
    );

    expect(missing).toEqual([]);
  });
});

describe('channelTint (criterion 41)', () => {
  const chunk = (text: string, level?: string) => ({ test: '0:1', text, ...(level === undefined ? {} : { level }) });

  it('takes the color hint: #hex, bare hex or a named colour of testo-plugin', () => {
    expect(channelTint('sql', '#1a2B3c', [])).toEqual({ kind: 'rgb', value: '#1a2b3c' });
    expect(channelTint('sql', '1a2B3c', [])).toEqual({ kind: 'rgb', value: '#1a2b3c' });
    expect(channelTint('sql', 'Orange', [])).toEqual({ kind: 'rgb', value: '#cc7832' });
  });

  it('takes the first ANSI colour on visible text when the hint is missing or unknown', () => {
    const chunks = [chunk('plain\n'), chunk('\u001b[31m \u001b[0m\u001b[1;94mblue\u001b[0m and \u001b[32mgreen')];

    expect(channelTint('sql', undefined, chunks)).toEqual({ kind: 'ansi', colour: 'brightBlue' });
    expect(channelTint('sql', 'no-such-colour', chunks)).toEqual({ kind: 'ansi', colour: 'brightBlue' });
  });

  it('reads 24-bit and 256-colour ANSI foregrounds', () => {
    expect(channelTint('sql', undefined, [chunk('\u001b[38;2;255;128;0mx')])).toEqual({ kind: 'rgb', value: '#ff8000' });
    expect(channelTint('sql', undefined, [chunk('\u001b[38;5;1mx')])).toEqual({ kind: 'ansi', colour: 'red' });
    // xterm's 6×6×6 cube: index 16 + 36·5 + 6·0 + 0 = 196 is (255, 0, 0); 244 is the grey 8 + 10·12 = 128.
    expect(channelTint('sql', undefined, [chunk('\u001b[38;5;196mx')])).toEqual({ kind: 'rgb', value: '#ff0000' });
    expect(channelTint('sql', undefined, [chunk('\u001b[38;5;244mx')])).toEqual({ kind: 'rgb', value: '#808080' });
  });

  it('derives the hue floorMod(hashCode, 360) at 0.55/0.55 for light themes and 0.50/0.82 for dark ones', () => {
    expect(channelTint('sql', undefined, [chunk('no colour')])).toEqual({ kind: 'hue', light: '#8c473f', dark: '#d17369' });
    expect(channelTint('assert_history', undefined, [])).toEqual({ kind: 'hue', light: '#8c3f79', dark: '#d169b7' });
    expect(channelTint('metrics', undefined, [])).toEqual({ kind: 'hue', light: '#648c3f', dark: '#9bd169' });
    expect(channelTint('custom-chan', undefined, [])).toEqual({ kind: 'hue', light: '#3f8c70', dark: '#69d1ab' });
  });
});
