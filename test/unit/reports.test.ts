import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AnnouncedReports,
  NO_REPORT,
  numberedNames,
  pickEntries,
  reportSettings,
  reportTabHtml,
  reportTabKey,
  RunReports,
  type ReportSettings,
} from '../../src/testo/reports';
import type { WrittenReport } from '../../src/testo/runFolders';

const SETTINGS: ReportSettings = { html: true, junit: true, openIn: 'tab', autoOpen: 'never', notify: true };
const HTML_W: WrittenReport = { format: 'html', path: '/s/runs/r/p0/report.html', name: 'HTML report', folder: '/w' };
const HTML_V: WrittenReport = { format: 'html', path: '/s/runs/r/p1/report.html', name: 'HTML report', folder: '/v' };
const JUNIT_W: WrittenReport = { format: 'junit', path: '/s/runs/r/p0/junit.xml', name: 'JUnit report', folder: '/w' };

describe('RunReports: the version line (S5 criterion 4)', () => {
  it('says once per run that HTML reports need a newer Testo, for a run of two folders', () => {
    const run = new RunReports(SETTINGS);

    expect(run.versionNotice(true)).toBe('HTML reports need Testo 0.10.41 or later.');
    expect(run.versionNotice(true)).toBeUndefined();
  });

  it('says nothing for a folder whose HTML report is not left out', () => {
    expect(new RunReports(SETTINGS).versionNotice(false)).toBeUndefined();
  });
});

describe('RunReports: the end of a run (criteria 8, 14, 21)', () => {
  it('writes one output line per distinct written HTML report path', () => {
    const end = new RunReports(SETTINGS).end(false, [HTML_W, JUNIT_W, { ...HTML_W, folder: '/v' }, HTML_V]);

    expect(end.lines).toEqual([`HTML report: ${HTML_W.path}`, `HTML report: ${HTML_V.path}`]);
  });

  it('opens nothing with autoOpen never and nothing armed, and offers the notification', () => {
    expect(new RunReports(SETTINGS).end(false, [HTML_W])).toEqual({ lines: [`HTML report: ${HTML_W.path}`], open: [], notify: true });
  });

  it('opens each written HTML report once the way autoOpen names, with no notification', () => {
    const end = new RunReports({ ...SETTINGS, autoOpen: 'browser' }).end(false, [HTML_W, HTML_W, HTML_V, JUNIT_W]);

    expect(end.open).toEqual([
      { report: HTML_W, how: 'browser' },
      { report: HTML_V, how: 'browser' },
    ]);
    expect(end.notify).toBe(false);
  });

  it('opens an armed report the way it was armed, before autoOpen', () => {
    const run = new RunReports({ ...SETTINGS, autoOpen: 'tab' });
    run.arm(HTML_V.path, 'browser');

    expect(run.end(false, [HTML_W, HTML_V]).open).toEqual([
      { report: HTML_W, how: 'tab' },
      { report: HTML_V, how: 'browser' },
    ]);
  });

  it('opens only the armed reports once the user muted auto-open, and notifies of the rest', () => {
    const run = new RunReports({ ...SETTINGS, autoOpen: 'tab' });
    run.arm(HTML_V.path, 'tab');
    run.disarm(HTML_W.path);

    expect(run.end(false, [HTML_W, HTML_V])).toMatchObject({ open: [{ report: HTML_V, how: 'tab' }], notify: true });
  });

  it('opens nothing and notifies of nothing after a cancelled run, but keeps its output line', () => {
    const run = new RunReports({ ...SETTINGS, autoOpen: 'tab' });
    run.arm(HTML_W.path, 'browser');

    expect(run.end(true, [HTML_W])).toEqual({ lines: [`HTML report: ${HTML_W.path}`], open: [], notify: false });
  });

  it('does not notify with notify off, or with no written HTML report', () => {
    expect(new RunReports({ ...SETTINGS, notify: false }).end(false, [HTML_W]).notify).toBe(false);
    expect(new RunReports(SETTINGS).end(false, [JUNIT_W]).notify).toBe(false);
  });
});

