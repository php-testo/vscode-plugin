/**
 * The merged files behind the coverage entries each run added, until the run is disposed (criteria 15, 26). [Run] is a
 * test run, [Entry] a coverage entry VS Code hands back for detail, [File] what the entry was made from.
 */
export class CoverageByRun<Run, Entry, File> {
  private readonly files = new Map<Entry, File>();
  private readonly byRun = new Map<Run, Entry[]>();

  add(run: Run, entries: readonly (readonly [Entry, File])[]): void {
    for (const [entry, file] of entries) {
      this.files.set(entry, file);
    }
    this.byRun.set(run, [...(this.byRun.get(run) ?? []), ...entries.map(([entry]) => entry)]);
  }

  fileOf(entry: Entry): File | undefined {
    return this.files.get(entry);
  }

  /** Drops what [run] added. */
  forget(run: Run): void {
    for (const entry of this.byRun.get(run) ?? []) {
      this.files.delete(entry);
    }
    this.byRun.delete(run);
  }
}
