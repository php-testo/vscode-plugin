import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import type { MutationRunResult } from '../../src/testo/infection/launch';
import { MutationRun } from '../../src/testo/infection/model';
import { ONE_PROCESS_PER_FOLDER } from '../../src/testo/infection/mutationProfile';
import type { MutationViewRow } from '../../src/testo/infection/view';
import type { MutationRunRow } from '../../src/vscode/mutation/mutationRunsView';
import { useTestPhp } from './testItems';

// Spec S9 criteria 13-16 on a kept mutation run made of the fixture of `KT:TestoMutationStreamTest.kt`: 19 mutants of
// one file, 16 killed, 2 timed out, 1 escaped (ReturnRemoval); Infection printed «Covered Code MSI: 94%».
const ESCAPED_HASH = '7fef23dae843ecb8be780d94655a9f77';

/** A kept mutation run of the fixture stream and text log in a fresh folder. */
function keptRun(localPaths: Readonly<Record<string, string>> = {}, processFolder?: string, name = '1000'): string {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(workspace !== undefined);
  const fixtures = path.join(workspace, '..', 'infection');
  const dir = path.join(processFolder ?? path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'testo-mutations-')), 'p1'), 'infection', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(fixtures, 'retry.teamcity.txt'), path.join(dir, 'stream.log'));
  fs.copyFileSync(path.join(fixtures, 'retry.mutations.log'), path.join(dir, 'mutations.log'));
  fs.writeFileSync(
    path.join(dir, 'mutation.json'),
    JSON.stringify({ title: 'retry', startedAt: 1_000, finishedAt: 13_000, exitCode: 0, stopped: false, rerunStopped: false, unconfirmedAt: 0, expected: 19, localPaths, msi: 94, escaped: 1, mutants: 19, fingerprints: {}, scores: {} }),
  );
  return dir;
}

/** The workspace folders a test made for a mutated file: Infection's paths must lie in a workspace folder. */
async function until(check: () => boolean, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const MUTATED_PREFIX = 'mutated-';

/**
 * Deletes [folder]. On Windows a folder of the watched workspace can stay locked for seconds while the extension host is
 * busy (#562); one still locked is left to the next run, which deletes it before its tests, and git ignores it.
 */
async function removeMutatedFolder(folder: string): Promise<void> {
  await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => undefined);
}

