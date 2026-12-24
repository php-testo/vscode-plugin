/**
 * How many files of a set lie under each folder, so whether a folder holds any of them costs one lookup per path
 * segment rather than a scan of the whole set (#530). Paths are slash-separated; the caller adds each path once.
 */
export class FolderCounts {
  private readonly counts = new Map<string, number>();

  add(path: string): void {
    for (const folder of foldersOf(path)) {
      this.counts.set(folder, (this.counts.get(folder) ?? 0) + 1);
    }
  }

  delete(path: string): void {
    for (const folder of foldersOf(path)) {
      const count = (this.counts.get(folder) ?? 0) - 1;
      if (count > 0) {
        this.counts.set(folder, count);
      } else {
        this.counts.delete(folder);
      }
    }
  }

  /** Whether a file of the set lies under [folder] at any depth; a trailing slash is ignored. */
  has(folder: string): boolean {
    return this.counts.has(folder.replace(/\/+$/, ''));
  }
}

/** The folders that hold [path], from its parent up to the first segment: `/a/b/c.php` gives `/a/b` and `/a`. */
function foldersOf(path: string): string[] {
  const folders: string[] = [];
  for (let end = path.lastIndexOf('/'); end > 0; end = path.lastIndexOf('/', end - 1)) {
    folders.push(path.slice(0, end));
  }
  return folders;
}
