import type { BranchCount, LineCoverage, ReportFile } from './model';

/** One source file with every report about it merged (criterion 13). */
export interface MergedFile {
  readonly path: string;
  readonly lines: ReadonlyMap<number, LineCoverage>;
  /** The larger `<totals>` of the reports that state one. */
  readonly totals?: number;
  /** Whether a report that lists every executable line (Cobertura, Clover) describes the file. */
  readonly allLines: boolean;
  /** The covering tests of each line. */
  readonly tests: ReadonlyMap<number, ReadonlySet<string>>;
}

/** The counts VS Code shows for a file: covered of all statements, and of all branches when a line has any. */
export interface FileSummary {
  readonly statements: BranchCount;
  readonly branches?: BranchCount;
}

/** A line two reports describe: executed when either says so; the branches of the larger total, then covered count. */
export function mergeLine(a: LineCoverage | undefined, b: LineCoverage): LineCoverage {
  if (a === undefined) {
    return b;
  }
  const branches = largerBranches(a.branches, b.branches);
  const executed = a.executed || b.executed;
  return branches === undefined ? { executed } : { executed, branches };
}

function largerBranches(a: BranchCount | undefined, b: BranchCount | undefined): BranchCount | undefined {
  if (a === undefined || b === undefined) {
    return a ?? b;
  }
  if (a.total !== b.total) {
    return a.total > b.total ? a : b;
  }
  return a.covered >= b.covered ? a : b;
}

interface MergingFile {
  readonly lines: Map<number, LineCoverage>;
  totals?: number;
  allLines: boolean;
  readonly tests: Map<number, Set<string>>;
}

/** [reports] merged per source file, in the order the files first appear (criterion 13). */
export function mergeReports(reports: readonly ReportFile[]): MergedFile[] {
  const merged = new Map<string, MergingFile>();
  for (const report of reports) {
    const file: MergingFile = merged.get(report.path) ?? { lines: new Map(), allLines: false, tests: new Map() };
    for (const [number, line] of report.lines) {
      file.lines.set(number, mergeLine(file.lines.get(number), line));
    }
    if (report.totals === undefined) {
      file.allLines = true;
    } else {
      file.totals = Math.max(file.totals ?? 0, report.totals);
    }
    for (const [number, tests] of report.tests ?? []) {
      const lineTests = file.tests.get(number) ?? new Set<string>();
      for (const test of tests) {
        lineTests.add(test);
      }
      file.tests.set(number, lineTests);
    }
    merged.set(report.path, file);
  }
  return [...merged].map(([path, file]) => ({ path, ...file }));
}

/**
 * The counts of [file] (criterion 14): statements from its merged lines, or from `<totals>` for a file only coverage-xml
 * lists; branches summed over its lines when a line has any.
 */
export function fileSummary(file: MergedFile): FileSummary {
  const lines = [...file.lines.values()];
  const covered = lines.filter((line) => line.executed).length;
  const total = file.allLines || file.totals === undefined ? lines.length : Math.max(file.totals, covered);
  const withBranches = lines.flatMap((line) => (line.branches === undefined ? [] : [line.branches]));
  const statements = { covered, total };
  if (withBranches.length === 0) {
    return { statements };
  }
  return {
    statements,
    branches: {
      covered: withBranches.reduce((sum, branch) => sum + branch.covered, 0),
      total: withBranches.reduce((sum, branch) => sum + branch.total, 0),
    },
  };
}

/** One line of a file's detailed coverage: zero-based, executed, and one entry per branch, the covered ones true. */
export interface StatementDetail {
  readonly line: number;
  readonly executed: boolean;
  readonly branches: readonly boolean[];
}

/** The detailed coverage of [file] in line order (criterion 15). */
export function statementsOf(file: MergedFile): StatementDetail[] {
  return [...file.lines]
    .sort(([a], [b]) => a - b)
    .map(([number, line]) => ({
      line: number - 1,
      executed: line.executed,
      branches: Array.from({ length: line.branches?.total ?? 0 }, (_, index) => index < (line.branches?.covered ?? 0)),
    }));
}
