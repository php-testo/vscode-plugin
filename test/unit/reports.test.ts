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
  revealLabel,
  RunReports,
  type ReportSettings,
} from '../../src/testo/reports';
import type { WrittenReport } from '../../src/testo/runManifest';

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

    expect(end.lines).toEqual([
      { folder: '/w', text: `HTML report: ${HTML_W.path}` },
      { folder: '/v', text: `HTML report: ${HTML_V.path}` },
    ]);
  });

  it('opens nothing with autoOpen never and nothing armed, and offers the notification', () => {
    expect(new RunReports(SETTINGS).end(false, [HTML_W])).toEqual({ lines: [{ folder: '/w', text: `HTML report: ${HTML_W.path}` }], open: [], notify: true });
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

    expect(run.end(true, [HTML_W])).toEqual({ lines: [{ folder: '/w', text: `HTML report: ${HTML_W.path}` }], open: [], notify: false });
  });

  it('gives each line the folder of its own report, also when one path ends with another', () => {
    const inner: WrittenReport = { format: 'html', path: '/x/report.html', name: 'HTML report', folder: '/a' };
    const outer: WrittenReport = { format: 'html', path: '/y/x/report.html', name: 'HTML report', folder: '/b' };

    expect(new RunReports(SETTINGS).end(false, [inner, outer]).lines.map((line) => line.folder)).toEqual(['/a', '/b']);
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

describe('RunReports.nameNumber (criteria 11, 15)', () => {
  it('numbers a report name over the distinct announced HTML reports of the whole run, across workspace folders', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'html', path: HTML_V.path, name: 'HTML report' });
    run.end(false, [HTML_W, JUNIT_W, HTML_W, HTML_V]);

    expect(run.nameNumber(HTML_W)).toBe(1);
    expect(run.nameNumber(HTML_V)).toBe(2);
  });

  it('gives the tab the number of the button when an earlier report of that name was not written', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: '/w/announced.html', name: 'HTML report' });
    run.announce({ format: 'html', path: '/v/announced.html', name: 'HTML report' });
    run.end(false, [HTML_V], new Map([[HTML_V.path, '/v/announced.html']]));

    expect(run.buttons('Reveal').map((button) => button.label)).toEqual(['HTML report', 'HTML report 2']);
    expect(run.nameNumber(HTML_V)).toBe(2);
  });

  it('counts a report that was not announced as the first', () => {
    expect(new RunReports(SETTINGS).nameNumber(HTML_V)).toBe(1);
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

// Tooltips from the IDEA bundle, B:50-53.
const ARMED = 'The report will open when the run finishes — click to cancel';
const WAITING = 'Waiting for the test run to finish';
const READY = 'Open the report';
const MISSING = 'Testo announced this report but did not write it in this run';
const REVEAL = 'Reveal in File Explorer';

describe('RunReports: the panel buttons (criteria 15–17)', () => {
  it('shows one button per distinct announced HTML report path, a repeated name numbered « 2»', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'junit', path: JUNIT_W.path, name: 'JUnit report' });
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'html', path: HTML_V.path, name: 'HTML report' });

    expect(run.buttons(REVEAL).map((button) => [button.path, button.label])).toEqual([
      [HTML_W.path, 'HTML report'],
      [HTML_V.path, 'HTML report 2'],
    ]);
  });

  it('is grey while the run goes on with autoOpen never, green with autoOpen on', () => {
    const never = new RunReports(SETTINGS);
    never.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    const auto = new RunReports({ ...SETTINGS, autoOpen: 'browser' });
    auto.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });

    expect(never.buttons(REVEAL)[0]).toMatchObject({ look: 'waiting', tooltip: WAITING });
    expect(auto.buttons(REVEAL)[0]).toMatchObject({ look: 'armed', tooltip: ARMED });
  });

  it('turns blue once its report is written, and stays grey when it is not', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'html', path: HTML_V.path, name: 'HTML report' });
    run.end(false, [HTML_W]);

    expect(run.buttons(REVEAL).map((button) => [button.look, button.tooltip])).toEqual([
      ['ready', READY],
      ['missing', MISSING],
    ]);
  });

  it('takes a report found under its relativePath as written for the path Testo announced', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: '/container/report.html', name: 'HTML report' });
    run.end(false, [HTML_W], new Map([[HTML_W.path, '/container/report.html']]));

    expect(run.buttons(REVEAL)[0]).toMatchObject({ path: '/container/report.html', look: 'ready' });
  });

  it('turns blue after a cancelled run too', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.end(true, [HTML_W]);

    expect(run.buttons(REVEAL)[0]?.look).toBe('ready');
  });
});

