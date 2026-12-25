import { HTML_REPORT_TESTO } from './commandLine';
import { writtenReportPath, type ReportContainer } from './runFolders';
import type { WrittenReport } from './runManifest';
import type { OpenIn, ReportButton, ReportLook, ReportMenuAction, ReportMenuItem } from './reportButton';
import type { RunEvent } from './runReader';

export type { OpenIn, ReportButton, ReportLook, ReportMenuAction, ReportMenuItem } from './reportButton';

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
  /** «HTML report: <path>», once per distinct path, with the workspace folder of its report (criterion 8). */
  readonly lines: readonly { readonly folder: string; readonly text: string }[];
  /** Each written HTML report that opens on its own (criterion 14). */
  readonly open: readonly ReportOpening[];
  /** Whether to show «Testo report is ready.» (criterion 21). */
  readonly notify: boolean;
}

/** What the extension does for a report button: open the report, reveal its file, or copy its path. */
export type ReportEffect =
  | ({ readonly kind: 'open' } & ReportOpening)
  | { readonly kind: 'reveal' | 'copy'; readonly path: string };

// The IDEA plugin's texts, B:50-53.
const TOOLTIPS: Readonly<Record<ReportLook, string>> = {
  armed: 'The report will open when the run finishes — click to cancel',
  waiting: 'Waiting for the test run to finish',
  ready: 'Open the report',
  missing: 'Testo announced this report but did not write it in this run',
};

/** The title VS Code gives its own `revealFileInOS` command on [platform]. */
export function revealLabel(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'win32':
      return 'Reveal in File Explorer';
    case 'darwin':
      return 'Reveal in Finder';
    default:
      return 'Open Containing Folder';
  }
}

/**
 * The reports of one run as its decisions see them: the version line, the announced HTML reports and their buttons,
 * the armed and muted reports, and what its end does. Armed reports are keyed by the path Testo announced.
 */
export class RunReports {
  private noticed = false;
  private muted = false;
  private readonly armed = new Map<string, OpenIn>();
  /** The announced HTML reports by path, in announcement order. */
  private readonly announced = new Map<string, string>();
  /** Set when the run ended: its written HTML reports by announced path. */
  private written: Map<string, WrittenReport> | undefined;

  constructor(private readonly settings: Pick<ReportSettings, 'autoOpen' | 'notify'>) {}

  /** Testo announced [report]; only an HTML report gets a button. */
  announce(report: { readonly format: string; readonly path: string; readonly name: string }): void {
    if (report.format === 'html' && !this.announced.has(report.path)) {
      this.announced.set(report.path, report.name);
    }
  }

  /** The buttons of the announced HTML reports; [reveal] is the label of the menu's Reveal entry. */
  buttons(reveal: string): ReportButton[] {
    const labels = numberedNames([...this.announced.values()]);
    return [...this.announced.keys()].map((path, index) => {
      const look = this.lookOf(path);
      return { path, label: labels[index] ?? '', look, tooltip: TOOLTIPS[look], menu: this.menuOf(look, reveal) };
    });
  }

  /** The number of written [report]'s name among the announced HTML reports, as its button shows it: 1, 2 … (criteria 11, 15). */
  nameNumber(report: WrittenReport): number {
    const announced = [...(this.written ?? [])].find(([, each]) => each.path === report.path)?.[0] ?? report.path;
    const index = [...this.announced.keys()].indexOf(announced);
    return index < 0 ? 1 : (repeatNumbers([...this.announced.values()])[index] ?? 1);
  }

  /** A click on the button of [path]: the report to open, or undefined when the click armed or disarmed it (criterion 18). */
  press(path: string, openIn: OpenIn): ReportOpening | undefined {
    switch (this.announced.has(path) ? this.lookOf(path) : undefined) {
      case 'ready':
        return this.opening(path, openIn);
      case 'armed':
        this.disarm(path);
        return undefined;
      case 'waiting':
        this.arm(path, openIn);
        return undefined;
      default:
        return undefined;
    }
  }

  /**
   * What a [action] on the button of [path] does, with [openIn] the way a press opens: open, reveal or copy the written
   * report; undefined when it armed, disarmed, or has nothing to act on (criteria 18, 19).
   */
  act(path: string, action: 'press' | ReportMenuAction, openIn: OpenIn): ReportEffect | undefined {
    if (action === 'reveal' || action === 'copy') {
      const report = this.written?.get(path);
      return report === undefined ? undefined : { kind: action, path: report.path };
    }
    const opening = action === 'press' ? this.press(path, openIn) : this.choose(path, action);
    return opening === undefined ? undefined : { kind: 'open', ...opening };
  }

  /** The menu's «Open in VS Code» or «Open in Browser» for [path]: the report to open, or undefined when it armed it. */
  choose(path: string, how: OpenIn): ReportOpening | undefined {
    if (!this.announced.has(path)) {
      return undefined;
    }
    if (this.written === undefined) {
      this.arm(path, how);
      return undefined;
    }
    return this.opening(path, how);
  }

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