describe('the Mutations view (S9.2)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    for (const left of fs.readdirSync(workspace).filter((name) => name.startsWith(MUTATED_PREFIX))) {
      await removeMutatedFolder(path.join(workspace, left));
    }
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  it('registers its commands', async () => {
    const commands = new Set(await vscode.commands.getCommands(true));
    for (const id of ['selectRun', 'stop', 'pin', 'unpin', 'showOnlyEscaped', 'showAll', 'groupByFile', 'groupByMutator', 'groupByStatus', 'filterByMutator', 'showDiff', 'showOutput', 'editSource', 'options', 'rerun', 'rerunEscaped', 'rerunMutationTesting', 'apply', 'revert', 'ignore', 'tests', 'copyId']) {
      assert.ok(commands.has(`testo.mutations.${id}`), id);
    }
    // The run actions of S9.3 (criterion 2).
    for (const id of ['testo.mutate', 'testo.mutationRuns', 'testo.openMutationReport']) {
      assert.ok(commands.has(id), id);
    }
  });

  // Criteria 13, 14: rows by file and by status, the summary message, «Show Only Escaped».
  it('shows a kept run by file and by status, with its score', async () => {
    assert.equal(api.mutations.showArchived(keptRun()), true);
    await vscode.commands.executeCommand('testo.mutations.groupByFile');
    const files = api.mutations.rows();
    assert.deepEqual(files.map((row) => row.label), ['plugin/retry/src/Interceptor/RetryPolicyRunInterceptor.php']);
    assert.deepEqual(files[0]?.description.slice(0, 2), ['1 escaped', '19 of 19']);
    assert.match(api.mutations.message() ?? '', /^MSI 94% {2}· {2}covered 94% {2}· {2}1 escaped {2}· {2}19 of 19 {2}· {2}12s$/);

    await vscode.commands.executeCommand('testo.mutations.groupByStatus');
    assert.deepEqual(api.mutations.rows().map((row) => [row.label, row.description.join(' ')]), [['Killed', '16'], ['Escaped', '1'], ['Timed out', '2']]);

    await vscode.commands.executeCommand('testo.mutations.showOnlyEscaped');
    assert.deepEqual(api.mutations.rows().map((row) => row.label), ['Escaped']);
    await vscode.commands.executeCommand('testo.mutations.showAll');
    await vscode.commands.executeCommand('testo.mutations.groupByFile');
  });

  // Criterion 22: «Copy Mutation ID» copies the hashes of the chosen mutants, one per line.
  it('copies the mutation ID of the chosen mutants', async () => {
    assert.equal(api.mutations.showArchived(keptRun()), true);
    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    const mutants = api.mutations.rows(file).flatMap((row) => (row.kind === 'mutant' ? [row] : []));
    const escaped = mutants.find((row) => row.mutant.hash === ESCAPED_HASH);
    const other = mutants.find((row) => row !== escaped);
    assert.ok(escaped !== undefined && other !== undefined);
    await vscode.commands.executeCommand('testo.mutations.copyId', escaped, [escaped, other]);
    assert.equal(await vscode.env.clipboard.readText(), `${ESCAPED_HASH}\n${other.mutant.hash}`);
  });

  // Criterion 16: a selected mutant opens the diff of its code; «Show Output» opens what its tests printed.
  it('opens the diff and the output of a mutant', async () => {
    assert.equal(api.mutations.showArchived(keptRun()), true);
    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    const escaped = api.mutations.rows(file).find((row) => row.kind === 'mutant' && row.mutant.hash === ESCAPED_HASH);
    assert.ok(escaped !== undefined);

    await vscode.commands.executeCommand('testo.mutations.showDiff', escaped);
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab?.input instanceof vscode.TabInputTextDiff, 'a diff editor is open');
    assert.match(tab.label, /^ReturnRemoval · RetryPolicyRunInterceptor\.php: Original ↔ Mutant/);
    const original = await vscode.workspace.openTextDocument(tab.input.original);
    assert.match(original.getText(), /return \$result->withSummary/);
    const mutated = await vscode.workspace.openTextDocument(tab.input.modified);
    assert.doesNotMatch(mutated.getText(), /return \$result->withSummary/);

    await vscode.commands.executeCommand('testo.mutations.showOutput', escaped);
    const output = vscode.window.activeTextEditor?.document;
    assert.equal(output?.uri.scheme, 'testo-mutation');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  // Spec S18 criteria 2, 3: «Mutant Diff» follows the selection of «Mutations».
  it('shows the selected mutant in «Mutant Diff»', async () => {
    const dir = keptRun();
    assert.equal(api.mutations.showArchived(dir), true);
    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    const escaped = api.mutations.rows(file).find((row) => row.kind === 'mutant' && row.mutant.hash === ESCAPED_HASH);
    assert.ok(escaped?.kind === 'mutant');

    await vscode.commands.executeCommand('testo.mutations.revealMutant', dir, escaped.mutant.nodeId);
    for (let wait = 0; wait < 50 && api.mutations.mutantDiff().kind !== 'diff'; wait++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const shown = api.mutations.mutantDiff();
    assert.ok(shown.kind === 'diff', 'the selected mutant is shown');
    assert.equal(shown.title, 'ReturnRemoval · RetryPolicyRunInterceptor.php');
    const removed = shown.diff.unified.find((line) => line.kind === 'removed');
    assert.equal(removed?.text.trim(), 'return $result->withSummary($result->summary->merge($discarded));');
    assert.equal(removed.original, 80);
  });

  // Spec S18 criteria 7-9: a click on a mutant row only selects it; a second click on it within 500 ms and Enter open
  // its source at the line of the text log (80) and the column of its byte offset 2664 (from the fixture's stream).
  it('opens the source of a mutant on a double-click and on Enter, at the mutated column', async () => {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    assert.equal(api.mutations.showArchived(keptRun()), true);
    const fileRow = api.mutations.rows()[0];
    assert.ok(fileRow !== undefined);
    const fixture = api.mutations.rows(fileRow).find((row) => row.kind === 'mutant' && row.mutant.hash === ESCAPED_HASH);
    assert.ok(fixture?.kind === 'mutant');
    // Line 80 starts at byte 2652: «<?php», 77 lines of 33 characters, one of 27, each with its newline; then 12 spaces.
    const openFile = (): string | undefined => vscode.window.activeTextEditor?.document.uri.fsPath;
    const cursor = (): [number, number] | undefined => {
      const active = vscode.window.activeTextEditor?.selection.active;
      return active === undefined ? undefined : [active.line, active.character];
    };
    const folder = fs.mkdtempSync(path.join(workspace, MUTATED_PREFIX));
    const local = path.join(folder, 'RetryPolicyRunInterceptor.php');
    fs.writeFileSync(local, `<?php\n${`${'/'.repeat(33)}\n`.repeat(77)}${'/'.repeat(27)}\n${' '.repeat(12)}return $result->withSummary($result->summary->merge($discarded));\n`);
    try {
      const dir = keptRun({ [fixture.mutant.file]: local });
      assert.equal(api.mutations.showArchived(dir), true);
      const escaped = api.mutations.rows(api.mutations.rows()[0]).find((row) => row.kind === 'mutant' && row.mutant.hash === ESCAPED_HASH);
      assert.ok(escaped?.kind === 'mutant');
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');

      await vscode.commands.executeCommand('testo.mutations.rowClick', escaped);
      assert.equal(openFile(), undefined, 'one click opens no editor');
      await vscode.commands.executeCommand('testo.mutations.rowClick', escaped);
      assert.equal(openFile(), vscode.Uri.file(local).fsPath, 'a double-click opens the source');
      assert.deepEqual(cursor(), [79, 12]);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');

      await vscode.commands.executeCommand('testo.mutations.revealMutant', dir, escaped.mutant.nodeId);
      for (let wait = 0; wait < 50 && api.mutations.mutantDiff().kind !== 'diff'; wait++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await vscode.commands.executeCommand('testo.mutations.openSelected');
      assert.equal(openFile(), vscode.Uri.file(local).fsPath, 'Enter opens the source');
      assert.deepEqual(cursor(), [79, 12]);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await removeMutatedFolder(folder);
    }
  });

  // Criterion 16, #556 point 5: while the mutated file is unchanged on disk, the diff compares the whole file.
  it('opens the diff of the whole file while the mutated file is unchanged', async () => {
    assert.equal(api.mutations.showArchived(keptRun()), true);
    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    const escaped = api.mutations.rows(file).find((row) => row.kind === 'mutant' && row.mutant.hash === ESCAPED_HASH);
    assert.ok(escaped?.kind === 'mutant' && escaped.mutant.original !== undefined && escaped.mutant.firstLine !== undefined);
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    const folder = fs.mkdtempSync(path.join(workspace, MUTATED_PREFIX));
    const local = path.join(folder, 'RetryPolicyRunInterceptor.php');
    const text = `<?php\n${'// line\n'.repeat(escaped.mutant.firstLine - 2)}${escaped.mutant.original}`;
    fs.writeFileSync(local, text);
    try {
      assert.equal(api.mutations.showArchived(keptRun({ [escaped.mutant.file]: local })), true);
      await vscode.commands.executeCommand('testo.mutations.showDiff', escaped);
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
      assert.ok(tab?.input instanceof vscode.TabInputTextDiff, 'a diff editor is open');
      assert.equal(tab.label, 'ReturnRemoval · RetryPolicyRunInterceptor.php: Original ↔ Mutant');
      const original = await vscode.workspace.openTextDocument(tab.input.original);
      assert.equal(original.getText(), text);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await removeMutatedFolder(folder);
    }
  });

  // Criteria 9, 11: a live run shows its running mutants, Stop ends it, and the view keeps it once it ended.
  it('follows a live run, stops it, and shows it when it ended', async () => {
    const run = new MutationRun();
    run.expected = 2;
    run.files.push({ nodeId: 'f', name: 'src/math.php', path: '/app/src/math.php', mutants: [
      { nodeId: 'm1', file: '/app/src/math.php', mutatorClass: 'Infection\\Mutator\\Arithmetic\\Plus', mutator: 'Plus', hash: 'a1', status: 'killed', finished: true },
      { nodeId: 'm2', file: '/app/src/math.php', mutatorClass: 'Infection\\Mutator\\Arithmetic\\Minus', mutator: 'Minus', hash: 'b2', finished: false },
    ] });
    let stops = 0;
    let end: (result: MutationRunResult) => void = () => undefined;
    const finished = new Promise<MutationRunResult>((resolve) => { end = resolve; });
    void api.mutations.follow({ kind: 'started', dir: path.join(os.tmpdir(), 'testo-live-run'), run, finished, released: finished.then(() => undefined), stop: () => { stops++; return Promise.resolve({ kind: 'stopped', exitCode: null }); }, holdsProcess: false }, 'All tests');

    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    assert.deepEqual(api.mutations.rows(file).map((row) => row.icon), ['killed', 'running']);
    await vscode.commands.executeCommand('testo.mutations.stop');
    assert.equal(stops, 1);

    end({ run, info: { title: 'All tests', startedAt: 1_000, finishedAt: 4_000, exitCode: null, stopped: true, rerunStopped: false, unconfirmedAt: 0, localPaths: new Map(), fingerprints: new Map() }, outcome: { kind: 'stopped', exitCode: null }, fate: 'keep' });
    await finished;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(api.mutations.rows(file).map((row) => row.icon), ['killed', 'unfinished']);
    assert.equal(api.mutations.message(), 'MSI 100%  ·  covered 100%  ·  0 escaped  ·  1 of 2  ·  3s');
  });

  // S22 criterion 7: the Explorer in the sidebar; Infection's start brings up the Mutations view with the run it follows.
  it('shows the Mutations view when Infection starts', async () => {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(workspace, 'tests', 'GreeterTest.php')));
    await vscode.commands.executeCommand('workbench.view.explorer');
    await until(() => !api.mutations.visible());
    const run = new MutationRun();
    run.files.push({ nodeId: 'f', name: 'src/shown.php', path: '/app/src/shown.php', mutants: [
      { nodeId: 'm1', file: '/app/src/shown.php', mutatorClass: 'Infection\\Mutator\\Arithmetic\\Plus', mutator: 'Plus', hash: 'c3', status: 'killed', finished: true },
    ] });
    let end: (result: MutationRunResult) => void = () => undefined;
    const finished = new Promise<MutationRunResult>((resolve) => { end = resolve; });
    void api.mutations.follow({ kind: 'started', dir: path.join(os.tmpdir(), 'testo-shown-run'), run, finished, released: finished.then(() => undefined), stop: () => Promise.resolve({ kind: 'stopped', exitCode: null }), holdsProcess: false }, 'All tests');

    await until(() => api.mutations.visible());
    assert.equal(api.mutations.rows()[0]?.label, 'src/shown.php');
    end({ run, info: { title: 'All tests', startedAt: 1_000, finishedAt: 2_000, exitCode: null, stopped: true, rerunStopped: false, unconfirmedAt: 0, localPaths: new Map(), fingerprints: new Map() }, outcome: { kind: 'stopped', exitCode: null }, fate: 'keep' });
    await finished;
  });

  // Criterion 2, #558 point 11: «Mutate» on a run whose workspace folder had two processes is refused through the command.
  it('refuses Mutate on a run with two processes in one folder', async function () {
    this.timeout(180000);
    await useTestPhp();
    await api.run(new vscode.TestRunRequest());
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html !== undefined);
    const folder = path.dirname(path.dirname(html.path));
    const record = path.join(folder, 'run.json');
    const manifest = JSON.parse(fs.readFileSync(record, 'utf8')) as { processes: unknown[] };
    const [first] = manifest.processes;
    assert.ok(first !== undefined);
    fs.writeFileSync(record, JSON.stringify({ ...manifest, processes: [first, first] }));

    const refused: unknown = await vscode.commands.executeCommand('testo.mutate', { id: path.basename(folder), path: folder, manifest });
    assert.equal(refused, ONE_PROCESS_PER_FOLDER);
  });

  // Criterion 19, #564 point 11: «Rerun Mutation Testing» starts the shown run's own process again, here refused by
  // criterion 3 as a plain run of the fixture has no coverage reports and a failing test.
  it('reruns mutation testing of the shown run\'s process', async function () {
    this.timeout(180000);
    await useTestPhp();
    await api.run(new vscode.TestRunRequest());
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html !== undefined);
    const folder = path.dirname(path.dirname(html.path));
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'run.json'), 'utf8')) as { label: string };
    assert.equal(api.mutations.showArchived(keptRun({}, path.join(folder, 'p0'))), true);
    await vscode.commands.executeCommand('workbench.view.explorer');
    await until(() => !api.mutations.visible());

    const notice: unknown = await vscode.commands.executeCommand('testo.mutations.rerunMutationTesting');
    assert.equal(typeof notice, 'string');
    // S22 criterion 8: Infection did not start, so the sidebar stays where it was.
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(api.mutations.visible(), false);
    assert.ok(String(notice).startsWith(`Mutation testing: ${manifest.label}. Mutation testing needs a run`), String(notice));
  });

  // Criterion 2 (S9.6): «Mutate This File» narrows a mutation run of the folder's newest ready coverage run to the file;
  // here it gets as far as looking for Infection, which the fixture does not install. A file it did not cover is refused.
  it('mutates a file the newest ready coverage run covered', async function () {
    this.timeout(180000);
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    await useTestPhp();
    await api.run(new vscode.TestRunRequest());
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html !== undefined);
    const folder = path.dirname(path.dirname(html.path));
    const record = path.join(folder, 'run.json');
    const manifest = JSON.parse(fs.readFileSync(record, 'utf8')) as { processes: { exitCode: number | null }[] };
    const [first] = manifest.processes;
    assert.ok(first !== undefined);
    fs.writeFileSync(record, JSON.stringify({ ...manifest, profile: 'coverage', cancelled: false, processes: [{ ...first, exitCode: 0 }] }));
    const p0 = path.join(folder, 'p0');
    fs.mkdirSync(path.join(p0, 'coverage-xml'), { recursive: true });
    fs.writeFileSync(path.join(p0, 'junit.xml'), '<testsuites/>');
    fs.writeFileSync(
      path.join(p0, 'coverage-xml', 'index.xml'),
      `<phpunit><project source="${workspace}"><directory name="/"><file name="math.php" href="src/math.php.xml"><totals><lines total="3" executed="2"/></totals></file></directory></project></phpunit>`,
    );

    const notice: unknown = await vscode.commands.executeCommand('testo.mutateFile', vscode.Uri.file(path.join(workspace, 'src', 'math.php')));
    assert.ok(String(notice).startsWith('Infection is not installed where Testo looks for it:'), String(notice));

    const refused: unknown = await vscode.commands.executeCommand('testo.mutateFile', vscode.Uri.file(path.join(workspace, 'testo.php')));
    assert.match(String(refused), /^Mutation testing: testo\.php\. The run .+ covered nothing there\.$/);
  });

  // #575 points 3 and 5: a change of the history other than a run archived, here the retention of the shown run (an
  // import and Clear History fire the same event), reaches the editor marks and the Mutate menus.
  it('hears a change of the history that archives no run', async function () {
    this.timeout(180000);
    await useTestPhp();
    // The panel's run, which the retention commands act on without a row.
    await api.run(new vscode.TestRunRequest());
    const marks = api.mutations.marks;
    const original = marks.historyChanged.bind(marks);
    let heard = 0;
    marks.historyChanged = () => {
      heard++;
      original();
    };
    // Each command fires the event before it returns; a late event of the run above may add to the count (#578).
    const heardDuring = async (command: string): Promise<number> => {
      const before = heard;
      await vscode.commands.executeCommand(command);
      return heard - before;
    };
    try {
      assert.ok(await heardDuring('testo.history.lock') >= 1, 'lock');
      assert.ok(await heardDuring('testo.history.keep') >= 1, 'keep');
    } finally {
      Reflect.deleteProperty(marks, 'historyChanged');
    }
  });

  // Criterion 25 (S9.6): the report opens in a webview tab, its Back link blanked; Copy Path copies its path.
  it('opens the mutation report in a tab and copies its path', async () => {
    const dir = keptRun();
    const report = path.join(dir, 'report.html');
    fs.writeFileSync(report, '<!DOCTYPE html>\n<html>\n<body>\n<a href="/">Back</a>\n<mutation-test-report-app></mutation-test-report-app>\n</body>\n</html>');

    await api.mutations.openReport(report);
    assert.equal(fs.readFileSync(report, 'utf8').includes('<a href="/">Back</a>'), false);
    // The tab list follows the new panel a moment later.
    const activeTab = (): vscode.Tab | undefined => vscode.window.tabGroups.activeTabGroup.activeTab;
    for (let wait = 0; wait < 50 && !(activeTab()?.input instanceof vscode.TabInputWebview); wait++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const tab = activeTab();
    assert.ok(tab?.input instanceof vscode.TabInputWebview, String(tab?.label));
    assert.match(tab.input.viewType, /testo\.mutationReport$/);
    await vscode.commands.executeCommand('testo.copyMutationReportPath');
    assert.equal(await vscode.env.clipboard.readText(), report);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });

  // Spec S13, criterion 14: «Check Setup» on a notice of a shown run, or from the palette, shows the list.
  it('leaves the shown run for the setup list on Check Setup', async () => {
    assert.equal(api.mutations.showArchived(keptRun()), true);
    assert.notEqual(api.mutations.topRows()[0]?.kind, 'setupHeader');
    await vscode.commands.executeCommand('testo.mutation.checkSetup');
    assert.deepEqual(api.mutations.topRows().map((row) => row.kind), ['setupHeader']);
    assert.equal(api.mutations.message(), undefined);
  });
});

