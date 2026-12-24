import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';

describe('Testo reports', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExports>('testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  // S5 criteria 1, 2, 5, 6, 7 and S7 criteria 2, 3: a run writes both reports into its own run folder and records them.
  it('writes the HTML and JUnit reports of a run into its run folder', async function () {
    this.timeout(120000);
    await api.run(new vscode.TestRunRequest());

    const reports = api.latestReports();
    assert.deepEqual(
      reports.map((report) => [report.format, path.basename(report.path), report.name]).sort(),
      [
        ['html', 'report.html', 'HTML report'],
        ['junit', 'junit.xml', 'JUnit report'],
      ],
    );
    const html = reports.find((report) => report.format === 'html');
    assert.ok(html !== undefined && fs.existsSync(html.path));
    const runFolder = path.dirname(path.dirname(html.path));
    assert.equal(path.basename(path.dirname(html.path)), 'p0');
    // S7 criteria 2, 3: run.json is the manifest of the run, complete once it ended.
    const record = JSON.parse(fs.readFileSync(path.join(runFolder, 'run.json'), 'utf8')) as Record<string, unknown>;
    assert.deepEqual(
      { format: record['format'], profile: record['profile'], folders: record['folders'], label: record['label'], request: record['request'], retention: record['retention'], cancelled: record['cancelled'], reports: record['reports'] },
      { format: 1, profile: 'run', folders: [vscode.workspace.workspaceFolders?.[0]?.uri.fsPath], label: 'All tests', request: 'all', retention: 'auto', cancelled: false,
        // A report written into the run folder records its place there (S7 criterion 5, review of c03704d).
        reports: reports.map((report) => ({ ...report, copy: report.format === 'html' ? 'p0/report.html' : 'p0/junit.xml' })) },
    );
    assert.equal(typeof record['endedAt'], 'number');
    // S7 criterion 2: the Testo version the fixture's composer.lock installs.
    assert.equal((record['versions'] as { testo?: string }).testo, '0.10.63');
    // S7 criterion 3: the processes, counts and verdict of the run. The fixture: adds, two data sets, a function, two
    // inline tests in src/math.php, MathTest::sumsTwoNumbers and Base/OneTest::inherited pass; failsOnPurpose and
    // Base/TwoTest::inherited fail; skipped is skipped.
    const folder = vscode.workspace.workspaceFolders?.[0];
    const processes = record['processes'] as { folder: string; cwd: string; command: string[]; exitCode: number | null }[];
    assert.equal(processes.length, 1);
    assert.equal(processes[0]?.folder, folder?.name);
    assert.equal(path.resolve(processes[0]?.cwd ?? ''), path.resolve(folder?.uri.fsPath ?? '-'));
    assert.ok(processes[0]?.command.some((part) => part.includes('testo')));
    assert.ok(typeof processes[0]?.exitCode === 'number' && processes[0].exitCode !== 0);
    // S10 criterion 24: a folder without testo.commandPrefix and testo.pathMappings records no container.
    assert.ok(processes[0]);
    assert.equal(Object.hasOwn(processes[0], 'container'), false);
    assert.deepEqual(record['counts'], { passed: 8, failed: 2, skipped: 1 });
    assert.equal(record['verdict'], 'failure');
    // S7 criterion 1: output.log holds the run's events from its start to its end.
    const events = fs.readFileSync(path.join(runFolder, 'output.log'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { e: string });
    assert.equal(events[0]?.e, 'runStarted');
    assert.equal(events.at(-1)?.e, 'runEnded');
    // S7 criterion 4: tests.txt keys the started tests by folder name and relative path.
    const tests = fs.readFileSync(path.join(runFolder, 'tests.txt'), 'utf8').split('\n');
    assert.ok(tests.includes(`${folder?.name ?? ''}/tests/CalculatorTest.php::\\Fixture\\Tests\\CalculatorTest::adds`), tests.join('\n'));
  });
});
