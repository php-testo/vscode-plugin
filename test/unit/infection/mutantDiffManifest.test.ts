import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Spec S18 criteria 1, 4–6: the «Mutant Diff» view right after «Mutations», and its title: one mode button at a time,
// Apply or Revert by the shown mutant's row context, Open Diff in Editor while a mutant is shown; each entry starts with
// testo.enabled, so nothing of Testo shows outside a Testo project.

interface View {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
  readonly when?: string;
}

interface MenuEntry {
  readonly command: string;
  readonly when?: string;
  readonly group?: string;
}

interface Manifest {
  readonly contributes: {
    readonly views: Readonly<Record<string, readonly View[]>>;
    readonly commands: readonly { readonly command: string; readonly title: string; readonly icon?: string }[];
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
    readonly keybindings?: readonly { readonly command: string; readonly key: string; readonly when?: string }[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const { views, commands, menus } = manifest.contributes;
const PREFIX = 'testo.mutantDiff.';

function titleEntry(command: string): MenuEntry | undefined {
  return menus['view/title']?.find((entry) => entry.command === command);
}

describe('the «Mutant Diff» view (spec S18, criterion 1)', () => {
  it('is a webview view right after «Mutations» in the Mutations container, under testo.enabled', () => {
    const ids = (views['testo-mutations'] ?? []).map((view) => view.id);
    expect(ids.indexOf('testo.mutantDiff')).toBe(ids.indexOf('testo.mutations') + 1);
    expect(views['testo-mutations']?.find((view) => view.id === 'testo.mutantDiff')).toEqual({
      id: 'testo.mutantDiff',
      name: 'Mutant Diff',
      type: 'webview',
      when: 'testo.enabled',
    });
  });
});

describe('the title of «Mutant Diff» (spec S18, criteria 4–6)', () => {
  it('offers the mode that is not shown, one at a time (criterion 4)', () => {
    expect(titleEntry(`${PREFIX}unified`)?.when).toBe("testo.enabled && view == testo.mutantDiff && testo.mutantDiff.mode == 'sideBySide'");
    expect(titleEntry(`${PREFIX}sideBySide`)?.when).toBe("testo.enabled && view == testo.mutantDiff && testo.mutantDiff.mode != 'sideBySide'");
  });

  it('offers Apply or Revert by the shown mutant\'s row context (criterion 5)', () => {
    expect(titleEntry(`${PREFIX}apply`)?.when).toBe('testo.enabled && view == testo.mutantDiff && testo.mutantDiff.context =~ /^testoMutant\\.apply/');
    expect(titleEntry(`${PREFIX}revert`)?.when).toBe("testo.enabled && view == testo.mutantDiff && testo.mutantDiff.context == 'testoMutant.revert'");
  });

  it('offers Open Diff in Editor while a mutant is shown (criterion 6)', () => {
    expect(titleEntry(`${PREFIX}openInEditor`)?.when).toBe('testo.enabled && view == testo.mutantDiff && testo.mutantDiff.shown');
  });

  it('names its commands as the spec does, with an icon each, and keeps them out of the Command Palette', () => {
    const own = commands.filter((each) => each.command.startsWith(PREFIX));
    expect(own.map((each) => [each.command, each.title])).toEqual([
      [`${PREFIX}unified`, 'Unified'],
      [`${PREFIX}sideBySide`, 'Side by Side'],
      [`${PREFIX}apply`, 'Apply Mutation'],
      [`${PREFIX}revert`, 'Revert Mutation'],
      [`${PREFIX}openInEditor`, 'Open Diff in Editor'],
    ]);
    for (const each of own) {
      expect(each.icon, each.command).toMatch(/^\$\(/);
      expect(titleEntry(each.command)?.group, each.command).toMatch(/^navigation/);
      expect(menus.commandPalette?.find((entry) => entry.command === each.command)?.when, each.command).toBe('false');
    }
  });
});

describe('Enter on «Mutations» (spec S18, criterion 8)', () => {
  it('opens the selected mutant\'s source while the tree, not an input, has focus', () => {
    expect(manifest.contributes.keybindings ?? []).toContainEqual({
      command: 'testo.mutations.openSelected',
      key: 'enter',
      when: 'testo.enabled && focusedView == testo.mutations && !inputFocus',
    });
  });
});