describe('the Mutation Runs view (S15.1)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  /** The process folder p0 of a fresh Testo run in the history, and that run's label. */
  async function freshRun(): Promise<{ p0: string; label: string; folder: string }> {
    await useTestPhp();
    await api.run(new vscode.TestRunRequest());
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html !== undefined);
    const folder = path.dirname(path.dirname(html.path));
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'run.json'), 'utf8')) as { label: string };
    return { p0: path.join(folder, 'p0'), label: manifest.label, folder };
  }

  const rowOf = (dir: string) => api.mutations.runRows().find((row) => row.dir === dir);

  /** Settles on the view's next change event; rejects when none comes, as `runRows()` re-reads and cannot show one. */
  function nextChange(what: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        listener.dispose();
        reject(new Error(`the view did not change on ${what}`));
      }, 5000);
      const listener = api.mutations.onDidChangeRunRows(() => {
        clearTimeout(timer);
        listener.dispose();
        resolve();
      });
    });
  }

  // Criteria 2-4: a kept mutation run of a Testo run is a row; a click shows it, and its row says so.
  it('lists a kept mutation run of the history and shows it on a click', async function () {
    this.timeout(180000);
    const { p0, label } = await freshRun();
    const dir = keptRun({}, p0);
    const row = rowOf(dir);
    assert.ok(row !== undefined, 'the kept run is a row');
    assert.equal(row.label, `${label}  ·  Failed  ·  MSI 94%  ·  1 escaped  ·  12.00 sec`);
    assert.equal(row.description, new Date(1_000).toLocaleString());
    // IDEA's verdict (S15 v0.2 criterion 2): an escaped mutant fails the run, though Infection exited with 0.
    assert.equal(row.icon, 'failed');

    await vscode.commands.executeCommand('testo.mutationRuns.show', dir);
    assert.equal(rowOf(dir)?.description, `${new Date(1_000).toLocaleString()} · shown`);
    assert.equal(api.mutations.message(), 'MSI 94%  ·  covered 94%  ·  1 escaped  ·  19 of 19  ·  12s');
  });

  // Criterion 5: a row whose folder went away gives the error and is dropped, even if the folder comes back.
  it('drops a row whose folder cannot be read', async function () {
    this.timeout(180000);
    const { p0 } = await freshRun();
    const dir = keptRun({}, p0);
    assert.ok(rowOf(dir) !== undefined);
    const summary = fs.readFileSync(path.join(dir, 'mutation.json'));
    fs.rmSync(dir, { recursive: true, force: true });

    const window = vscode.window as { showErrorMessage: unknown };
    const original = window.showErrorMessage;
    const errors: string[] = [];
    window.showErrorMessage = (message: string) => {
      errors.push(message);
      return Promise.resolve(undefined);
    };
    try {
      await vscode.commands.executeCommand('testo.mutationRuns.show', dir);
    } finally {
      window.showErrorMessage = original;
    }
    assert.deepEqual(errors, [`Cannot read the mutation run in ${dir}.`]);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mutation.json'), summary);
    assert.equal(rowOf(dir), undefined);
  });

  // Criterion 7: a change of the history redraws the list; a Testo run the extension deletes takes its mutation runs
  // with it, on the change event of the deletion. Discard only marks a run; Clear History deletes it.
  it('follows the history', async function () {
    this.timeout(180000);
    const { p0, folder } = await freshRun();
    const dir = keptRun({}, p0);
    assert.ok(rowOf(dir) !== undefined);
    const locked = nextChange('Lock');
    await vscode.commands.executeCommand('testo.history.lock');
    await locked;
    await vscode.commands.executeCommand('testo.history.keep');
    // A newer run for the panel to show, as Clear History leaves the shown run in place.
    await freshRun();

    const window = vscode.window as { showWarningMessage: unknown };
    const original = window.showWarningMessage;
    window.showWarningMessage = () => Promise.resolve('Delete Unlocked');
    const deleted = nextChange('the deletion');
    try {
      await vscode.commands.executeCommand('testo.history.clear');
    } finally {
      window.showWarningMessage = original;
    }
    await deleted;
    assert.equal(fs.existsSync(folder), false, 'the Testo run is deleted');
    assert.equal(rowOf(dir), undefined);
  });

  // Criterion 7: a mutation run that starts is a running row at once, and the same row once it finished and was kept;
  // the prune it ends with (`launch.ts:236-240`, tested in `archive.test.ts`) takes the oldest of six runs away.
  it('changes when a mutation run starts and when it finishes', async function () {
    this.timeout(180000);
    const { p0 } = await freshRun();
    const older = ['0001', '0002', '0003', '0004', '0005'].map((name) => keptRun({}, p0, name));
    const dir = path.join(p0, 'infection', '1000');
    const run = new MutationRun();
    run.expected = 19;
    let end: (result: MutationRunResult) => void = () => undefined;
    const finished = new Promise<MutationRunResult>((resolve) => { end = resolve; });

    const started = nextChange('the start');
    void api.mutations.follow({ kind: 'started', dir, run, finished, released: finished.then(() => undefined), stop: () => Promise.resolve({ kind: 'stopped', exitCode: null }), holdsProcess: false }, 'All tests');
    await started;
    assert.equal(rowOf(dir)?.icon, 'running');

    // What the launch leaves in the folder before it settles: the kept run, and the oldest pruned.
    assert.equal(keptRun({}, p0), dir);
    const [oldest] = older;
    assert.ok(oldest !== undefined && rowOf(oldest) !== undefined);
    fs.rmSync(oldest, { recursive: true, force: true });
    const ended = nextChange('the end');
    end({ run, info: { title: 'All tests', startedAt: 1_000, finishedAt: 13_000, exitCode: 0, stopped: false, rerunStopped: false, unconfirmedAt: 0, localPaths: new Map(), fingerprints: new Map() }, outcome: { kind: 'exited', exitCode: 0 }, fate: 'keep' });
    await finished;
    await ended;
    assert.equal(rowOf(dir)?.icon, 'failed');
    assert.equal(rowOf(oldest), undefined, 'the pruned run leaves the list');
    assert.deepEqual(older.slice(1).map((each) => rowOf(each) !== undefined), [true, true, true, true]);
  });

  // Criterion 7: Discard of a Testo run is a change of the history; Clear History takes its mutation runs away.
  it('changes on Discard and on Clear History of a Testo run', async function () {
    this.timeout(180000);
    const { p0 } = await freshRun();
    const dir = keptRun({}, p0);
    // A newer run for the panel to show, as Clear History leaves the shown run in place.
    await freshRun();
    assert.ok(rowOf(dir) !== undefined);

    const discarded = nextChange('Discard');
    await vscode.commands.executeCommand('testo.history.discard');
    await discarded;

    const window = vscode.window as { showWarningMessage: unknown };
    const original = window.showWarningMessage;
    window.showWarningMessage = () => Promise.resolve('Delete Unlocked');
    const cleared = nextChange('Clear History');
    try {
      await vscode.commands.executeCommand('testo.history.clear');
    } finally {
      window.showWarningMessage = original;
    }
    await cleared;
    assert.equal(rowOf(dir), undefined);
  });
});

