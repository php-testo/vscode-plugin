import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { setupCheckContext, type SetupCheck, type SetupFix } from '../../../src/testo/infection/setupChecks';

// Spec S13, criteria 12-14: each failed check of the setup list offers its fixes on its row, inline and in its
// context menu; a passed check offers none; «Check Mutation Testing Setup» is in the Command Palette.

interface MenuEntry {
  readonly command?: string;
  readonly submenu?: string;
  readonly when?: string;
  readonly group?: string;
}

interface Manifest {
  readonly contributes: {
    readonly commands: readonly { readonly command: string; readonly title: string }[];
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
    readonly viewsWelcome: readonly { readonly view: string }[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const { commands, menus } = manifest.contributes;

function check(id: SetupCheck['id'], passed: boolean, fixes: readonly SetupFix[]): SetupCheck {
  return { id, passed, text: '', fixes };
}

/** The fixes the row menus offer for [context], in the inline group or the context menu. */
function offered(context: string, inline: boolean): string[] {
  return (menus['view/item/context'] ?? [])
    .filter((entry) => (entry.command ?? '').startsWith('testo.mutation.setup.') && (entry.group ?? '').startsWith('inline') === inline)
    .filter((entry) => {
      const match = /view == testo\.mutations && viewItem =~ \/(.+?)\/$/.exec(entry.when ?? '');
      return match?.[1] !== undefined && new RegExp(match[1]).test(context);
    })
    .map((entry) => (entry.command ?? '').slice('testo.mutation.setup.'.length));
}

describe('setup list menus (spec S13, criteria 12-14)', () => {
  const failed: readonly SetupCheck[] = [
    check('driver', false, ['openSettings', 'howToInstall']),
    check('infection', false, ['installInfection']),
    check('adapter', false, ['installInfection']),
    check('config', false, ['createConfig']),
    check('run', false, ['runAllWithMutation']),
  ];

  it('offers the fixes of each failed check on its row, inline and in its context menu', () => {
    for (const each of failed) {
      expect(offered(setupCheckContext(each), true), each.id).toEqual(each.fixes);
      expect(offered(setupCheckContext(each), false), each.id).toEqual(each.fixes);
    }
  });

  it('offers no fix on a passed check', () => {
    for (const each of failed) {
      expect(offered(setupCheckContext({ ...each, passed: true, fixes: [] }), true).length).toBe(0);
    }
  });

  it('titles each fix as the spec names it, and offers the check in the Command Palette', () => {
    const title = (command: string): string | undefined => commands.find((each) => each.command === command)?.title;
    expect(title('testo.mutation.setup.installInfection')).toBe('Install Infection');
    expect(title('testo.mutation.setup.createConfig')).toBe('Create infection.json5');
    expect(title('testo.mutation.checkSetup')).toBe('Check Mutation Testing Setup');
    expect((menus['commandPalette'] ?? []).find((each) => each.command === 'testo.mutation.checkSetup')?.when).toBe('testo.enabled');
  });

  it('replaces the welcome of the Mutations view by the setup list (criterion 12)', () => {
    expect(manifest.contributes.viewsWelcome.some((each) => each.view === 'testo.mutations')).toBe(false);
  });
});
