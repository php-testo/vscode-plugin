import type { TestLocation } from '../testo/locationHint';
import { reportCandidates, type ReportContainer } from '../testo/runFolders';
import { coverageArguments, coverageLevel, engineEnvironment, enginePhpArguments, engineVariables, flagReports, isBenchTarget } from './arguments';
import type { AnnouncedReport, ContainerSide, CoverageProcess } from './coverageRun';
import type { CoverageSettings } from './settings';

/** One Testo process of a coverage run, before it starts. */
export interface CoverageProcessInput {
  /** The workspace folder the process runs for. */
  readonly folder: string;
  /** Its working directory. */
  readonly cwd: string;
  readonly settings: CoverageSettings;
  readonly targets: readonly TestLocation[];
  /** The kinds of the method or function test at a location, for the bench rule (criterion 4). */
  readonly kindsOf: (location: TestLocation) => readonly string[] | undefined;
  /** The process's folder of the run, `<run folder>/p<N>`; undefined when the run has none. */
  readonly processFolder: string | undefined;
  /**
   * Under testo.commandPrefix: where the process writes its outputs, as the container names it: the process folder or
   * its staging folder, mapped (S10 criterion 18). The reports are still read from [processFolder].
   */
  readonly containerFolder?: string;
  /** Under testo.commandPrefix: how the container names the files of its reports (S10 criteria 16, 17). */
  readonly container?: ContainerSide;
  readonly testoVersion: string | undefined;
  /** The `--type` values a profile gives the process (spec S11, criterion 9); `bench` among them counts as a bench target. */
  readonly profileTypes?: readonly string[];
  /** The environment the child would inherit. */
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly platform: NodeJS.Platform;
}

/** What a coverage process is started with besides the Run profile's arguments, and its record once it exited. */
export interface CoverageProcessStart {
  /**
   * The working directory to start Testo in. On Windows its drive letter is upper-case, as Xdebug reports it: Testo's
   * coverage-xml compares the two case-sensitively and names every file by a slug otherwise (spec S6, risks).
   */
  readonly cwd: string;
  /** Testo arguments after the Run profile's own. */
  readonly testoArguments: readonly string[];
  /** PHP arguments before the Testo script. */
  readonly phpArguments: readonly string[];
  /** The child's whole environment; absent: it inherits the extension's own. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /** Only the variables the extension sets, for a wrapper that passes them through `env` (S10 criterion 11). */
  readonly variables: Readonly<Record<string, string>>;
  /** Lines for the run output before the process starts. */
  readonly notes: readonly string[];
  /** The process announced a report through `testoReport` (criterion 18); [container] under a prefix (S10 criterion 16). */
  announce(report: { readonly format: string; readonly path: string; readonly relativePath?: string }, container?: ReportContainer): void;
  /** The process as the end of the run sees it; [ran] is false when PHP could not start. */
  exited(ran: boolean): CoverageProcess;
}

/**
 * The start of one coverage process (criteria 2–5). Without a run folder no report can be written, so the process
 * gets a bare `--coverage` and a note says why its coverage stays empty.
 */
export function coverageProcess(input: CoverageProcessInput): CoverageProcessStart {
  const { processFolder, cwd } = input;
  const settings = processFolder === undefined ? { ...input.settings, formats: [] } : input.settings;
  const benches = input.targets.map((target) => isBenchTarget(target, input.kindsOf(target)));
  const testoArguments = coverageArguments({
    settings,
    testoVersion: input.testoVersion,
    processFolder: processFolder ?? cwd,
    ...(processFolder === undefined || input.containerFolder === undefined ? {} : { containerFolder: input.containerFolder }),
    benchTarget: benches.includes(true) || (input.profileTypes ?? []).includes('bench'),
  });
  const environment = engineEnvironment(settings.engine, input.environment);
  const notes =
    processFolder === undefined
      ? [`The run folder could not be made, so Testo writes no coverage report for ${input.folder} and no coverage is shown.`]
      : [];
  const announced: AnnouncedReport[] = [];
  return {
    cwd: input.platform === 'win32' ? cwd.replace(/^[a-z](?=:)/, (drive) => drive.toUpperCase()) : cwd,
    testoArguments,
    phpArguments: enginePhpArguments(settings, coverageLevel({ settings, testoVersion: input.testoVersion })),
    ...(environment === undefined ? {} : { environment }),
    variables: engineVariables(settings.engine),
    notes,
    announce: (report, container) => {
      announced.push({ format: report.format, candidates: reportCandidates(report, cwd, container) });
    },
    exited: (ran) => ({
      folder: input.folder,
      cwd,
      reports: processFolder === undefined ? [] : flagReports(settings.formats, processFolder),
      ran,
      engine: settings.engine,
      benchOnly: benches.length > 0 && !benches.includes(false),
      announced,
      ...(input.container === undefined ? {} : { container: input.container }),
    }),
  };
}
