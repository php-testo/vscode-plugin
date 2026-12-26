import type { CoverageFormat, CoverageLevel } from '../../coverage/settings';
import { DEFAULT_INFECTION_SETTINGS, type InfectionSettings } from '../infection/settings';

/** A preset's coverage engine: one the extension runs, or the name of another, such as `PHPDBG` (criterion 6). */
export type PresetEngine = 'xdebug' | 'pcov' | 'turbocov' | { readonly unsupported: string };

/**
 * What a `.run.xml` preset sets, in the extension's terms (spec S14, appendix): every value IDEA has a field for, its
 * default when the file leaves it out (Q2). Paths are as the file holds them, macros replaced.
 */
export interface PresetValues {
  /** The PHP interpreter by IDEA's name; none runs the folder's PHP (criterion 5). */
  readonly interpreterName: string | undefined;
  readonly phpOptions: readonly string[];
  /** Empty: the directory the extension picks, as IDEA does. */
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  /** Empty: none, Testo finds its own. */
  readonly config: string;
  readonly runnerOptions: readonly string[];
  readonly executable: string;
  readonly coverageEngine: PresetEngine;
  readonly coverageFormats: readonly CoverageFormat[];
  readonly coverageLevel: CoverageLevel;
  readonly coverageOptions: readonly string[];
  readonly reportsHtml: boolean;
  readonly reportsJunit: boolean;
  readonly infection: InfectionSettings;
  readonly types: readonly string[];
  readonly suites: readonly string[];
  readonly groups: readonly string[];
  readonly excludeGroups: readonly string[];
}

/** A preset of a file with nothing saved: IDEA's defaults (`K:launch/TestoRunSelection.kt`). */
export const DEFAULT_PRESET_VALUES: PresetValues = {
  interpreterName: undefined,
  phpOptions: [],
  cwd: '',
  env: {},
  config: '',
  runnerOptions: ['-q', '-n', '--teamcity'],
  executable: 'vendor/bin/testo',
  coverageEngine: 'xdebug',
  coverageFormats: ['cobertura', 'coverage-xml'],
  coverageLevel: 'auto',
  coverageOptions: ['--type=!bench'],
  reportsHtml: true,
  reportsJunit: true,
  infection: DEFAULT_INFECTION_SETTINGS,
  types: [],
  suites: [],
  groups: [],
  excludeGroups: [],
};