describe('RunReports: a click on a button (criterion 18)', () => {
  it('arms a grey button the way openIn names, and the report opens that way at the end', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });

    expect(run.press(HTML_W.path, 'browser')).toBeUndefined();
    expect(run.buttons(REVEAL)[0]?.look).toBe('armed');
    expect(run.end(false, [HTML_W]).open).toEqual([{ report: HTML_W, how: 'browser' }]);
  });

  it('disarms a green button and mutes auto-open for this run', () => {
    const run = new RunReports({ ...SETTINGS, autoOpen: 'tab' });
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'html', path: HTML_V.path, name: 'HTML report' });

    run.press(HTML_W.path, 'tab');

    expect(run.buttons(REVEAL).map((button) => button.look)).toEqual(['waiting', 'waiting']);
    expect(run.end(false, [HTML_W, HTML_V])).toMatchObject({ open: [], notify: true });
  });

  it('opens a blue button the way openIn names, and does nothing on a grey one after the run', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'html', path: HTML_V.path, name: 'HTML report' });
    run.end(false, [HTML_W]);

    expect(run.press(HTML_W.path, 'tab')).toEqual({ report: HTML_W, how: 'tab' });
    expect(run.press(HTML_V.path, 'tab')).toBeUndefined();
    expect(run.buttons(REVEAL)[1]?.look).toBe('missing');
  });

  it('ignores a path it never announced', () => {
    const run = new RunReports(SETTINGS);

    expect(run.press('/elsewhere.html', 'tab')).toBeUndefined();
    expect(run.buttons(REVEAL)).toEqual([]);
  });
});

describe('RunReports: a button menu (criterion 19)', () => {
  it('offers the two ways to open before the report is written, and arms the one chosen', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });

    expect(run.buttons(REVEAL)[0]?.menu).toEqual([
      { action: 'tab', label: 'Open in VS Code', enabled: true },
      { action: 'browser', label: 'Open in Browser', enabled: true },
    ]);
    expect(run.choose(HTML_W.path, 'browser')).toBeUndefined();
    expect(run.end(false, [HTML_W]).open).toEqual([{ report: HTML_W, how: 'browser' }]);
  });

  it('adds Reveal and Copy Path once the report is written, and opens it the way chosen', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.end(false, [HTML_W]);

    expect(run.buttons(REVEAL)[0]?.menu).toEqual([
      { action: 'tab', label: 'Open in VS Code', enabled: true },
      { action: 'browser', label: 'Open in Browser', enabled: true },
      { action: 'reveal', label: REVEAL, enabled: true },
      { action: 'copy', label: 'Copy Path', enabled: true },
    ]);
    expect(run.choose(HTML_W.path, 'browser')).toEqual({ report: HTML_W, how: 'browser' });
  });

  it('greys out the ways to open of a report the ended run did not write', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.end(false, []);

    expect(run.buttons(REVEAL)[0]?.menu.map((item) => item.enabled)).toEqual([false, false]);
    expect(run.choose(HTML_W.path, 'tab')).toBeUndefined();
  });
});

describe('revealLabel (criterion 19)', () => {
  it('names VS Code’s own Reveal command as each platform shows it', () => {
    expect(revealLabel('win32')).toBe('Reveal in File Explorer');
    expect(revealLabel('darwin')).toBe('Reveal in Finder');
    expect(revealLabel('linux')).toBe('Open Containing Folder');
  });
});

describe('AnnouncedReports: the announced path of each written report', () => {
  it('maps a report found under its relativePath to the path Testo announced', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'testo-announced-'));
    try {
      writeFileSync(path.join(dir, 'report.html'), '<html></html>');
      const reports = new AnnouncedReports(Date.now() - 1000);
      reports.announce(0, dir, '/w', { kind: 'report', format: 'html', path: '/container/report.html', name: 'HTML report', relativePath: 'report.html' });
      reports.exited(0);

      expect(reports.announcedPaths()).toEqual(new Map([[path.join(dir, 'report.html'), '/container/report.html']]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('RunReports.act: what a press or a menu entry does (criteria 18, 19)', () => {
  it('opens, reveals or copies the written report, and arms one not written yet', () => {
    const run = new RunReports(SETTINGS);
    run.announce({ format: 'html', path: HTML_W.path, name: 'HTML report' });
    run.announce({ format: 'html', path: HTML_V.path, name: 'HTML report' });

    expect(run.act(HTML_V.path, 'browser', 'tab')).toBeUndefined();
    expect(run.buttons(REVEAL)[1]?.look).toBe('armed');

    run.end(false, [HTML_W]);
    expect(run.act(HTML_W.path, 'press', 'browser')).toEqual({ kind: 'open', report: HTML_W, how: 'browser' });
    expect(run.act(HTML_W.path, 'tab', 'browser')).toEqual({ kind: 'open', report: HTML_W, how: 'tab' });
    expect(run.act(HTML_W.path, 'reveal', 'tab')).toEqual({ kind: 'reveal', path: HTML_W.path });
    expect(run.act(HTML_W.path, 'copy', 'tab')).toEqual({ kind: 'copy', path: HTML_W.path });
    expect(run.act(HTML_V.path, 'reveal', 'tab')).toBeUndefined();
  });
});
