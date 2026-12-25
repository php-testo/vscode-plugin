import { normalizePath } from '../locationHint';

/** Where a preset's path macros point (spec S14, assumption 1). */
export interface PresetContext {
  /** The workspace folder that holds the preset: IDEA's `$PROJECT_DIR$`. */
  readonly folder: string;
  /** The user's home directory: IDEA's `$USER_HOME$`. */
  readonly home: string;
}

const PROJECT_DIR = '$PROJECT_DIR$';
const USER_HOME = '$USER_HOME$';

/** [text] with a leading `$PROJECT_DIR$` or `$USER_HOME$` replaced by its directory, with forward slashes (criterion 4). */
export function expandPath(text: string, context: PresetContext): string {
  for (const [macro, directory] of [
    [PROJECT_DIR, context.folder],
    [USER_HOME, context.home],
  ] as const) {
    if (text === macro || text.startsWith(`${macro}/`) || text.startsWith(`${macro}\\`)) {
      return `${trimmed(directory)}${text.slice(macro.length)}`;
    }
  }
  return text;
}

/**
 * [value] as a preset stores it (criterion 14): a path under the folder, or relative to it, as `$PROJECT_DIR$/…` with
 * forward slashes; any other path as given.
 */
export function storedPath(value: string, context: PresetContext): string {
  const path = normalizePath(value);
  if (!isAbsolute(path)) {
    const relative = path.replace(/^(\.\/)+/, '').replace(/\/$/, '');
    return relative === '' || relative === '.' ? PROJECT_DIR : `${PROJECT_DIR}/${relative}`;
  }
  const folder = trimmed(context.folder);
  const drive = /^[a-z]:\//i.test(folder);
  const comparable = (text: string): string => (drive ? text.toLowerCase() : text);
  if (comparable(path) === comparable(folder)) {
    return PROJECT_DIR;
  }
  if (comparable(path).startsWith(`${comparable(folder)}/`)) {
    return `${PROJECT_DIR}${path.slice(folder.length)}`;
  }
  return value;
}

function trimmed(directory: string): string {
  return normalizePath(directory).replace(/\/+$/, '');
}

function isAbsolute(path: string): boolean {
  return path.startsWith('/') || /^[a-z]:\//i.test(path);
}
