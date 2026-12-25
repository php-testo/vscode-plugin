import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../../src/discovery/phpParser';
import { MutationRun, type Mutant } from '../../../src/testo/infection/model';
import type { ShownMutationRun } from '../../../src/testo/infection/shownRun';
import { ShownRunFiles } from '../../../src/testo/infection/shownRunFiles';
import { countingParser } from '../countingParser';

// #575 points 1, 2 and 4: what the Mutations view reads of a run's files, kept between refreshes.
let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

const CODE = '<?php\n\nclass A\n{\n    // @infection-ignore-all\n    public function f($a) { return $a > 1; }\n    public function g($a) { return $a > 1; }\n}\n';
const F_LINE = '    public function f($a) { return $a > 1; }\n';
const G_LINE = '    public function g($a) { return $a > 1; }\n';

function mutantAt(nodeId: string, file: string, line: number, original: string): Mutant {
  return {
    nodeId,
    file,
    mutatorClass: 'Infection\\Mutator\\ConditionalBoundary\\GreaterThan',
    mutator: 'GreaterThan',
    hash: nodeId,
    status: 'escaped',
    finished: true,
    original,
    mutated: original.replace('> 1', '>= 1'),
    firstLine: line,
    lines: { first: line, count: 1 },
  };
}

function shownRun(mutants: Mutant[], dir = '/runs/1'): ShownMutationRun {
  const run = new MutationRun();
  for (const mutant of mutants) {
    let file = run.files.find((each) => each.path === mutant.file);
    if (file === undefined) {
      file = { nodeId: `f:${mutant.file}`, name: mutant.file, path: mutant.file, mutants: [] };
      run.files.push(file);
    }
    file.mutants.push(mutant);
  }
  return { dir, run, startedAt: 1, localPaths: new Map([['/app/A.php', '/host/A.php']]), fingerprints: new Map() };
}

/** Files on a fake disk and in fake editors, counting what is asked of them. */
function fakeFiles(disk: Record<string, string>, open: Record<string, string> = {}) {
  const counts = { resolve: 0, read: 0, open: 0 };
  const roots = ['/host'];
  const files = new ShownRunFiles({
    roots: () => roots,
    openText: (local) => {
      counts.open++;
      return open[local];
    },
    resolve: (local, inside) => {
      counts.resolve++;
      return inside.some((root) => local.startsWith(`${root}/`)) ? local : undefined;
    },
    read: (local) => {
      counts.read++;
      const text = disk[local];
      return text === undefined ? undefined : Buffer.from(text, 'utf8');
    },
  });
  return { files, counts, disk, open, roots };
}

describe('ShownRunFiles.localPath (#575 point 1)', () => {
  it('resolves each file of the shown run once, however often a refresh asks', () => {
    const { files, counts } = fakeFiles({});
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE), mutantAt('m2', '/app/B.php', 1, F_LINE)]));
    for (let refresh = 0; refresh < 3; refresh++) {
      files.refresh();
      expect(files.localPath('/app/A.php')).toBe('/host/A.php');
      expect(files.localPath('/app/B.php')).toBeUndefined();
      expect(files.isRunFile('/host/A.php')).toBe(true);
      expect(files.isRunFile('/host/C.php')).toBe(false);
    }
    expect(counts.resolve).toBe(2);
  });

  it('resolves again after another run is shown or the files are read again', () => {
    const { files, counts } = fakeFiles({});
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE)]));
    files.localPath('/app/A.php');
    files.reread();
    files.localPath('/app/A.php');
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE)], '/runs/2'));
    files.localPath('/app/A.php');
    expect(counts.resolve).toBe(3);
  });

  // #578: a workspace folder added or removed changes which files lie inside one.
  it('resolves again, and reads again, once the workspace folders change', () => {
    const { files, counts, roots } = fakeFiles({ '/host/A.php': 'saved' });
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE), mutantAt('m2', '/other/B.php', 1, F_LINE)]));
    expect(files.currentText('/app/A.php')).toBe('saved');
    expect(files.isRunFile('/other/B.php')).toBe(false);
    roots.splice(0, roots.length, '/other');
    expect(files.localPath('/app/A.php')).toBeUndefined();
    expect(files.currentText('/app/A.php')).toBeUndefined();
    expect(files.localPath('/other/B.php')).toBe('/other/B.php');
    expect(files.isRunFile('/other/B.php')).toBe(true);
    expect(counts.resolve).toBe(4);
  });

  it('knows no file while no run is shown', () => {
    const { files } = fakeFiles({});
    expect(files.localPath('/app/A.php')).toBeUndefined();
    expect(files.isRunFile('/host/A.php')).toBe(false);
  });
});

