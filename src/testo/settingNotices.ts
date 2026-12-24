/** Remembers which value of a folder's setting was last warned about, so a warning shows once per settings change. */
export class SettingNotices {
  private readonly shown = new Map<string, string>();

  /** Whether [value] of [setting] in [folder] differs from the one last seen; remembers it. */
  fresh(folder: string, setting: string, value: unknown): boolean {
    const key = `${folder}\u0000${setting}`;
    const text = value === undefined ? 'undefined' : JSON.stringify(value);
    if (this.shown.get(key) === text) {
      return false;
    }
    this.shown.set(key, text);
    return true;
  }
}
