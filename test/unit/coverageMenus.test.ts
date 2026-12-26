import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// S13 criterion 10: wherever a menu offers a Testo run and a mutation entry, it offers a Coverage entry too.

interface MenuEntry {
  readonly command?: string;
  readonly submenu?: string;
  readonly when?: string;
  readonly group?: string;
}

interface Manifest {
  readonly contributes: {
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
    readonly submenus: readonly { readonly id: string; readonly label: string }[];
    readonly commands: readonly { readonly command: string; readonly title: string; readonly icon?: unknown }[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;

function entry(menu: string, command: string): MenuEntry | undefined {
  return (manifest.contributes.menus[menu] ?? []).find((each) => each.command === command);
}

function title(command: string): string | undefined {
  return manifest.contributes.commands.find((each) => each.command === command)?.title;
}

describe('Coverage entries beside Run and Mutation (S13 criterion 10)', () => {
  it('offers «Run Testo Tests with Coverage» in the Explorer menu under «Run Testo Tests», with the same when', () => {
    const run = entry('explorer/context', 'testo.runPath');
    const coverage = entry('explorer/context', 'testo.coveragePath');
    expect(title('testo.coveragePath')).toBe('Run Testo Tests with Coverage');
    expect(coverage?.when).toBe(run?.when);
    const commands = (manifest.contributes.menus['explorer/context'] ?? []).map((each) => each.command);
    expect(commands.indexOf('testo.coveragePath')).toBe(commands.indexOf('testo.runPath') + 1);
    // Each entry of the group has its own order, so the menu does not rest on VS Code sorting equal ones by title.
    const groups = (manifest.contributes.menus['explorer/context'] ?? []).filter((each) => each.group?.startsWith('testo@') === true);
    expect(run?.group).toBe('testo@1');
    expect(coverage?.group).toBe('testo@2');
    const orders = groups.filter((each) => each.command !== 'testo.mutateFolder').map((each) => each.group);
    expect(new Set(orders).size).toBe(orders.length);
  });

  it('offers «Run Testo Tests in File with Coverage» in the editor title run menu of a test file', () => {
    const run = entry('editor/title/run', 'testo.runFile');
    const coverage = entry('editor/title/run', 'testo.coverageFile');
    expect(title('testo.coverageFile')).toBe('Run Testo Tests in File with Coverage');
    expect(coverage?.when).toBe(run?.when);
    expect(coverage?.group).toBe('testo@3');
  });

  it('keeps the Explorer entry out of the Command Palette and the file entry under the run entry’s when', () => {
    expect(entry('commandPalette', 'testo.coveragePath')?.when).toBe('false');
    expect(entry('commandPalette', 'testo.coverageFile')?.when).toBe(entry('commandPalette', 'testo.runFile')?.when);
  });
});

const RERUN_KINDS = ['testo.rerun.run', 'testo.rerun.debug', 'testo.rerun.coverage', 'testo.rerun.mutation'];

describe('the «Rerun ▸» submenu (S13 criteria 10, 11)', () => {
  const ROW = 'testo.enabled && view == testo.history && viewItem =~ /^testoRun-/';
  const TITLE = 'testo.enabled && view == testo.results && (testo.panel.replay || testo.panel.complete)';

  it('is a submenu «Rerun» of Run, Debug, Coverage and Mutation, in that order', () => {
    expect(manifest.contributes.submenus.find((each) => each.id === 'testo.rerunAs')?.label).toBe('Rerun');
    expect((manifest.contributes.menus['testo.rerunAs'] ?? []).map((each) => each.command)).toEqual(RERUN_KINDS);
  });

  it('takes the place of the single Repeat Run in a history row’s menu, where Repeat Run was', () => {
    const rowMenu = (manifest.contributes.menus['view/item/context'] ?? []).filter((each) => each.when === ROW);
    expect(rowMenu.find((each) => each.submenu === 'testo.rerunAs')?.group).toBe('1_run@2');
    expect(rowMenu.filter((each) => each.command === 'testo.history.repeat').map((each) => each.group)).toEqual(['inline@2']);
  });

  it('is in the Tests view title menu whenever Repeat Run is', () => {
    const entry = (manifest.contributes.menus['view/title'] ?? []).find((each) => each.submenu === 'testo.rerunAs');
    expect(entry?.when).toBe(TITLE);
    expect(entry?.group?.startsWith('navigation')).toBe(false);
  });

  it('shows its entries only in a Testo workspace, as every Testo menu entry', () => {
    for (const each of manifest.contributes.menus['testo.rerunAs'] ?? []) {
      expect(each.when, each.command).toBe('testo.enabled');
    }
  });
});
