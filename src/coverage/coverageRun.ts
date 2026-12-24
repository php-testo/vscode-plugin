import type { FlagReport } from './arguments';
import { parseClover } from './clover';
import { parseCobertura } from './cobertura';
import { parseCoverageXml } from './coverageXml';
import { mergeReports, type MergedFile } from './merge';
import type { ReportFile } from './model';
import { inScope } from './paths';
import type { CoverageEngine, CoverageFormat } from './settings';

/** One Testo process of a coverage run, as its end sees it. */
export interface CoverageProcess {
  /** The workspace folder the process ran for. */
  readonly folder: string;
  /** Its working directory. */
  readonly cwd: string;
  /** The reports it was asked to write. */
  readonly reports: readonly FlagReport[];
  /** Whether PHP started and ran Testo; false when it could not start. */
  readonly ran: boolean;
  readonly engine: CoverageEngine;
  /** Whether every target of the process is a bench item. */
  readonly benchOnly: boolean;
}

/** The file system as the end of a coverage run reads it. */
export interface CoverageFiles {
  /** The modification time in milliseconds since the epoch; undefined when the file does not exist. */
  modifiedAt(path: string): Promise<number | undefined>;
  read(path: string): Promise<string>;
}

/** A coverage run at its end: when it started, its processes, and whether the user cancelled it. */
export interface EndingCoverageRun {
  readonly startedAt: number;
  readonly processes: readonly CoverageProcess[];
  readonly cancelled: () => boolean;
}

/** What a coverage run collected: the merged files to show, lines for the run output, and warnings to show. */
export interface CollectedCoverage {
  readonly files: readonly MergedFile[];
  readonly output: readonly string[];
  readonly warnings: readonly string[];
}

/** The reader of each format: the report at a path, read with the process's working directory (criteria 8–10). */
const READERS: Readonly<Record<CoverageFormat, (report: string, cwd: string, files: CoverageFiles) => Promise<ReportFile[]>>> = {
  cobertura: async (report, cwd, files) => parseCobertura(await files.read(report), cwd),
  clover: async (report, cwd, files) => parseClover(await files.read(report), cwd),
  'coverage-xml': parseCoverageXml,
};

/**
 * Reads the fresh reports of every process of [run] and merges them (criteria 7, 12, 13, 21–24). Undefined when the
 * run is cancelled, also while its reports are read: a cancelled run adds no coverage.
 */
export async function collectCoverage(run: EndingCoverageRun, files: CoverageFiles): Promise<CollectedCoverage | undefined> {
  const since = Math.floor(run.startedAt / 1000) * 1000;
  const shown: ReportFile[] = [];
  const output: string[] = [];
  const foldersWithReport = new Set<string>();
  let parsed = 0;
  let executed = false;
  for (const process of run.processes) {
    for (const report of process.reports) {
      if (run.cancelled()) {
        return undefined;
      }
      const at = await files.modifiedAt(report.path);
      if (at === undefined || at < since) {
        continue;
      }
      foldersWithReport.add(process.folder);
      let reportFiles: ReportFile[];
      try {
        reportFiles = await READERS[report.format](report.path, process.cwd, files);
      } catch (error) {
        output.push(`Cannot read the coverage report ${report.path}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      parsed++;
      executed ||= reportFiles.some((file) => [...file.lines.values()].some((line) => line.executed));
      shown.push(...reportFiles.filter((file) => inScope(file.path, process.folder, process.cwd)));
    }
  }
  if (run.cancelled()) {
    return undefined;
  }
  const warnings = missingReports(run.processes, foldersWithReport);
  if (parsed > 0 && !executed && run.processes.some((process) => process.engine === 'xdebug' && !process.benchOnly)) {
    warnings.push("Testo's coverage reports have no executed lines. If PCOV is loaded, Testo uses it even when pcov.enabled is off.");
  }
  return { files: mergeReports(shown), output, warnings };
}

/** The warning of criterion 21 for each folder whose processes all ran Testo with a report flag and wrote no report. */
function missingReports(processes: readonly CoverageProcess[], foldersWithReport: ReadonlySet<string>): string[] {
  const folders = [...new Set(processes.map((process) => process.folder))];
  return folders
    .filter((folder) => {
      const own = processes.filter((process) => process.folder === folder);
      return own.every((process) => process.ran) && own.some((process) => process.reports.length > 0) && !foldersWithReport.has(folder);
    })
    .map((folder) => `No coverage was collected for ${folder}. Testo needs Xdebug with XDEBUG_MODE=coverage, PCOV, or turbocov.`);
}
