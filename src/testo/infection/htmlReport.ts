import { closeSync, openSync, readSync, writeSync } from 'node:fs';
import { reportTabHtml } from '../reports';

/** Infection's template links «Back» to `/`: the site root on a server, the drive root over `file://`. */
const BACK_LINK = Buffer.from('<a href="/">Back</a>', 'ascii');
/** The link opens the template's `<body>`; the report's JSON, megabytes of it, comes after. */
const HEAD_BYTES = 4096;
/** Infection's report loads its script there and keeps its data in an inline script (Q6). */
const REPORT_SCRIPT_SOURCE = 'https://cdn.jsdelivr.net/npm/mutation-testing-elements/';

/**
 * Blanks the Back link in the first 4096 bytes of the report at [file] in place, the rest of the file untouched (spec
 * S9, criterion 25; `KI:TestoInfectionHtmlReport.kt:19-29`); a file it cannot read or write stays as it is.
 */
export function cleanMutationReport(file: string): void {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(file, 'r+');
    const head = Buffer.alloc(HEAD_BYTES);
    const read = readSync(descriptor, head, 0, HEAD_BYTES, 0);
    const at = head.subarray(0, read).indexOf(BACK_LINK);
    if (at >= 0) {
      writeSync(descriptor, Buffer.alloc(BACK_LINK.length, ' '), 0, BACK_LINK.length, at);
    }
  } catch {
    // The report opens with its link: the browser or the tab still shows it.
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor);
    }
  }
}

/** The report [page] as its webview tab shows it: S5's report tab with the jsDelivr CDN allowed for scripts (Q6). */
export function mutationReportTabHtml(page: string, baseUri: string, cspSource: string): string {
  return reportTabHtml(page, baseUri, cspSource, [REPORT_SCRIPT_SOURCE]);
}
