import { HTML_REPORT_TESTO } from './commandLine';
import { writtenReportPath, type WrittenReport } from './runFolders';
import type { RunEvent } from './runReader';

/** Where a report opens: a VS Code tab or the browser. */
export type OpenIn = 'tab' | 'browser';
/** Where a written report opens on its own when its run ends, if at all. */
export type AutoOpen = 'never' | OpenIn;

/** The `testo.reports.*` settings, checked. */
export interface ReportSettings {
  readonly html: boolean;
  readonly junit: boolean;
  readonly openIn: OpenIn;
  readonly autoOpen: AutoOpen;
  readonly notify: boolean;
}

/** The message of «Testo: Open Report» when the latest ended run wrote no HTML report (criterion 9). */
export const NO_REPORT = 'No Testo report from the latest run.';

/** [raw] setting values, each outside its type replaced by its default (criterion 20). */
export function reportSettings(raw: Readonly<Record<keyof ReportSettings, unknown>>): ReportSettings {
  return {
    html: typeof raw.html === 'boolean' ? raw.html : true,
    junit: typeof raw.junit === 'boolean' ? raw.junit : true,
    openIn: raw.openIn === 'browser' ? 'browser' : 'tab',
    autoOpen: raw.autoOpen === 'tab' || raw.autoOpen === 'browser' ? raw.autoOpen : 'never',
    notify: typeof raw.notify === 'boolean' ? raw.notify : true,
  };
}

/** A report to open when a run ends, and how. */
export interface ReportOpening {
  readonly report: WrittenReport;
  readonly how: OpenIn;
}

/** What the end of a run does with its reports: output lines, reports to open, and whether to notify. */
export interface RunEnd {
  /** «HTML report: <path>», once per distinct path (criterion 8). */
  readonly lines: readonly string[];
  /** Each written HTML report that opens on its own (criterion 14). */
  readonly open: readonly ReportOpening[];
  /** Whether to show «Testo report is ready.» (criterion 21). */
  readonly notify: boolean;
}

/** The report decisions of one run: the version line, the armed and muted reports, and what its end does. */
export class RunReports {
  private noticed = false;
  private muted = false;
  private readonly armed = new Map<string, OpenIn>();

  constructor(private readonly settings: Pick<ReportSettings, 'autoOpen' | 'notify'>) {}

  /** The line for a folder whose HTML report was left out for its Testo version, the first time in the run (criterion 4). */
  versionNotice(needsNewerTesto: boolean): string | undefined {
    if (!needsNewerTesto || this.noticed) {
      return undefined;
    }
    this.noticed = true;
    return `HTML reports need Testo ${HTML_REPORT_TESTO} or later.`;
  }

  /** The report at [path] opens [how] when the run ends, whatever auto-open says (criterion 18). */
  arm(path: string, how: OpenIn): void {
    this.armed.set(path, how);
  }

  /** The report at [path] is no longer armed, and auto-open is muted for this run (criterion 18). */
  disarm(path: string): void {
    this.armed.delete(path);
    this.muted = true;
  }

  /** What the end of the run does with the [written] reports of its processes; a [cancelled] run opens nothing. */
  end(cancelled: boolean, written: readonly WrittenReport[]): RunEnd {
    const html = distinctHtmlReports(written);
    const lines = html.map((report) => `HTML report: ${report.path}`);
    if (cancelled) {
      return { lines, open: [], notify: false };
    }
    const open = html.flatMap((report): ReportOpening[] => {
      const how = this.armed.get(report.path) ?? (this.muted || this.settings.autoOpen === 'never' ? undefined : this.settings.autoOpen);
      return how === undefined ? [] : [{ report, how }];
    });
    return { lines, open, notify: this.settings.notify && open.length < html.length };
  }
}

/**
 * The reports Testo announced in each process of a run (criterion 6), taken as written or not once the process exited
 * (criterion 7). [startedAt] is the run's start.
 */
export class AnnouncedReports {
  private readonly announced = new Map<number, { cwd: string; folder: string; reports: Extract<RunEvent, { kind: 'report' }>[] }>();
  private readonly found: WrittenReport[] = [];

  constructor(private readonly startedAt: number) {}

  /** Process [index], started in [cwd] for workspace folder [folder], announced [report]. */
  announce(index: number, cwd: string, folder: string, report: Extract<RunEvent, { kind: 'report' }>): void {
    const entry = this.announced.get(index) ?? { cwd, folder, reports: [] };
    entry.reports.push(report);
    this.announced.set(index, entry);
  }

  /** Process [index] has exited. */
  exited(index: number): void {
    const entry = this.announced.get(index);
    this.announced.delete(index);
    for (const report of entry?.reports ?? []) {
      const at = entry === undefined ? undefined : writtenReportPath(report, entry.cwd, this.startedAt);
      if (entry !== undefined && at !== undefined) {
        this.found.push({ format: report.format, path: at, name: report.name, folder: entry.folder });
      }
    }
  }

  /** The reports of the exited processes that were written, in announcement order. */
  written(): readonly WrittenReport[] {
    return this.found;
  }
}

/** One entry of the «Testo: Open Report» pick list. */
export interface PickEntry {
  readonly label: string;
  readonly description: string;
  readonly report: WrittenReport;
}

/** The pick list of [written] reports: one entry per distinct HTML path, the report name over its workspace folder. */
export function pickEntries(written: readonly WrittenReport[]): PickEntry[] {
  return distinctHtmlReports(written).map((report) => ({ label: report.name, description: report.folder, report }));
}

/** [names] with « 2», « 3» … added to each repeat, in order (criterion 15). */
export function numberedNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} ${String(count)}`;
  });
}

/** The tab of a report: the same for a workspace folder, report name and name number in every run (criterion 11). */
export function reportTabKey(folder: string, name: string, number: number): string {
  return JSON.stringify([folder, name, number]);
}

// A webview cancels every link click (W:546-560); the report navigates by its hash.
const HASH_LINKS =
  "document.addEventListener('click', (event) => { const link = event.target instanceof Element ? event.target.closest('a[href^=\"#\"]') : null; if (link !== null) { event.preventDefault(); location.hash = link.getAttribute('href'); } }, true);";

/**
 * The report [page] as a webview tab shows it (criterion 10): the content security policy for [cspSource], a `<base>`
 * at [baseUri], the report folder's webview URI, and the script that restores hash links, first in its head.
 */
export function reportTabHtml(page: string, baseUri: string, cspSource: string): string {
  const csp = `default-src 'none'; script-src 'unsafe-inline' ${cspSource}; style-src 'unsafe-inline' ${cspSource}; img-src data: ${cspSource}`;
  const head = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}"><base href="${escapeAttribute(baseUri)}"><script>${HASH_LINKS}</script>`;
  const opening = /<head(\s[^>]*)?>/i.exec(page);
  if (opening === null) {
    return `<head>${head}</head>${page}`;
  }
  const at = opening.index + opening[0].length;
  return `${page.slice(0, at)}${head}${page.slice(at)}`;
}

function distinctHtmlReports(written: readonly WrittenReport[]): WrittenReport[] {
  const byPath = new Map<string, WrittenReport>();
  for (const report of written) {
    if (report.format === 'html' && !byPath.has(report.path)) {
      byPath.set(report.path, report);
    }
  }
  return [...byPath.values()];
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
