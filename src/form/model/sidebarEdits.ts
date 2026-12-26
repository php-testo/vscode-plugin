import * as path from 'node:path';
import { COVERAGE_ENGINES, COVERAGE_LEVELS } from '../../coverage/settings';
import { SIDEBAR_FIELDS, type SidebarKey, type SidebarValue } from './sidebarFields';

// What an edit in the Settings view of the Testo sidebar writes (spec S12, criteria 19, 21, 22; S14, criteria 20, 22).
// Kept apart from sidebarFields, which the webview bundles, since these rules need Node.

/** What an edit of [key] to [raw] writes: a value (undefined removes the key), or why it writes nothing (criterion 22). */
export function editOf(key: SidebarKey, raw: SidebarValue): { readonly value: unknown } | { readonly reason: string } {
  const spec = SIDEBAR_FIELDS.find((candidate) => candidate.key === key);
  if (spec === undefined) {
    return { reason: `${key} is not a field of this view.` };
  }
  if (spec.control === 'checkbox') {
    return typeof raw === 'boolean' ? { value: raw } : { reason: `${spec.label} takes on or off.` };
  }
  if (spec.control === 'list') {
    if (typeof raw !== 'object') {
      return { reason: `${spec.label} takes a list.` };
    }
    // One entry per value: a group name may hold a comma (S14 criterion 22). No entry removes the key, as a cleared text.
    const entries = raw.map((entry) => entry.trim()).filter((entry) => entry !== '');
    return { value: entries.length === 0 ? undefined : entries };
  }
  if (typeof raw !== 'string') {
    return { reason: `${spec.label} takes a text.` };
  }
  const text = raw.trim();
  if (key === 'coverage.engine' || key === 'coverage.level') {
    const allowed: readonly string[] = key === 'coverage.engine' ? COVERAGE_ENGINES : COVERAGE_LEVELS;
    return allowed.includes(text) ? { value: text } : { reason: `${text} is not one of ${allowed.join(', ')}.` };
  }
  return { value: text === '' ? undefined : text };
}

/** What «Browse…» writes for [file]: a config file inside [folder] relative to it, with `/`; anything else as picked. */
export function browsedValue(key: 'php' | 'config', folder: string, file: string): string {
  const relative = path.relative(folder, file);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  return key === 'config' && inside ? relative.split(path.sep).join('/') : file;
}
