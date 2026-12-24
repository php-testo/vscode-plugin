import { extname } from 'node:path';
import type { Parser } from 'web-tree-sitter';
import { readDeclarations } from '../discovery/declarations';
import type { DiscoveryRules } from '../discovery/testoRules';
import { isTestoFile } from '../discovery/testoFile';

/** The Explorer decoration of a Testo test file: a badge, no colour, not propagated (spec S8, criterion 14; Q3). */
export const TEST_FILE_BADGE = { badge: 'T', tooltip: 'Testo test file' } as const;

/** What decides whether a file has the badge. */
export interface BadgeInput {
  readonly path: string;
  /** Reads the file's text, only once every other check passed; undefined when it cannot be read. */
  readonly source: () => string | undefined;
  /** `testo.decorations.testFiles` of its folder. */
  readonly enabled: boolean;
  /** Whether its workspace folder has the Testo executable or a Testo config file; asked only after the cheap checks. */
  readonly configured: () => boolean;
  /** The rules of its suite; undefined outside every suite location. */
  readonly rules: DiscoveryRules | undefined;
}

/** Whether the file of [input] is a Testo file that gets the badge (criterion 14). */
export function hasTestFileBadge(input: BadgeInput, parser: Parser): boolean {
  const { path, source, rules } = input;
  if (extname(path).toLowerCase() !== '.php' || rules === undefined || !input.enabled || !input.configured()) {
    return false;
  }
  const text = source();
  return text !== undefined && isTestoFile(path, readDeclarations(text, parser), rules);
}

/** IDEA's «Testo is configured» for a folder: its Testo [executable] exists, or it has a [configFile] (criterion 14). */
export function testoConfigured(executable: string, configFile: string | undefined, exists: (path: string) => boolean): boolean {
  return configFile !== undefined || exists(executable);
}

/** Whether each file had the badge when last decorated, to tell which files changed (criterion 15). */
export class BadgeStates {
  private readonly badged = new Set<string>();
  private readonly known = new Set<string>();

  /** Records [badged] for [path]; true when the file was unknown with the badge, or its badge came or went. */
  set(path: string, badged: boolean): boolean {
    const was = this.badged.has(path);
    const changed = this.known.has(path) ? was !== badged : badged;
    this.known.add(path);
    if (badged) {
      this.badged.add(path);
    } else {
      this.badged.delete(path);
    }
    return changed;
  }

  /** Forgets [path], a deleted file; true when it had the badge. */
  remove(path: string): boolean {
    this.known.delete(path);
    return this.badged.delete(path);
  }

  /** Forgets every file, when a setting or a config file changed and each file is decorated again. */
  clear(): void {
    this.badged.clear();
    this.known.clear();
  }
}
