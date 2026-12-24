import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';

describe('Testo reports', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExtensionApi>('xepozz.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await extension.activate();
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
      { format: 1, profile: 'run', folders: [vscode.workspace.workspaceFolders?.[0]?.uri.fsPath], label: 'All tests', request: 'all', retention: 'auto', cancelled: false, reports },
    );
    assert.equal(typeof record['endedAt'], 'number');
  });
});
