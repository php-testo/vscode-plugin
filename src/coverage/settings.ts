/** A coverage report format Testo writes. */
export type CoverageFormat = 'cobertura' | 'clover' | 'coverage-xml';

/** `testo.coverage.level`: how much Testo collects; `auto` decides by engine and formats (criterion 3). */
export type CoverageLevel = 'auto' | 'line' | 'branch' | 'path';

/** `testo.coverage.engine`: the PHP extension the extension enables for a coverage run (criterion 5). */
export type CoverageEngine = 'xdebug' | 'pcov' | 'turbocov' | 'none';

/** The `testo.coverage.*` settings of one workspace folder, checked. */
export interface CoverageSettings {
  readonly formats: readonly CoverageFormat[];
  readonly level: CoverageLevel;
  readonly engine: CoverageEngine;
  /** Testo options added to a coverage run only. */
  readonly options: readonly string[];
  /** `testo.coverage.turbocovPaths`: what turbocov collects, passed as `turbocov.collect_paths` when not empty (S16). */
  readonly turbocovPaths: readonly string[];
}

/** The values each coverage setting takes; the form and `testo.profiles` check against the same lists. */
export const COVERAGE_FORMATS: readonly CoverageFormat[] = ['cobertura', 'clover', 'coverage-xml'];
export const COVERAGE_LEVELS: readonly CoverageLevel[] = ['auto', 'line', 'branch', 'path'];
export const COVERAGE_ENGINES: readonly CoverageEngine[] = ['xdebug', 'pcov', 'turbocov', 'none'];

/** How the settings pages name each engine (S16 criterion 1). */
export const COVERAGE_ENGINE_LABELS: Readonly<Record<CoverageEngine, string>> = { xdebug: 'Xdebug', pcov: 'PCOV', turbocov: 'Turbocov', none: 'None' };

const DEFAULTS: CoverageSettings = {
  formats: ['cobertura', 'coverage-xml'],
  level: 'auto',
  engine: 'xdebug',
  options: ['--type=!bench'],
  turbocovPaths: [],
};

/** [raw] setting values, each outside its type replaced by its default (criterion 25). */
export function coverageSettings(raw: Readonly<Record<keyof CoverageSettings, unknown>>): CoverageSettings {
  return {
    formats: [...new Set(listOf(raw.formats, (value): value is CoverageFormat => oneOf(COVERAGE_FORMATS, value), DEFAULTS.formats))],
    level: oneOf(COVERAGE_LEVELS, raw.level) ? raw.level : DEFAULTS.level,
    engine: oneOf(COVERAGE_ENGINES, raw.engine) ? raw.engine : DEFAULTS.engine,
    options: listOf(raw.options, isString, DEFAULTS.options),
    turbocovPaths: listOf(raw.turbocovPaths, isString, DEFAULTS.turbocovPaths),
  };
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function oneOf<T extends string>(allowed: readonly T[], value: unknown): value is T {
  return allowed.some((each) => each === value);
}

/** The valid entries of [value], in order; [fallback] when it is no list, or a non-empty list that keeps none. */
function listOf<T>(value: unknown, valid: (entry: unknown) => entry is T, fallback: readonly T[]): readonly T[] {
  if (!Array.isArray(value)) {
    return fallback;
  }
  const kept = value.filter(valid);
  return value.length > 0 && kept.length === 0 ? fallback : kept;
}