describe('the row menu of Mutation Runs (S15.2)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  /** A kept mutation run in p0 of a fresh Testo run, its row, and that Testo run's folder. */
  async function keptRow(): Promise<{ dir: string; folder: string; row: MutationRunRow }> {
    await useTestPhp();
    await api.run(new vscode.TestRunRequest());
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html !== undefined);
    const folder = path.dirname(path.dirname(html.path));
    const dir = keptRun({}, path.join(folder, 'p0'));
    const row = rowOf(dir);
    assert.ok(row !== undefined, 'the kept run is a row');
    return { dir, folder, row };
  }

  const rowOf = (dir: string) => api.mutations.runRows().find((row) => row.dir === dir);

  /** The row of [dir] once [done] holds of it: a pin is stored a moment after the command. */
  async function rowWhen(dir: string, done: (row: MutationRunRow) => boolean): Promise<MutationRunRow | undefined> {
    for (let wait = 0; wait < 50; wait++) {
      const row = rowOf(dir);
      if (row !== undefined && done(row)) {
        return row;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return rowOf(dir);
  }

  it('pins and unpins a row', async function () {
    this.timeout(180000);
    const { dir, row } = await keptRow();
    await vscode.commands.executeCommand('testo.mutationRuns.pin', row);
    const pinned = await rowWhen(dir, (each) => each.icon === 'pinned');
    assert.equal(pinned?.icon, 'pinned');
    assert.match(pinned.context, /^testoMutationRun-pinned-/);

    await vscode.commands.executeCommand('testo.mutationRuns.unpin', pinned);
    const unpinned = await rowWhen(dir, (each) => each.icon !== 'pinned');
    assert.equal(unpinned?.icon, 'failed');
    assert.match(unpinned.context, /^testoMutationRun-unpinned-/);
  });

  it('offers the report of a row once the run wrote one, and opens it in a tab', async function () {
    this.timeout(180000);
    const { dir, row } = await keptRow();
    assert.doesNotMatch(row.context, /-report$/);
    fs.writeFileSync(path.join(dir, 'report.html'), '<!DOCTYPE html>\n<html>\n<body>\n<mutation-test-report-app></mutation-test-report-app>\n</body>\n</html>');
    const withReport = rowOf(dir);
    assert.match(withReport?.context ?? '', /-report$/);

    await vscode.commands.executeCommand('testo.mutationRuns.openReport', withReport);
    const activeTab = (): vscode.Tab | undefined => vscode.window.tabGroups.activeTabGroup.activeTab;
    for (let wait = 0; wait < 50 && !(activeTab()?.input instanceof vscode.TabInputWebview); wait++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const tab = activeTab();
    assert.ok(tab?.input instanceof vscode.TabInputWebview, String(tab?.label));
    assert.match(tab.input.viewType, /testo\.mutationReport$/);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  });

  // As «Rerun Mutation Testing» in the Mutations view (S9 criterion 19): here refused, as the fixture's plain run has no
  // coverage reports.
  it('reruns mutation testing of the row\'s process', async function () {
    this.timeout(180000);
    const { row } = await keptRow();
    assert.match(row.context, /^testoMutationRun-\w+-idle/);
    const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(path.dirname(row.dir))), 'run.json'), 'utf8')) as { label: string };

    const notice: unknown = await vscode.commands.executeCommand('testo.mutationRuns.rerun', row);
    assert.ok(String(notice).startsWith(`Mutation testing: ${manifest.label}. Mutation testing needs a run`), String(notice));
  });

  it('selects the row\'s Testo run in History', async function () {
    this.timeout(180000);
    const { folder, row } = await keptRow();
    assert.equal(row.testoRunId, path.basename(folder));

    assert.equal(await vscode.commands.executeCommand('testo.mutationRuns.revealTestRun', row), true, 'the run is in History');
    // The selection reaches the extension host a moment after the reveal.
    for (let wait = 0; wait < 50 && api.historySelection().length === 0; wait++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.deepEqual(api.historySelection(), [path.basename(folder)]);
  });
});

