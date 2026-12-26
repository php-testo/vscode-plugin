import { COVERAGE_LEVELS, type CoverageLevel } from '../../coverage/settings';
import { profileNameProblem } from '../../testo/profiles';
import type { PresetContext } from '../../testo/runPresets/macros';
import { readRunFile, savedRunFile } from '../../testo/runPresets/runFile';
import { DEFAULT_PRESET_VALUES, type PresetEngine, type PresetValues } from '../../testo/runPresets/values';
import type { SidebarKey, SidebarValue } from './sidebarFields';

// The edited state of a preset the Settings view shows, and what Save As… writes (spec S14, criteria 13, 15).

/** The keys of the Settings view an edit of a shown preset changes in its file (criterion 13). */
export type DraftKey = 'config' | 'coverage.engine' | 'coverage.level' | 'types' | 'suites' | 'groups' | 'excludeGroups';

const DRAFT_KEYS: ReadonlySet<SidebarKey> = new Set<DraftKey>(['config', 'coverage.engine', 'coverage.level', 'types', 'suites', 'groups', 'excludeGroups']);

/** Whether an edit of [key] goes into the shown preset's file, to wait for Save. */
export function isDraftKey(key: SidebarKey): key is DraftKey {
  return DRAFT_KEYS.has(key);
}

/** [values] with [key] set to [value] as the view posted it: a text trimmed, a list entry by entry, trimmed, none empty. */
export function withDraftEdit(values: PresetValues, key: DraftKey, value: SidebarValue): PresetValues {
  const list = typeof value === 'object' ? value.map((entry) => entry.trim()).filter((entry) => entry !== '') : [];
  const text = typeof value === 'string' ? value.trim() : '';
  switch (key) {
    case 'config':
      return { ...values, config: text };
    case 'coverage.engine':
      // «None» is the folder setting's; a preset holding it could run no Coverage (criteria 6, 14).
      return text.toLowerCase() === 'none' ? values : { ...values, coverageEngine: engineOf(text) };
    case 'coverage.level':
      return isLevel(text) ? { ...values, coverageLevel: text } : values;
    case 'types':
    case 'suites':
    case 'groups':
    case 'excludeGroups':
      return { ...values, [key]: list };
  }
}

/** Whether [draft] differs from [file], the values its preset's file holds (criterion 13). */
export function draftEdited(file: PresetValues, draft: PresetValues): boolean {
  return JSON.stringify(file) !== JSON.stringify(draft);
}

/**
 * What Save As… writes (criterion 15): the shown preset's values, or, while «Default» is shown, IDEA's defaults with the
 * folder's [shown] run fields and filters (spec S20, criterion 5) over them; a folder value a preset cannot hold is left out.
 */
export function shownPresetValues(preset: PresetValues | undefined, shown: Readonly<Partial<Record<SidebarKey, unknown>>>): PresetValues {
  if (preset !== undefined) {
    return preset;
  }
  const config = shown.config;
  const engine = shown['coverage.engine'];
  const level = shown['coverage.level'];
  return {
    ...DEFAULT_PRESET_VALUES,
    ...(typeof config === 'string' ? { config } : {}),
    ...(engine === 'xdebug' || engine === 'pcov' || engine === 'turbocov' ? { coverageEngine: engine } : {}),
    ...(typeof level === 'string' && isLevel(level) ? { coverageLevel: level } : {}),
    ...filtersOf(shown),
  };
}

const FILTER_KEYS = ['types', 'suites', 'groups', 'excludeGroups'] as const;

/** The filters of [shown] that hold an entry, strings only. */
function filtersOf(shown: Readonly<Partial<Record<SidebarKey, unknown>>>): Partial<Pick<PresetValues, (typeof FILTER_KEYS)[number]>> {
  return Object.fromEntries(
    FILTER_KEYS.flatMap((key) => {
      const value = shown[key];
      const entries = Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
      return entries.length === 0 ? [] : [[key, entries]];
    }),
  );
}

/**
 * Why Save As… cannot write a preset named [typed] (criterion 15): no name, a control character, a Windows device name, a
 * built-in profile's, one [presets] of the folder already has, or one whose file [exists]; undefined when it can.
 */
