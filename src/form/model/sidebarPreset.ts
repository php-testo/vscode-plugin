import { readInterpreters, type Interpreters } from '../../testo/runPresets/presetProfile';
import type { PresetValues } from '../../testo/runPresets/values';
import type { SettingsPreset } from '../sidebarProtocol';
import type { SidebarKey } from './sidebarFields';

// What the Settings view shows of a `.run.xml` preset (spec S14, criteria 9, 10, 21).

/** The values of the view's run fields while [values]' preset is shown (criterion 10); the PHP stays the folder's. */
export function presetSidebarValues(values: PresetValues): Partial<Record<Exclude<SidebarKey, 'php'>, unknown>> {
  return {
    config: values.config,
    'coverage.engine': typeof values.coverageEngine === 'string' ? values.coverageEngine : values.coverageEngine.unsupported,
    'coverage.level': values.coverageLevel,
    types: values.types,
    suites: values.suites,
    groups: values.groups,
    excludeGroups: values.excludeGroups,
  };
}

/** The «Preset» dropdown's entries after «Default»: the presets of [folder] by name, then by path (criterion 9). */
export function presetEntries(presets: readonly { readonly name: string; readonly relativePath: string; readonly folder: string }[], folder: string): SettingsPreset[] {
  return presets
    .filter((preset) => preset.folder === folder)
    .map(({ name, relativePath }) => ({ name, relativePath }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.relativePath.localeCompare(b.relativePath));
}

/** `testo.phpInterpreters` as [current] holds it, checked, with [name] mapped to [path] (criterion 21). */
export function withInterpreter(current: unknown, name: string, path: string): Interpreters {
  return { ...readInterpreters(current), [name]: path };
}

