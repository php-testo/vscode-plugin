import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Contributed {
  readonly id: string;
  readonly title?: string;
  readonly name?: string;
}

const manifest = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as {
  contributes: { viewsContainers: { panel: Contributed[] }; views: Record<string, Contributed[] | undefined> };
};

describe('package.json for S22', () => {
  it('names the bottom panel and its one view «Testo Channels», under the ids a layout keeps (criterion 3)', () => {
    expect(manifest.contributes.viewsContainers.panel).toEqual([expect.objectContaining({ id: 'testo-panel', title: 'Testo Channels' })]);
    expect(manifest.contributes.views['testo-panel']).toEqual([expect.objectContaining({ id: 'testo.panel', name: 'Testo Channels' })]);
  });
});