/** The title of the diff «Mutant Diff» shows once it shows one, as it follows the selection a moment later. */
async function diffTitle(api: TestoExtensionApi): Promise<string | undefined> {
  for (let wait = 0; wait < 50 && api.mutations.mutantDiff().kind !== 'diff'; wait++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const shown = api.mutations.mutantDiff();
  return shown.kind === 'diff' ? shown.title : undefined;
}

/**
 * Runs «Mutants on This Line…» as the line-number menu does, with `{ lineNumber, uri }` (spec S18, assumption 4), and
 * picks the entry labelled [label]; gives each Quick Pick it showed.
 */
async function pickOnLine(uri: vscode.Uri, lineNumber: number, label: string): Promise<{ readonly title: string | undefined; readonly labels: readonly string[] }[]> {
  const window = vscode.window as { showQuickPick: unknown };
  const original = window.showQuickPick;
  const shown: { title: string | undefined; labels: string[] }[] = [];
  window.showQuickPick = (items: readonly vscode.QuickPickItem[], options?: vscode.QuickPickOptions) => {
    shown.push({ title: options?.title, labels: items.map((item) => item.label) });
    return Promise.resolve(items.find((item) => item.label === label));
  };
  try {
    await vscode.commands.executeCommand('testo.mutations.lineMutants', { lineNumber, uri });
  } finally {
    window.showQuickPick = original;
  }
  return shown;
}

// Criteria 23, 24 on the fixture run: a file laid out so that the escaped mutant's code is the whole of line 2.
describe('the mutants in the editor (S9.5)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  it('marks the escaped line, offers its mutants on hover and as Code Actions, and goes with the switch', async () => {
    assert.equal(api.mutations.showArchived(keptRun()), true);
    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    const escaped = api.mutations.rows(file).find((row) => row.kind === 'mutant' && row.mutant.hash === ESCAPED_HASH);
    assert.ok(escaped?.kind === 'mutant' && escaped.mutant.start !== undefined && escaped.mutant.end !== undefined);
    const { start, end } = escaped.mutant;
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    const folder = fs.mkdtempSync(path.join(workspace, MUTATED_PREFIX));
    const local = path.join(folder, 'RetryPolicyRunInterceptor.php');
    const code = 'x'.repeat(end - start + 1);
    fs.writeFileSync(local, `<?php${' '.repeat(start - 6)}\n${code}\n${' '.repeat(4000)}\n`);
    try {
      assert.equal(api.mutations.showArchived(keptRun({ [escaped.mutant.file]: local })), true);
      const document = await vscode.workspace.openTextDocument(local);
      await vscode.window.showTextDocument(document);
      api.mutations.marks.compute();

      const marks = api.mutations.marks.marksOf(local)?.marks;
      const line = marks?.lines.find((each) => each.line === 1);
      assert.equal(line?.worst, 'escaped');
      assert.deepEqual(marks?.underlines.map((each) => [each.start, each.end]), [[{ line: 1, character: 0 }, { line: 1, character: code.length }]]);

      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', document.uri, new vscode.Position(1, 0));
      const hover = hovers.flatMap((each) => each.contents.map((content) => (content instanceof vscode.MarkdownString ? content.value : typeof content === 'string' ? content : ''))).join('\n');
      assert.match(hover, /\*\*Mutants on Line 2\*\*/);
      assert.match(hover, /\[Escaped · ReturnRemoval\]\(command:testo\.mutations\.revealMutant\?/);

      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', document.uri, new vscode.Range(1, 0, 1, 0));
      const titles = actions.map((action) => action.title);
      assert.equal(titles[0], 'Escaped · ReturnRemoval');
      assert.ok(titles.some((title) => /^Rerun These Mutants \(\d+\)$/.test(title)), titles.join(', '));

      // Spec S18, criterion 10: the line-number menu shows on the escaped line, and its Quick Pick lists the hover's
      // entries. The fixture's other mutants mark lines 1 and 3 too; line 4, empty after the last newline, has none.
      assert.ok(api.mutations.marks.markedLines.includes(2), String(api.mutations.marks.markedLines));
      assert.ok(!api.mutations.marks.markedLines.includes(4), String(api.mutations.marks.markedLines));
      const picks = await pickOnLine(document.uri, 2, 'Escaped · ReturnRemoval');
      const [pick, ...more] = picks;
      assert.ok(pick !== undefined && more.length === 0, 'one Quick Pick');
      assert.equal(pick.title, 'Mutants on Line 2');
      assert.equal(pick.labels[0], 'Escaped · ReturnRemoval');
      assert.ok(pick.labels.some((label) => /^Rerun These Mutants \(\d+\)$/.test(label)), pick.labels.join(', '));
      assert.equal(await diffTitle(api), 'ReturnRemoval · RetryPolicyRunInterceptor.php', 'the picked entry reveals the mutant');
      assert.deepEqual(await pickOnLine(document.uri, 4, 'Escaped · ReturnRemoval'), [], 'an unmarked line offers nothing');

      await vscode.commands.executeCommand('testo.mutations.hideMarks');
      assert.equal(api.mutations.marks.marksOf(local), undefined);
      await vscode.commands.executeCommand('testo.mutations.showMarks');
      assert.equal(api.mutations.marks.marksOf(local)?.marks.lines.find((each) => each.line === 1)?.worst, 'escaped');
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await removeMutatedFolder(folder);
    }
  });
});

