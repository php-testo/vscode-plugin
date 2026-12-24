import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runContextValue } from '../../src/testo/historyRows';

// S9 criterion 2: «Mutate» and «Mutation Runs…» on a complete history row, «Open Mutation Report» only once a report
// exists; the retention check marks stay on every row. The `when` clauses of package.json must match the row's
// contextValue.

interface MenuEntry {
  readonly command: string;
  readonly when?: string;
}

interface Manifest {
  readonly contributes: {
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
    readonly commands: readonly { readonly command: string; readonly toggled?: string }[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;

function rowRegex(clause: string | undefined): RegExp {
  const match = /view == testo\.history && viewItem =~ \/(.+?)\/(?:"|$|\s)/.exec(clause ?? '');
  if (match?.[1] === undefined) {
    throw new Error(`no history row clause in ${clause ?? '(none)'}`);
  }
  return new RegExp(match[1]);
}

function rowMenu(command: string): RegExp {
  const entry = (manifest.contributes.menus['view/item/context'] ?? []).find((each) => each.command === command);
  return rowRegex(entry?.when);
}

const running = runContextValue({ retention: 'auto' }, false);
const complete = runContextValue({ retention: 'auto', endedAt: 2 }, false);
const reported = runContextValue({ retention: 'locked', endedAt: 2 }, true);

describe('history row menus (S9 criterion 2)', () => {
  it('offers Mutate and Mutation Runs… on a complete run only', () => {
    for (const command of ['testo.mutate', 'testo.mutationRuns']) {
      expect(rowMenu(command).test(running), command).toBe(false);
      expect(rowMenu(command).test(complete), command).toBe(true);
      expect(rowMenu(command).test(reported), command).toBe(true);
    }
  });

  it('offers Open Mutation Report only once a mutation run wrote its report', () => {
    expect(rowMenu('testo.openMutationReport').test(complete)).toBe(false);
    expect(rowMenu('testo.openMutationReport').test(reported)).toBe(true);
  });

  it('keeps the retention check mark of every row', () => {
    const toggled = (command: string): RegExp =>
      rowRegex(manifest.contributes.commands.find((each) => each.command === command)?.toggled);
    expect(toggled('testo.history.keep').test(running)).toBe(true);
    expect(toggled('testo.history.lock').test(reported)).toBe(true);
    expect(toggled('testo.history.lock').test(complete)).toBe(false);
  });
});
