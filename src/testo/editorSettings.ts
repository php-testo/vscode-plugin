/** The switches of the editor helpers (spec S8). */
export interface EditorSettings {
  /** `testo.diagnostics.groupNames`: warn on `#[Group]` names the command line cannot select. */
  readonly groupNames: boolean;
  /** `testo.decorations.testFiles`: the «T» badge on Testo test files. */
  readonly testFiles: boolean;
}

/** The raw values as VS Code gives them, of any type a user may write. */
export interface RawEditorSettings {
  readonly groupNames?: unknown;
  readonly testFiles?: unknown;
}

/** A value that is not a boolean counts as true, the default (spec S8, criterion 19). */
export function readEditorSettings(raw: RawEditorSettings): EditorSettings {
  return { groupNames: booleanOrTrue(raw.groupNames), testFiles: booleanOrTrue(raw.testFiles) };
}

function booleanOrTrue(value: unknown): boolean {
  return typeof value === 'boolean' ? value : true;
}

/** Whether a lens shows for a folder whose `testo.codeLens.*` key holds [value] (spec S13, criterion 2). */
export function lensShown(value: unknown): boolean {
  return booleanOrTrue(value);
}