// Spec S18, criterion 11 and criteria 4-6 on the fixture's escaped mutant: Infection read its snippet from line 77 and
// mutated line 80, `return $result->withSummary(...)`, into an empty line (`retry.mutations.log`). The file below holds
// that snippet at line 77 inside a method, so that it parses and its statement can be ignored.
describe('Apply, Revert and Ignore of a mutant, end to end (S18.3)', () => {
  let api: TestoExtensionApi;
  let folder: string;
  let local: string;
  let dir: string;

  const RETURN = '            return $result->withSummary($result->summary->merge($discarded));\n';
  const HEAD = '<?php\nclass A\n{\n    public function f($result, $discarded, $isFlaky)\n    {\n        while (true) {\n            if (true) {\n';
  const TAIL = '                goto run;\n            }\n\n'
    + RETURN
    + '        }\n\n        $result = $isFlaky && $this->options->markFlaky && $result->status->isSuccessful()\n            ? 1 : 2;\n    }\n}\n';
  // Lines 1-7 are HEAD, 8-76 filler, 77 «goto run;», 80 the return.
  const ORIGINAL = `${HEAD}${'                // filler\n'.repeat(69)}${TAIL}`;
  const MUTATED = ORIGINAL.replace(RETURN, '\n');
  const IGNORED = ORIGINAL.replace(RETURN, `            // @infection-ignore-all\n${RETURN}`);

  before(async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  beforeEach(() => {
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    assert.equal(ORIGINAL.split('\n')[79], RETURN.slice(0, -1), 'the return is line 80');
    folder = fs.mkdtempSync(path.join(workspace, MUTATED_PREFIX));
    local = path.join(folder, 'RetryPolicyRunInterceptor.php');
    fs.writeFileSync(local, ORIGINAL);
    assert.equal(api.mutations.showArchived(keptRun()), true);
    const fixture = escapedRow();
    dir = keptRun({ [fixture.mutant.file]: local });
    assert.equal(api.mutations.showArchived(dir), true);
  });

  afterEach(async () => {
    await vscode.commands.executeCommand('testo.mutantDiff.unified');
    for (let open = 0; open < 5 && vscode.window.activeTextEditor !== undefined; open++) {
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await removeMutatedFolder(folder);
  });

  function escapedRow(): Extract<MutationViewRow, { kind: 'mutant' }> {
    const file = api.mutations.rows()[0];
    assert.ok(file !== undefined);
    const row = api.mutations.rows(file).find((each) => each.kind === 'mutant' && each.mutant.hash === ESCAPED_HASH);
    assert.ok(row?.kind === 'mutant');
    return row;
  }

  function textOfFile(): string | undefined {
    return vscode.workspace.textDocuments.find((document) => document.uri.fsPath === vscode.Uri.file(local).fsPath)?.getText();
  }

  /** Selects the escaped mutant in «Mutations» and waits for «Mutant Diff» to show it. */
  async function selectEscaped(): Promise<void> {
    await vscode.commands.executeCommand('testo.mutations.revealMutant', dir, escapedRow().mutant.nodeId);
    assert.equal(await diffTitle(api), 'ReturnRemoval · RetryPolicyRunInterceptor.php');
  }

  /** The context of the mutant «Mutant Diff» shows once it is [wanted]: the view redraws a moment after an edit. */
  async function diffContext(wanted: string): Promise<string> {
    for (let wait = 0; wait < 50 && api.mutations.mutantDiffState().context !== wanted; wait++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return api.mutations.mutantDiffState().context;
  }

  it('applies and reverts a mutant from its row, each undone by one undo', async () => {
    await vscode.commands.executeCommand('testo.mutations.apply', escapedRow());
    assert.equal(textOfFile(), MUTATED, 'Apply writes the mutant');
    await vscode.commands.executeCommand('undo');
    assert.equal(textOfFile(), ORIGINAL, 'one undo takes Apply back');

    await vscode.commands.executeCommand('testo.mutations.apply', escapedRow());
    assert.equal(textOfFile(), MUTATED);
    await vscode.commands.executeCommand('testo.mutations.revert', escapedRow());
    assert.equal(textOfFile(), ORIGINAL, 'Revert writes the original');
    await vscode.commands.executeCommand('undo');
    assert.equal(textOfFile(), MUTATED, 'one undo takes Revert back');
  });

  it('ignores the statement of a mutant, undone by one undo', async () => {
    await vscode.commands.executeCommand('testo.mutations.ignore', escapedRow());
    assert.equal(textOfFile(), IGNORED, 'Ignore puts the annotation above the statement');
    await vscode.commands.executeCommand('undo');
    assert.equal(textOfFile(), ORIGINAL, 'one undo takes Ignore back');
  });

  // Spec S18, criterion 5: Apply and Revert in the view's title, which offers the other once the file changed.
  it('applies and reverts the mutant «Mutant Diff» shows from its title', async () => {
    await selectEscaped();
    assert.equal(await diffContext('testoMutant.apply'), 'testoMutant.apply', 'the title offers Apply');
    await vscode.commands.executeCommand('testo.mutantDiff.apply');
    assert.equal(textOfFile(), MUTATED);
    assert.equal(await diffContext('testoMutant.revert'), 'testoMutant.revert', 'the title offers Revert');
    await vscode.commands.executeCommand('testo.mutantDiff.revert');
    assert.equal(textOfFile(), ORIGINAL);
    assert.equal(await diffContext('testoMutant.apply'), 'testoMutant.apply', 'the title offers Apply again');
  });

  // Spec S18, criterion 4: the mode chosen stays for the next mutant shown.
  it('keeps side by side for another mutant', async () => {
    await selectEscaped();
    await vscode.commands.executeCommand('testo.mutantDiff.sideBySide');
    assert.equal(api.mutations.mutantDiffState().mode, 'sideBySide');
    const other = api.mutations.rows(api.mutations.rows()[0]).find((row) => row.kind === 'mutant' && row.mutant.hash !== ESCAPED_HASH && row.mutant.original !== undefined);
    assert.ok(other?.kind === 'mutant');
    await vscode.commands.executeCommand('testo.mutations.revealMutant', dir, other.mutant.nodeId);
    const isOther = (): boolean => { const shown = api.mutations.mutantDiff(); return shown.kind === 'diff' && shown.title.startsWith(`${other.mutant.mutator} · `); };
    for (let wait = 0; wait < 50 && !isOther(); wait++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(isOther(), 'the other mutant is shown');
    assert.equal(api.mutations.mutantDiffState().mode, 'sideBySide', 'the other mutant is shown side by side');
  });

  // Spec S18, criterion 6: «Open Diff in Editor» opens the editor diff of the shown mutant.
  it('opens the diff of the shown mutant in an editor', async () => {
    await selectEscaped();
    await vscode.commands.executeCommand('testo.mutantDiff.openInEditor');
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    assert.ok(tab?.input instanceof vscode.TabInputTextDiff, 'a diff editor is open');
    assert.equal(tab.label, 'ReturnRemoval · RetryPolicyRunInterceptor.php: Original ↔ Mutant');
  });
});