  /**
   * What the end of the run does with the [written] reports of its processes; a [cancelled] run opens nothing.
   * [announcedPaths] maps a written path to the path Testo announced, where they differ.
   */
  end(cancelled: boolean, written: readonly WrittenReport[], announcedPaths: ReadonlyMap<string, string> = new Map()): RunEnd {
    const html = distinctHtmlReports(written);
    this.written = new Map(html.map((report) => [announcedPaths.get(report.path) ?? report.path, report]));
    const lines = html.map((report) => ({ folder: report.folder, text: `HTML report: ${report.path}` }));
    if (cancelled) {
      return { lines, open: [], notify: false };
    }
    const open = [...this.written].flatMap(([announced, report]): ReportOpening[] => {
      const how = this.armed.get(announced) ?? this.autoOpen();
      return how === undefined ? [] : [{ report, how }];
    });
    return { lines, open, notify: this.settings.notify && open.length < html.length };
  }

  private autoOpen(): OpenIn | undefined {
    return this.muted || this.settings.autoOpen === 'never' ? undefined : this.settings.autoOpen;
  }

  private lookOf(path: string): ReportLook {
    if (this.written !== undefined) {
      return this.written.has(path) ? 'ready' : 'missing';
    }
    return this.armed.has(path) || this.autoOpen() !== undefined ? 'armed' : 'waiting';
  }

  private menuOf(look: ReportLook, reveal: string): ReportMenuItem[] {
    const canOpen = look !== 'missing';
    const ways: ReportMenuItem[] = [
      { action: 'tab', label: 'Open in VS Code', enabled: canOpen },
      { action: 'browser', label: 'Open in Browser', enabled: canOpen },
    ];
    if (look !== 'ready') {
      return ways;
    }
    return [...ways, { action: 'reveal', label: reveal, enabled: true }, { action: 'copy', label: 'Copy Path', enabled: true }];
  }

  private opening(path: string, how: OpenIn): ReportOpening | undefined {
    const report = this.written?.get(path);
    return report === undefined ? undefined : { report, how };
  }
}

/**
 * The reports Testo announced in each process of a run (criterion 6), taken as written or not once the process exited
 * (criterion 7). [startedAt] is the run's start.
 */
export class AnnouncedReports {
  private readonly announced = new Map<
    number,
    { cwd: string; folder: string; container: ReportContainer | undefined; reports: Extract<RunEvent, { kind: 'report' }>[] }
  >();
  private readonly found: WrittenReport[] = [];
  private readonly paths = new Map<string, string>();

  constructor(private readonly startedAt: number) {}

  /** Process [index], started in [cwd] for workspace folder [folder], announced [report]; [container] under a prefix. */
  announce(index: number, cwd: string, folder: string, report: Extract<RunEvent, { kind: 'report' }>, container?: ReportContainer): void {
    const entry = this.announced.get(index) ?? { cwd, folder, container, reports: [] };
    entry.reports.push(report);
    this.announced.set(index, entry);
  }

  /** Process [index] has exited. */
  exited(index: number): void {
    const entry = this.announced.get(index);
    this.announced.delete(index);
    for (const report of entry?.reports ?? []) {
      const at = entry === undefined ? undefined : writtenReportPath(report, entry.cwd, this.startedAt, entry.container);
      if (entry !== undefined && at !== undefined) {
        this.found.push({ format: report.format, path: at, name: report.name, folder: entry.folder });
        this.paths.set(at, report.path);
      }
    }
  }

  /** The reports of the exited processes that were written, in announcement order. */
  written(): readonly WrittenReport[] {
    return this.found;
  }

  /** The path Testo announced for each written path. */
  announcedPaths(): ReadonlyMap<string, string> {
    return this.paths;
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
  const numbers = repeatNumbers(names);
  return names.map((name, index) => {
    const number = numbers[index] ?? 1;
    return number === 1 ? name : `${name} ${String(number)}`;
  });
}

/** For each of [names], how many times it appeared up to there: 1, 2 … */
function repeatNumbers(names: readonly string[]): number[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count;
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
 * at [baseUri], the report folder's webview URI, and the script that restores hash links, first in its head;
 * [scriptSources] are allowed to serve scripts too.
 */
export function reportTabHtml(page: string, baseUri: string, cspSource: string, scriptSources: readonly string[] = []): string {
  const csp = `default-src 'none'; script-src 'unsafe-inline' ${[cspSource, ...scriptSources].join(' ')}; style-src 'unsafe-inline' ${cspSource}; img-src data: ${cspSource}`;
  const head = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}"><base href="${escapeAttribute(baseUri)}"><script>${HASH_LINKS}</script>`;
  // Only before the first <body> or <script>: a page's own data may hold the text «<head>» (#508 review of c4413db).
  const content = page.search(/<(body|script)[\s>]/i);
  const prologue = content < 0 ? page : page.slice(0, content);
  const opening = /<head(\s[^>]*)?>/i.exec(prologue);
  if (opening === null) {
    // A page without a head, such as Infection's report: inside <html>, so a doctype before it stays first.
    const html = /<html(\s[^>]*)?>/i.exec(prologue);
    const after = html === null ? 0 : html.index + html[0].length;
    return `${page.slice(0, after)}<head>${head}</head>${page.slice(after)}`;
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
