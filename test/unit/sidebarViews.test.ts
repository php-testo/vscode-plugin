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
  readonly command?: string;
  readonly submenu?: string;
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
  return titleMenu.filter((entry) => entry.when?.includes(`view == ${view}`) === true).map((entry) => entry.command ?? entry.submenu ?? '');
}

describe('the Testo container (S12 criterion 1)', () => {
  const testo = views['testo'] ?? [];
  const ids = testo.map((view) => view.id);

  it('holds Tests, a webview named «Tests», before History', () => {
    const tests = testo.find((view) => view.id === 'testo.results');
    expect(tests).toMatchObject({ name: 'Tests', type: 'webview', when: 'testo.enabled' });
    expect(ids.indexOf('testo.results')).toBeLessThan(ids.indexOf('testo.history'));
  });

  it('holds Settings, Tests and History in that order, Settings a collapsed webview', () => {
    expect(ids).toEqual(['testo.settings', 'testo.results', 'testo.history']);
    expect(testo[0]).toEqual({ id: 'testo.settings', name: 'Settings', type: 'webview', visibility: 'collapsed', when: 'testo.enabled' });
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
      // S13 criterion 10.
      'testo.rerunAs',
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
    // S13 criterion 9: a complete live run offers it too.
    expect(repeat?.when).toBe('testo.enabled && view == testo.results && (testo.panel.replay || testo.panel.complete)');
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

describe('the context menu of a Tests view node (S12 criteria 11, 14)', () => {
  const NODE = 'testo.enabled && webviewId == testo.results && webviewSection == node';
  const RUNNABLE = `${NODE} && testoNodeRunnable`;
  const entries = (menus['webview/context'] ?? []).filter((entry) => entry.when?.includes('webviewSection == node') === true);

  it('offers the four runs, then Run with Configuration…, then Jump to Source and Show Output, on a node with an item', () => {
    expect(entries.map((entry) => [entry.command, entry.when, entry.group])).toEqual([
      ['testo.results.run', RUNNABLE, '1_run@1'],
      ['testo.results.debug', RUNNABLE, '1_run@2'],
      ['testo.results.coverage', RUNNABLE, '1_run@3'],
      ['testo.results.mutation', RUNNABLE, '1_run@4'],
      ['testo.results.runWithConfiguration', RUNNABLE, '2_configuration@1'],
      ['testo.results.jumpToSource', RUNNABLE, '3_navigate@1'],
      ['testo.results.showOutput', NODE, '3_navigate@2'],
    ]);
  });

  it('names the entries as the spec does and keeps them out of the Command Palette', () => {
    const titles = Object.fromEntries(
      (manifest.contributes.commands as readonly (Command & { title?: string })[])
        .filter((command) => command.command.startsWith('testo.results.'))
        .map((command) => [command.command, command.title]),
    );
    expect(titles).toEqual({
      'testo.results.run': 'Run',
      'testo.results.debug': 'Debug',
      'testo.results.coverage': 'Run with Coverage',
      'testo.results.mutation': 'Run with Mutation',
      'testo.results.runWithConfiguration': 'Run with Configuration…',
      'testo.results.jumpToSource': 'Jump to Source',
      'testo.results.showOutput': 'Show Output',
    });
    const hidden = (menus['commandPalette'] ?? []).filter((entry) => entry.when === 'false').map((entry) => entry.command);
    expect(hidden).toEqual(expect.arrayContaining(Object.keys(titles)));
  });
});
