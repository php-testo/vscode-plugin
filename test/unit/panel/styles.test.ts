import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const MEDIA = path.join(__dirname, '../../../media/panel');
const css = readFileSync(path.join(MEDIA, 'panel.css'), 'utf8');
const ICONS = [
  'passed', 'failed', 'error', 'risky', 'flaky', 'skipped', 'cancelled', 'aborted',
  'success', 'failure', 'successCancelled', 'failureCancelled',
];

describe('panel.css', () => {
  it.each(ICONS)('gives %s its light SVG by default', (name) => {
    expect(css).toContain(`.status-${name} { background-image: url('icons/${name}.svg'); }`);
  });

  it.each(ICONS)('gives %s its dark SVG on dark and dark high-contrast themes', (name) => {
    expect(css).toContain(
      `.vscode-dark .status-${name},\n` +
        `.vscode-high-contrast:not(.vscode-high-contrast-light) .status-${name} { background-image: url('icons/${name}_dark.svg'); }`,
    );
  });

  it('names only SVGs that exist', () => {
    for (const [, file] of css.matchAll(/url\('([^']+)'\)/g)) {
      expect(existsSync(path.join(MEDIA, file ?? ''))).toBe(true);
    }
  });

  it('takes every colour from a theme variable', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
  });
});
