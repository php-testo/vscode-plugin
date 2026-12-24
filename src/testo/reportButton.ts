// The report button as plain data: the panel's webview reads these types, so this module imports nothing.

/** Where a report opens: a VS Code tab or the browser. */
export type OpenIn = 'tab' | 'browser';

/** How a report button looks: green, grey while the run goes on, blue, grey once it ended (criteria 16, 17). */
export type ReportLook = 'armed' | 'waiting' | 'ready' | 'missing';

/** An entry of a report button's menu: open in a tab or the browser, reveal the file, copy its path (criterion 19). */
export type ReportMenuAction = OpenIn | 'reveal' | 'copy';

export interface ReportMenuItem {
  readonly action: ReportMenuAction;
  readonly label: string;
  readonly enabled: boolean;
}

/** A report button of the panel's summary row (criteria 15–19). */
export interface ReportButton {
  /** The path Testo announced: the button's identity within its run. */
  readonly path: string;
  readonly label: string;
  readonly look: ReportLook;
  readonly tooltip: string;
  readonly menu: readonly ReportMenuItem[];
}