export function saveAsNameProblem(typed: string, presets: readonly string[], exists: boolean): string | undefined {
  const name = typed.trim();
  if (name === '') {
    return 'Enter a name.';
  }
  // eslint-disable-next-line no-control-regex -- the control characters are what it looks for
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return 'A name cannot hold control characters.';
  }
  if (WINDOWS_DEVICE.test(name)) {
    return `«${name}» is a name Windows keeps for a device.`;
  }
  if (profileNameProblem(name) === 'a built-in profile has this name') {
    return `«${name}» is the name of a built-in profile.`;
  }
  if (presets.includes(name)) {
    return `A preset of this folder is already named «${name}».`;
  }
  return exists ? `${presetFilePath(name)} already exists.` : undefined;
}

/** The names Windows keeps for devices: a file named so, whatever its extension, writes nowhere. */
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** The file Save As… writes for [name], relative to the folder: IDEA's «Store as project file» (assumption 3). */
export function presetFilePath(name: string): string {
  return `.run/${name.trim().replace(/[\\/:*?"<>|]/g, '_')}.run.xml`;
}

function engineOf(text: string): PresetEngine {
  const lower = text.toLowerCase();
  return lower === 'xdebug' || lower === 'pcov' || lower === 'turbocov' ? lower : { unsupported: text };
}

function isLevel(text: string): text is CoverageLevel {
  return (COVERAGE_LEVELS as readonly string[]).includes(text);
}

/** The edits of a shown preset that wait for Save: [base] is its file's values when the first edit was made. */
export interface PresetDraft {
  readonly relativePath: string;
  readonly base: PresetValues;
  readonly values: PresetValues;
}

/**
 * What the view shows of the preset [shown] with [draft] (criteria 13, 18): the edits while they differ from the file as
 * the first edit found it, and whether the file changed on disk since; else the file. [keep] is false once the draft
 * edits nothing, or another preset or «Default» is shown; it stays true while the draft's preset, still [active] (the
 * file stored as active), is missing from the list for a moment because its file is broken or locked (criteria 11, 18).
 */
export function draftState(
  draft: PresetDraft | undefined,
  shown: { readonly relativePath: string; readonly values: PresetValues } | undefined,
  active?: string,
): { readonly values: PresetValues | undefined; readonly edited: boolean; readonly changedOnDisk: boolean; readonly keep: boolean } {
  if (shown === undefined && draft !== undefined && draft.relativePath === active) {
    return { values: undefined, edited: false, changedOnDisk: false, keep: true };
  }
  if (draft === undefined || shown === undefined || draft.relativePath !== shown.relativePath || !draftEdited(draft.base, draft.values)) {
    return { values: shown?.values, edited: false, changedOnDisk: false, keep: false };
  }
  return { values: draft.values, edited: true, changedOnDisk: draftEdited(draft.base, shown.values), keep: true };
}

/** The fields of a preset's values that an edit of each draft key changes. */
const DRAFT_FIELDS = ['config', 'coverageEngine', 'coverageLevel', 'types', 'suites', 'groups', 'excludeGroups'] as const satisfies readonly (keyof PresetValues)[];

/**
 * What Save writes over a preset file whose [text] is as the disk holds it now (criteria 14, 18): the values read from it,
 * with only the fields [draft] changed since its first edit laid over them, so a field changed on disk meanwhile stays;
 * or why it writes nothing (criterion 19).
 */
export function savedDraftFile(text: string, draft: PresetDraft, context: PresetContext): { readonly text: string } | { readonly reason: string } {
  const read = readRunFile(text, context);
  if (read.kind !== 'preset') {
    return savedRunFile(text, draft.values, context);
  }
  const changed = DRAFT_FIELDS.filter((field) => JSON.stringify(draft.base[field]) !== JSON.stringify(draft.values[field]));
  const values = changed.reduce<PresetValues>((current, field) => ({ ...current, [field]: draft.values[field] }), read.values);
  return savedRunFile(text, values, context);
}