describe('ShownRunFiles.currentText', () => {
  it('reads the editor’s text first, the saved bytes otherwise, each saved file once until it is read again', () => {
    const { files, counts, disk, open } = fakeFiles({ '/host/A.php': 'saved' });
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE)]));
    expect(files.currentText('/app/A.php')).toBe('saved');
    expect(files.currentText('/app/A.php')).toBe('saved');
    expect(counts.read).toBe(1);
    open['/host/A.php'] = 'edited';
    expect(files.currentText('/app/A.php')).toBe('edited');
    disk['/host/A.php'] = 'saved again';
    delete open['/host/A.php'];
    expect(files.currentText('/app/A.php')).toBe('saved');
    files.reread();
    expect(files.currentText('/app/A.php')).toBe('saved again');
  });
});

describe('ShownRunFiles.mutantContexts (#575 point 2)', () => {
  it('asks each file’s text once per refresh, for Apply and for Ignore both', () => {
    const { files, counts } = fakeFiles({}, { '/host/A.php': CODE });
    files.parser = parser;
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE), mutantAt('m2', '/app/A.php', 7, G_LINE)]));
    expect([...files.mutantContexts()]).toEqual([['m1', 'testoMutant.apply.ignored'], ['m2', 'testoMutant.apply']]);
    expect(counts.open).toBe(1);
  });

  it('parses a file again only when its text changed', () => {
    const counting = countingParser(parser);
    const { files, open } = fakeFiles({}, { '/host/A.php': CODE });
    files.parser = counting.parser;
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE), mutantAt('m2', '/app/A.php', 7, G_LINE)]));
    files.mutantContexts();
    files.refresh();
    files.mutantContexts();
    expect(counting.parses()).toBe(1);
    open['/host/A.php'] = CODE.replace('    // @infection-ignore-all\n', '    // nothing\n');
    files.refresh();
    expect([...files.mutantContexts()]).toEqual([['m1', 'testoMutant.apply'], ['m2', 'testoMutant.apply']]);
    expect(counting.parses()).toBe(2);
  });

  it('works out a mutant a live run adds to a file whose text stayed', () => {
    const { files } = fakeFiles({}, { '/host/A.php': CODE });
    files.parser = parser;
    const shown = shownRun([mutantAt('m2', '/app/A.php', 7, G_LINE)]);
    files.show(shown);
    expect([...files.mutantContexts()]).toEqual([['m2', 'testoMutant.apply']]);
    shown.run.files[0]?.mutants.push(mutantAt('m1', '/app/A.php', 6, F_LINE));
    files.refresh();
    expect(files.mutantContexts().get('m1')).toBe('testoMutant.apply.ignored');
  });

  it('tells the applied mutants: those the file reads mutated', () => {
    const { files, open } = fakeFiles({}, { '/host/A.php': CODE });
    files.show(shownRun([mutantAt('m1', '/app/A.php', 6, F_LINE), mutantAt('m2', '/app/A.php', 7, G_LINE)]));
    expect([...files.appliedMutants()]).toEqual([]);
    open['/host/A.php'] = CODE.replace(G_LINE, G_LINE.replace('> 1', '>= 1'));
    expect([...files.appliedMutants()]).toEqual([]);
    files.refresh();
    expect([...files.appliedMutants()]).toEqual(['m2']);
  });
});
