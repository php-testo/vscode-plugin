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

  // S5 criteria 1, 2, 5, 6, 7: a run writes both reports into its own run folder and records them.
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
    const record: unknown = JSON.parse(fs.readFileSync(path.join(runFolder, 'run.json'), 'utf8'));
    assert.deepEqual(record, { profile: 'run', folders: [vscode.workspace.workspaceFolders?.[0]?.uri.fsPath], reports });
  });
});
