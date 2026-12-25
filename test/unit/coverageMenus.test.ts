import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// S13 criterion 10: wherever a menu offers a Testo run and a mutation entry, it offers a Coverage entry too.

interface MenuEntry {
  readonly command: string;
  readonly when?: string;
  readonly group?: string;
}

interface Manifest {
  readonly contributes: {
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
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
    expect(coverage?.group).toBe('testo@1');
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
