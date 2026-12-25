import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanMutationReport, mutationReportTabHtml } from '../../../src/testo/infection/htmlReport';

const BACK = '<a href="/">Back</a>';

describe('cleanMutationReport (spec S9, criterion 25; KI:TestoInfectionHtmlReport.kt)', () => {
  let temp = '';
  let report = '';
  beforeEach(() => {
    temp = mkdtempSync(path.join(tmpdir(), 'testo-report-'));
    report = path.join(temp, 'report.html');
  });
  afterEach(() => {
    rmSync(temp, { recursive: true, force: true });
  });

  it('blanks the Back link in place with as many spaces, leaving the rest of the file as it was', () => {
    const page = `<html><body>${BACK}<script>const data = {"files": "ünïcode"};</script></body></html>`;
    writeFileSync(report, page);

    cleanMutationReport(report);

    expect(readFileSync(report, 'utf8')).toBe(`<html><body>${' '.repeat(20)}<script>const data = {"files": "ünïcode"};</script></body></html>`);
  });

  it('looks for the link only in the first 4096 bytes', () => {
    const late = `<html>${'x'.repeat(4096)}${BACK}</html>`;
    writeFileSync(report, late);

    cleanMutationReport(report);

    expect(readFileSync(report, 'utf8')).toBe(late);
  });

  it('blanks a link that ends exactly at byte 4096', () => {
    const page = `${'x'.repeat(4096 - BACK.length)}${BACK}tail`;
    writeFileSync(report, page);

    cleanMutationReport(report);

    expect(readFileSync(report, 'utf8')).toBe(`${'x'.repeat(4096 - BACK.length)}${' '.repeat(BACK.length)}tail`);
  });

  it('leaves a missing file alone', () => {
    expect(() => { cleanMutationReport(path.join(temp, 'none.html')); }).not.toThrow();
  });
});

describe('mutationReportTabHtml (spec S9, criterion 25, Q6)', () => {
  it('takes the report tab policy of S5 criterion 10 with the jsDelivr package of Infection\'s report script in script-src', () => {
    const html = mutationReportTabHtml('<html><head><title>Infection</title></head><body></body></html>', 'https://res/run/', 'https://*.vscode-cdn.net');

    expect(html).toContain(
      'content="default-src \'none\'; script-src \'unsafe-inline\' https://*.vscode-cdn.net https://cdn.jsdelivr.net/npm/mutation-testing-elements/; style-src \'unsafe-inline\' https://*.vscode-cdn.net; img-src data: https://*.vscode-cdn.net"',
    );
    expect(html).toContain('<base href="https://res/run/">');
  });
});

describe('mutationReportTabHtml on Infection\'s own template (IV:src/Reporter/Html/HtmlFileReporter.php)', () => {
  // The template has no <head>: the policy goes right after <html>, so the doctype stays first and the page in standards mode.
  const template = [
    '<!DOCTYPE html>',
    '<html>',
    '    <body>',
    '        <a href="/">Back</a>',
    '        <mutation-test-report-app title-postfix="Infection"></mutation-test-report-app>',
    '        <script defer src="https://cdn.jsdelivr.net/npm/mutation-testing-elements/dist/mutation-test-elements.js"></script>',
    '    </body>',
    '</html>',
  ].join('\n');

  it('keeps the doctype first and puts the head inside <html>', () => {
    const html = mutationReportTabHtml(template, 'https://res/run/', 'https://*.vscode-cdn.net');

    expect(html.startsWith('<!DOCTYPE html>\n<html><head><meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(html).toContain('</script></head>\n    <body>');
  });
});

describe('mutationReportTabHtml with a <head> inside the report data (#508 review of c4413db)', () => {
  // json_encode escapes «/» but not «<»: a mutated file that holds «<head>» puts it into the data script.
  const data = 'document.getElementsByTagName(\'mutation-test-report-app\').item(0).report = {"source":"<head>\\n<head class=\\"x\\">"};';
  const template = ['<!DOCTYPE html>', '<html>', '    <body>', `        <script>${data}</script>`, '    </body>', '</html>'].join('\n');

  it('puts the policy right after <html> and leaves the data script whole', () => {
    const html = mutationReportTabHtml(template, 'https://res/run/', 'https://*.vscode-cdn.net');

    expect(html.startsWith('<!DOCTYPE html>\n<html><head><meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(html).toContain(`<script>${data}</script>`);
    expect(html.match(/Content-Security-Policy/g)).toHaveLength(1);
  });
});
