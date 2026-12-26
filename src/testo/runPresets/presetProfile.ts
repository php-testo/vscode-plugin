import { PROFILE_KINDS, profileNameProblem, type ProfileKind, type TestoProfile } from '../profiles';
import { isRecord } from '../jsonShape';
import { ENV_REPLACES } from '../profileRun';
import type { PresetValues } from './values';

/** A preset found in a workspace folder (spec S14, criterion 1), with the label its test run profiles take. */
export interface FoundPreset {
  readonly name: string;
  /** Unique among the test run profiles (criterion 7); the run record names the preset by it. */
  readonly label: string;
  /** The file's path relative to its folder, with forward slashes. */
  readonly relativePath: string;
  /** The workspace folder's path. */
  readonly folder: string;
  readonly values: PresetValues;
}

/** `testo.phpInterpreters`: an IDEA interpreter name and the PHP binary it stands for on this machine (Q3). */
export type Interpreters = Readonly<Record<string, string>>;

/** `testo.phpInterpreters` as the settings hold it, checked: names with a non-empty path, trimmed. */
export function readInterpreters(raw: unknown): Interpreters {
  if (!isRecord(raw)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(raw).flatMap(([name, path]) => (typeof path === 'string' && path.trim() !== '' ? [[name, path.trim()]] : [])),
  );
}

/**
 * The named profile a preset runs as (criteria 3, 7): every value of the preset as a run-time key, so the folder fills
 * only the keys IDEA has no field for; its `env` replaces the folder's. A PHP without a mapped name and an engine the extension does not run are left to
 * the folder; {@link presetRunRefusal} stops the runs that would need them.
 */
export function presetProfile(preset: FoundPreset, interpreters: Interpreters): TestoProfile {
  const { values } = preset;
  const php = values.interpreterName === undefined ? undefined : interpreters[values.interpreterName];
  const infection = Object.fromEntries(Object.entries(values.infection).map(([key, value]) => [`infection.${key}`, value as unknown]));
  return {
    name: preset.label,
    source: 'workspace',
    kinds: [...PROFILE_KINDS],
    types: values.types,
    suites: values.suites,
    groups: values.groups,
    excludeGroups: values.excludeGroups,
    settings: {
      ...(php === undefined ? {} : { php }),
      phpOptions: values.phpOptions,
      cwd: values.cwd,
      env: values.env,
      [ENV_REPLACES]: true,
      config: values.config,
      runnerOptions: values.runnerOptions,
      executable: values.executable,
      ...(typeof values.coverageEngine === 'string' ? { 'coverage.engine': values.coverageEngine } : {}),
      'coverage.formats': values.coverageFormats,
      'coverage.level': values.coverageLevel,
      'coverage.options': values.coverageOptions,
      'reports.html': values.reportsHtml,
      'reports.junit': values.reportsJunit,
      ...infection,
    },
  };
}

/** Why a run of [kind] with [preset] must stop before it starts (criteria 5, 6); undefined when it may run. */
export function presetRunRefusal(preset: Pick<FoundPreset, 'name' | 'values'>, kind: ProfileKind, interpreters: Interpreters): string | undefined {
  const { interpreterName, coverageEngine } = preset.values;
  if (interpreterName !== undefined && interpreters[interpreterName] === undefined) {
    return `Testo: preset «${preset.name}» uses the PHP interpreter «${interpreterName}»; pick its path in the Settings view.`;
  }
  if ((kind === 'coverage' || kind === 'mutation') && typeof coverageEngine !== 'string') {
    return `Testo: the coverage engine ${coverageEngine.unsupported} of preset «${preset.name}» is not supported; choose Xdebug, PCOV or Turbocov.`;
  }
  return undefined;
}

/** What {@link presetLabels} needs of a found preset. */
export interface LabelledPreset {
  readonly name: string;
  readonly folder: string;
  readonly folderName: string;
  readonly relativePath: string;
}

/**
 * The label of each of [presets], in order (criterion 7): the name, with the folder's in a [multiRoot] workspace; one
 * that a `testo.profiles` entry of [taken], a built-in profile or another preset also has gets the relative path, so
 * no preset keeps a label just by being found first.
 */
export function presetLabels(presets: readonly LabelledPreset[], taken: readonly string[], multiRoot: boolean): string[] {
  const plain = presets.map((preset) => (multiRoot ? `${preset.name} (${preset.folderName})` : preset.name));
  const takenNames = new Set(taken);
  return plain.map((label, index) => {
    const shared = plain.some((other, at) => at !== index && other === label);
    const clash = shared || takenNames.has(label) || profileNameProblem(label) !== undefined;
    return clash ? `${label} (${presets[index]?.relativePath ?? ''})` : label;
  });
}
