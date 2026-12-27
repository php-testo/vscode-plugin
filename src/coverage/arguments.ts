import * as path from 'node:path';
import { isAtLeast } from '../testo/installedVersion';
import type { TestLocation } from '../testo/locationHint';
import type { CoverageEngine, CoverageFormat, CoverageSettings } from './settings';

/** The first Testo with `--coverage-level` (spec S6, assumption 2). */
export const COVERAGE_LEVEL_TESTO = '0.10.41';

const NOT_BENCH = '--type=!bench';

/** One format's flag, the path it is given, and the file read back; IDEA's order (`K:launch/TestoCoverageArguments.kt`). */
const FLAGS: readonly { format: CoverageFormat; flag: string; target: string; read: readonly string[] }[] = [
  { format: 'clover', flag: '--coverage-clover', target: 'clover.xml', read: ['clover.xml'] },
  { format: 'cobertura', flag: '--coverage-cobertura', target: 'cobertura.xml', read: ['cobertura.xml'] },
  { format: 'coverage-xml', flag: '--coverage-xml', target: 'coverage-xml', read: ['coverage-xml', 'index.xml'] },
];

/** What one coverage process is started with besides the Run profile's arguments. */
export interface CoveragePlan {
  readonly settings: CoverageSettings;
  /** The installed Testo version; undefined when unknown, which counts as too old for `--coverage-level`. */
  readonly testoVersion: string | undefined;
  /** The process's own folder of the run, `<run folder>/p<N>`. */
  readonly processFolder: string;
  /** Under testo.commandPrefix: the folder the process writes its outputs to, as the container names it (S10 criterion 18). */
  readonly containerFolder?: string;
  /** Whether the process targets a bench item, which `--type=!bench` would leave with nothing to run. */
  readonly benchTarget: boolean;
}

/**
 * The coverage arguments of one Testo process (criteria 2–4): a report flag per format into its folder, or a bare
 * `--coverage`; the level; then the coverage options.
 */
export function coverageArguments(plan: CoveragePlan): string[] {
  const { settings, processFolder, containerFolder } = plan;
  const reports = FLAGS.filter(({ format }) => settings.formats.includes(format)).map(
    ({ flag, target }) =>
      `${flag}=${containerFolder === undefined ? path.join(processFolder, target) : path.posix.join(containerFolder, target)}`,
  );
  const level = coverageLevel(plan);
  return [
    ...(reports.length === 0 ? ['--coverage'] : reports),
    ...(level === undefined ? [] : [`--coverage-level=${level}`]),
    ...settings.options.filter((option) => !(plan.benchTarget && option === NOT_BENCH)),
  ];
}

/**
 * The `--coverage-level` to send; `auto` is `branch` for Xdebug, as IDEA sends it (`K:launch/TestoCoverageArguments.kt:45-50`),
 * and for turbocov (S16 criterion 3, the person on ask #71), each with a Cobertura or Clover report.
 */
export function coverageLevel({ settings, testoVersion }: Pick<CoveragePlan, 'settings' | 'testoVersion'>): string | undefined {
  if (!isAtLeast(testoVersion, COVERAGE_LEVEL_TESTO)) {
    return undefined;
  }
  if (settings.level !== 'auto') {
    return settings.level;
  }
  const branchFormat = settings.formats.includes('cobertura') || settings.formats.includes('clover');
  return (settings.engine === 'xdebug' || settings.engine === 'turbocov') && branchFormat ? 'branch' : undefined;
}

/** A report a coverage process is asked to write, and the file to read it from. */
export interface FlagReport {
  readonly format: CoverageFormat;
  readonly path: string;
}

/** The reports the flags of [formats] write into [processFolder]; coverage-xml is read through its `index.xml`. */
export function flagReports(formats: readonly CoverageFormat[], processFolder: string): FlagReport[] {
  return FLAGS.filter(({ format }) => formats.includes(format)).map(({ format, read }) => ({
    format,
    path: path.join(processFolder, ...read),
  }));
}

/**
 * The PHP arguments, before the Testo script, that enable the engine of [settings] (criterion 5); [level] is the
 * `--coverage-level` sent. turbocov reads its paths and its branch mode only at PHP startup (S16 criteria 2, 3).
 */
export function enginePhpArguments(settings: Pick<CoverageSettings, 'engine' | 'turbocovPaths'>, level: string | undefined): string[] {
  switch (settings.engine) {
    case 'pcov':
      return ['-dpcov.enabled=1'];
    case 'turbocov': {
      const paths = turbocovPaths(settings);
      return [
        ...(paths.length === 0 ? [] : [`-dturbocov.collect_paths=${paths.join(':')}`]),
        ...(level === 'branch' || level === 'path' ? ['-dturbocov.branches=1'] : []),
      ];
    }
    default:
      return [];
  }
}

/**
 * Why a turbocov run of [settings] may start no process (S16 criterion 10): Testo reads `turbocov.collect_paths` as
 * paths or as one `@<file>`, never both. Undefined for any other engine or list.
 */
export function turbocovPathsProblem(settings: Pick<CoverageSettings, 'engine' | 'turbocovPaths'>): string | undefined {
  const paths = turbocovPaths(settings);
  return settings.engine === 'turbocov' && paths.length > 1 && paths.some((entry) => entry.startsWith('@'))
    ? 'Cannot collect coverage: testo.coverage.turbocovPaths mixes an @file entry with other entries; turbocov reads either paths or one @file.'
    : undefined;
}

/**
 * The turbocov paths, trimmed, blank ones dropped: a blank one would empty the php.ini value it overrides (S16 criterion
 * 2). Testo checks the raw ini value for a leading `@` before it trims, so ` @file` would be read as a path.
 */
function turbocovPaths(settings: Pick<CoverageSettings, 'turbocovPaths'>): readonly string[] {
  return settings.turbocovPaths.map((entry) => entry.trim()).filter((entry) => entry !== '');
}

/** The variables the extension sets for PHP for [engine]: `XDEBUG_MODE=coverage` for Xdebug; else none. */
export function engineVariables(engine: CoverageEngine): Record<string, string> {
  return engine === 'xdebug' ? { XDEBUG_MODE: 'coverage' } : {};
}

/** The child's whole environment for [engine]: [inherited] with {@link engineVariables}; undefined when it sets none. */
export function engineEnvironment(
  engine: CoverageEngine,
  inherited: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> | undefined {
  const variables = engineVariables(engine);
  return Object.keys(variables).length === 0 ? undefined : { ...inherited, ...variables };
}

/**
 * Whether [target] is a bench item (criterion 4): a `@bench` or `:i:N@bench` child, or a method or function whose
 * only kind, [kinds], is bench (S2 criteria 5, 9).
 */
export function isBenchTarget(target: TestLocation, kinds: readonly string[] | undefined): boolean {
  return target.kind === 'bench' || (target.kind === undefined && kinds?.length === 1 && kinds[0] === 'bench');
}