describe('pickEntries (criterion 9)', () => {
  it('offers no entry without a written HTML report, and says so', () => {
    expect(pickEntries([JUNIT_W])).toEqual([]);
    expect(NO_REPORT).toBe('No Testo report from the latest run.');
  });

  it('labels each distinct path with the report name and its workspace folder', () => {
    expect(pickEntries([HTML_W])).toEqual([{ label: 'HTML report', description: '/w', report: HTML_W }]);
    expect(pickEntries([HTML_W, HTML_W, HTML_V])).toEqual([
      { label: 'HTML report', description: '/w', report: HTML_W },
      { label: 'HTML report', description: '/v', report: HTML_V },
    ]);
  });
});

describe('numberedNames (criterion 15)', () => {
  it('numbers a repeated name « 2», « 3» in announcement order', () => {
    expect(numberedNames(['HTML report', 'Coverage', 'HTML report', 'HTML report'])).toEqual(['HTML report', 'Coverage', 'HTML report 2', 'HTML report 3']);
  });
});

describe('reportTabKey (criterion 11)', () => {
  it('is the same for the same folder, name and number across runs, and differs otherwise', () => {
    expect(reportTabKey('/w', 'HTML report', 1)).toBe(reportTabKey('/w', 'HTML report', 1));
    expect(reportTabKey('/w', 'HTML report', 1)).not.toBe(reportTabKey('/v', 'HTML report', 1));
    expect(reportTabKey('/w', 'HTML report', 1)).not.toBe(reportTabKey('/w', 'HTML report', 2));
  });
});

describe('reportTabHtml (criterion 10)', () => {
  const page = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Testo</title>\n</head>\n<body><a href="#/suites">x</a></body>\n</html>';
  const html = reportTabHtml(page, 'https://file+.vscode-resource.vscode-cdn.net/s/runs/r/p0/', 'https://*.vscode-cdn.net');

  it('puts the content security policy and the base first in the head', () => {
    expect(html).toContain(
      '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' https://*.vscode-cdn.net; style-src \'unsafe-inline\' https://*.vscode-cdn.net; img-src data: https://*.vscode-cdn.net"><base href="https://file+.vscode-resource.vscode-cdn.net/s/runs/r/p0/">',
    );
    expect(html.indexOf('<base')).toBeLessThan(html.indexOf('<meta charset'));
  });

  it('adds one script that turns a click on a # link into a location.hash change', () => {
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html).toContain("closest('a[href^=\"#\"]')");
    expect(html).toContain('location.hash = ');
  });

  it('keeps the page itself', () => {
    expect(html).toContain('<title>Testo</title>');
    expect(html).toContain('<a href="#/suites">x</a>');
  });

  it('puts the same head in front of a page without one', () => {
    expect(reportTabHtml('<p>hi</p>', 'https://b/', 'https://c').startsWith('<head><meta http-equiv="Content-Security-Policy"')).toBe(true);
  });
});

describe('reportSettings (criterion 20)', () => {
  it('takes valid values', () => {
    expect(reportSettings({ html: false, junit: false, openIn: 'browser', autoOpen: 'tab', notify: false })).toEqual({
      html: false,
      junit: false,
      openIn: 'browser',
      autoOpen: 'tab',
      notify: false,
    });
  });

  it('uses the default of each setting that holds a value outside its type', () => {
    expect(reportSettings({ html: 'yes', junit: 1, openIn: 'window', autoOpen: true, notify: null })).toEqual({
      html: true,
      junit: true,
      openIn: 'tab',
      autoOpen: 'never',
      notify: true,
    });
  });
});

describe('AnnouncedReports (criteria 6, 7)', () => {
  it('takes a process’s announced reports as written once it exited, under the folder of that process', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'testo-announced-'));
    try {
      const written = path.join(dir, 'report.html');
      writeFileSync(written, '<html></html>');
      const reports = new AnnouncedReports(Date.now() - 1000);
      reports.announce(0, dir, '/w', { kind: 'report', format: 'html', path: written, name: 'HTML report' });
      reports.announce(0, dir, '/w', { kind: 'report', format: 'junit', path: path.join(dir, 'none.xml'), name: 'JUnit report' });

      expect(reports.written()).toEqual([]);
      reports.exited(0);
      expect(reports.written()).toEqual([{ format: 'html', path: written, name: 'HTML report', folder: '/w' }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
