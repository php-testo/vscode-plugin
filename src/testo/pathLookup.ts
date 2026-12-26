import { posix, win32 } from 'node:path';

/** What {@link commandOnPath} reads of the process and the file system. */
export interface PathLookup {
  /** The `PATH` variable. */
  readonly path: string | undefined;
  /** The `PATHEXT` variable; Windows only. */
  readonly pathExt?: string | undefined;
  readonly platform: NodeJS.Platform;
  readonly isFile: (path: string) => boolean;
}

/**
 * The file the command [name] names on the `PATH`, as a shell would find it (on Windows with each `PATHEXT` extension in
 * turn); undefined when no directory of the `PATH` holds it.
 */
export function commandOnPath(name: string, lookup: PathLookup): string | undefined {
  const windows = lookup.platform === 'win32';
  const paths = windows ? win32 : posix;
  const extensions = windows ? (lookup.pathExt ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((each) => each !== '') : [''];
  for (const directory of (lookup.path ?? '').split(paths.delimiter)) {
    if (directory === '') {
      continue;
    }
    for (const extension of extensions) {
      const candidate = paths.join(directory, `${name}${extension.toLowerCase()}`);
      if (lookup.isFile(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}
