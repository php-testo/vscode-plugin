import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// S12 criteria 1, 9 and 17: the Testo container holds Settings, Tests and History; the Tests view carries the title
// actions the bottom view had, and the bottom view keeps none.

interface View {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
  readonly visibility?: string;
  readonly when?: string;
}

interface MenuEntry {
  readonly command: string;
  readonly when?: string;
  readonly group?: string;
}

interface Command {
  readonly command: string;
  readonly toggled?: string;
}

interface Manifest {
  readonly contributes: {
    readonly views: Readonly<Record<string, readonly View[]>>;
    readonly viewsWelcome: readonly { readonly view: string }[];
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
    readonly commands: readonly Command[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const { views, viewsWelcome, menus, commands } = manifest.contributes;
const titleMenu = menus['view/title'] ?? [];

function titleCommandsOf(view: string): string[] {
  return titleMenu.filter((entry) => entry.when?.includes(`view == ${view}`) === true).map((entry) => entry.command);
}

describe('the Testo container (S12 criterion 1)', () => {
  const testo = views['testo'] ?? [];
  const ids = testo.map((view) => view.id);

  it('holds Tests, a webview named «Tests», before History', () => {
    const tests = testo.find((view) => view.id === 'testo.results');
    expect(tests).toMatchObject({ name: 'Tests', type: 'webview', when: 'testo.enabled' });
    expect(ids.indexOf('testo.results')).toBeLessThan(ids.indexOf('testo.history'));
  });

  it('puts a collapsed Settings webview first when it is there', () => {
    const settings = testo.find((view) => view.id === 'testo.settings');
    if (settings !== undefined) {
      expect(ids[0]).toBe('testo.settings');
      expect(settings).toMatchObject({ type: 'webview', visibility: 'collapsed', when: 'testo.enabled' });
    }
  });

  it('no longer has the empty actions view or its welcome text', () => {
    expect(Object.values(views).flat().map((view) => view.id)).not.toContain('testo.actions');
    expect(viewsWelcome.map((welcome) => welcome.view)).not.toContain('testo.actions');
  });
});

describe('the title actions (S12 criteria 9, 17)', () => {
  it('are on the Tests view, in the order and under the keys the bottom view had', () => {
    expect(titleCommandsOf('testo.results')).toEqual([
      'testo.panel.expandAll',
      'testo.panel.collapseAll',
      'testo.history.repeat',
      'testo.history.keep',
      'testo.history.discard',
      'testo.history.lock',
      'testo.history.export',
      'testo.history.reveal',
      'testo.mutate',
      'testo.mutationRuns',
      'testo.openMutationReport',
    ]);
    const repeat = titleMenu.find((entry) => entry.command === 'testo.history.repeat');
    expect(repeat?.when).toBe('testo.enabled && view == testo.results && testo.panel.replay');
    const report = titleMenu.find((entry) => entry.command === 'testo.openMutationReport');
    expect(report?.when).toBe(
      'testo.enabled && view == testo.results && testo.panel.run && testo.panel.complete && testo.panel.mutationReport',
    );
  });

  it('are gone from the output view, Expand and Collapse included', () => {
    expect(titleCommandsOf('testo.panel')).toEqual([]);
  });

  it('check the retention of the run the Tests view shows', () => {
    for (const id of ['testo.history.keep', 'testo.history.discard', 'testo.history.lock']) {
      const toggled = commands.find((command) => command.command === id)?.toggled ?? '';
      expect(toggled).toContain('view == testo.results && testo.panel.retention == ');
      expect(toggled).not.toContain('view == testo.panel ');
    }
  });
});
