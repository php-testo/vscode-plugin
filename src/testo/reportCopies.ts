import { cpSync, existsSync, mkdirSync, statSync } from 'node:fs';
import * as path from 'node:path';
import type { WrittenReport } from './runManifest';

/** The reports of a run, each copied report with its `copy`; [failure] is why the first that could not be copied was not. */
export interface CopiedReports {
  readonly reports: readonly WrittenReport[];
  readonly failure?: string;
}

/**
 * Copies each of [reports] that lies outside [runFolder] into `<runFolder>/reports/` and records the copy, relative to
 * the run folder (S7 criterion 5); a report inside it records its own place there, so an imported run finds it. A copy is named after the report's format, `-2`, `-3` … on a clash; a
 * report that is a whole folder (HTML with `assets/`, coverage-xml) is copied with that folder.
 */
export function copyReports(runFolder: string, reports: readonly WrittenReport[]): CopiedReports {
  const taken = new Set<string>();
  let failure: string | undefined;
  const copied = reports.map((report) => {
    if (isInside(runFolder, report.path)) {
      return { ...report, copy: path.relative(runFolder, report.path).split(path.sep).join('/') };
    }
    const base = freeName(fileNamePart(report.format), taken);
    const directory = isDirectoryLayout(report);
    const copy = directory ? `reports/${base}/${path.basename(report.path)}` : `reports/${base}${path.extname(report.path)}`;
    try {
      const source = directory ? path.dirname(report.path) : report.path;
      statSync(source);
      mkdirSync(path.join(runFolder, 'reports'), { recursive: true });
      const target = directory ? path.join(runFolder, 'reports', base) : path.join(runFolder, copy);
      cpSync(source, target, { recursive: directory, errorOnExist: true, force: false });
    } catch (error) {
      failure ??= `Cannot copy the Testo report ${report.path} into the run folder: ${error instanceof Error ? error.message : String(error)}`;
      return report;
    }
    return { ...report, copy };
  });
  return failure === undefined ? { reports: copied } : { reports: copied, failure };
}

function isInside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Whether [report] is the entry file of a report that is a whole folder: coverage-xml's `index.xml` with its per-file
 * XMLs (S6 assumption 6), or the HTML layout Testo writes for a destination that is no `.html` file, `index.html` with
 * its `assets/` beside it (S5 assumption 1).
 */
function isDirectoryLayout(report: WrittenReport): boolean {
  const name = path.basename(report.path);
  if (report.format === 'coverage-xml' && name === 'index.xml') {
    return true;
  }
  if (name !== 'index.html') {
    return false;
  }
  const assets = path.join(path.dirname(report.path), 'assets');
  return existsSync(assets) && statSync(assets).isDirectory();
}

/** [format] as a file name: each run of characters outside `[A-Za-z0-9._-]` made `-`, trimmed of `-` and `.`. */
function fileNamePart(format: string): string {
  const name = format.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return name === '' ? 'report' : name;
}

function freeName(base: string, taken: Set<string>): string {
  let name = base;
  for (let n = 2; taken.has(name); n++) {
    name = `${base}-${String(n)}`;
  }
  taken.add(name);
  return name;
}
