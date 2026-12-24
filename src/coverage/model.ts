/** How many branches of a line a report counts, and how many of them were taken. */
export interface BranchCount {
  readonly covered: number;
  readonly total: number;
}

/** One executable line of a source file as a report gives it. */
export interface LineCoverage {
  readonly executed: boolean;
  readonly branches?: BranchCount;
}

/** One source file of a coverage report. */
export interface ReportFile {
  /** The source file, as `normalizePath` gives it. */
  readonly path: string;
  /** The executable lines by their one-based number. */
  readonly lines: ReadonlyMap<number, LineCoverage>;
  /** The file's executable line count where the report states it (coverage-xml `<totals>`). */
  readonly totals?: number;
  /** The covering tests of each line, by one-based line number (coverage-xml). */
  readonly tests?: ReadonlyMap<number, readonly string[]>;
}
