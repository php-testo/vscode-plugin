import * as path from 'node:path';
import { COVERAGE_ENGINES } from '../../coverage/settings';
import { splitArguments } from '../../testo/commandLine';
import { fieldOf } from './fields';
import { isEditorKey, SIDEBAR_FIELDS, type SidebarKey } from './sidebarFields';

// What an edit in the Settings view of the Testo sidebar writes (spec S12, criteria 19, 21, 22). Kept apart from
// sidebarFields, which the webview bundles, since these rules need Node.

/** What an edit of [key] to [raw] writes: a value (undefined removes the key), or why it writes nothing (criterion 22). */
export function editOf(key: SidebarKey, raw: string | boolean): { readonly value: unknown } | { readonly reason: string } {
  const spec = SIDEBAR_FIELDS.find((candidate) => candidate.key === key);
  if (spec === undefined) {
    return { reason: `${key} is not a field of this view.` };
  }
  if (spec.control === 'checkbox') {
    return typeof raw === 'boolean' ? { value: raw } : { reason: `${spec.label} takes on or off.` };
  }
  if (typeof raw !== 'string') {
    return { reason: `${spec.label} takes a text.` };
  }
  const text = raw.trim();
  if (key === 'coverage.engine') {
    return (COVERAGE_ENGINES as readonly string[]).includes(text)
      ? { value: text }
      : { reason: `${text} is not one of ${COVERAGE_ENGINES.join(', ')}.` };
  }
  if (text === '') {
    return { value: undefined };
  }
  if (!isEditorKey(key) && fieldOf(key).kind === 'list') {
    return unclosedQuote(text) ? { reason: 'A quote is not closed.' } : { value: splitArguments(text) };
  }
  return { value: text };
}

function unclosedQuote(text: string): boolean {
  let quote: string | undefined;
  for (const char of text) {
    if (quote === undefined && (char === '"' || char === "'")) {
      quote = char;
    } else if (char === quote) {
      quote = undefined;
    }
  }
  return quote !== undefined;
}

/** What «Browse…» writes for [file]: a config file inside [folder] relative to it, with `/`; anything else as picked. */
export function browsedValue(key: 'php' | 'config', folder: string, file: string): string {
  const relative = path.relative(folder, file);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  return key === 'config' && inside ? relative.split(path.sep).join('/') : file;
}
