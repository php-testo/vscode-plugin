import type { Parser } from 'web-tree-sitter';
import { normalizePath } from '../locationHint';
import { mutantContexts, type MutantContext } from './apply';
import { withIgnored, type IgnoredVerdicts } from './ignore';
import { readRunFile, runFilePath } from './runFiles';
import type { ShownMutationRun } from './shownRun';

/** Where the files of a shown run are found and read. */
export interface RunFileAccess {
  /** The workspace folders: the only places a run's files are read or opened from. */
  readonly roots: () => readonly string[];
  /** The text an editor holds for the host path [local], or undefined when no editor has it open. */
  readonly openText: (local: string) => string | undefined;
  /** {@link runFilePath} unless a test gives another. */
  readonly resolve?: (local: string, roots: readonly string[]) => string | undefined;
  /** {@link readRunFile} unless a test gives another. */
  readonly read?: (local: string) => Buffer | undefined;
}

/**
 * The files of the run the Mutations view shows, as one refresh after another reads them (#575 points 1, 2, 4): host
 * paths and saved bytes until they are read again, the context of each row until the next refresh, and the Ignore
 * verdicts of each file while its text stays.
 */
export class ShownRunFiles {
  /** Parses a mutated file to tell a statement already ignored, which offers no Ignore (#564). */
  parser: Parser | undefined;
  private shown: ShownMutationRun | undefined;
  private readonly locals = new Map<string, string | undefined>();
  private localSet: ReadonlySet<string> | undefined;
  private readonly contents = new Map<string, Buffer | undefined>();
  private contexts: ReadonlyMap<string, MutantContext> | undefined;
  private applied: ReadonlySet<string> | undefined;
  private verdicts: IgnoredVerdicts = new Map();
  /** The workspace folders the kept paths were resolved in: another set reads them again (#578). */
  private rootsKey: string | undefined;

  constructor(private readonly access: RunFileAccess) {}

  /** Starts over with [run]. */
  show(run: ShownMutationRun | undefined): void {
    this.shown = run;
    this.verdicts = new Map();
    this.reread();
  }

  /** The files may have moved or changed on disk: their paths and bytes are read again. */
  reread(): void {
    this.rootsKey = undefined;
    this.locals.clear();
    this.localSet = undefined;
    this.contents.clear();
    this.refresh();
  }

  /** The rows are drawn again: their contexts are worked out again. */
  refresh(): void {
    this.contexts = undefined;
    this.applied = undefined;
  }

  /** The host path of the run's [file] to read or open; undefined outside the workspace folders (an imported run). */
  localPath(file: string): string | undefined {
    const roots = this.currentRoots();
    if (!this.locals.has(file)) {
      const resolve = this.access.resolve ?? runFilePath;
      this.locals.set(file, this.shown === undefined ? undefined : resolve(this.shown.localPaths.get(file) ?? file, roots));
    }
    return this.locals.get(file);
  }

  /** Whether the host path [fsPath] is a file of the shown run. */
  isRunFile(fsPath: string): boolean {
    this.currentRoots();
    this.localSet ??= new Set((this.shown?.run.files ?? []).flatMap((file) => this.localPath(file.path) ?? []));
    return this.localSet.has(normalizePath(fsPath));
  }

  /** The workspace folders now; when they are not those the kept paths were resolved in, the files are read again. */
  private currentRoots(): readonly string[] {
    const roots = this.access.roots();
    const key = roots.join('\0');
    if (key !== this.rootsKey) {
      this.reread();
      this.rootsKey = key;
    }
    return roots;
  }

  /** The bytes of a mutated file as saved, read once until {@link reread}. */
  savedContent(file: string): Buffer | undefined {
    if (!this.contents.has(file)) {
      const local = this.localPath(file);
      this.contents.set(file, local === undefined ? undefined : (this.access.read ?? readRunFile)(local));
    }
    return this.contents.get(file);
  }

  /** The text of a mutated file as the editor holds it, or as saved when it is not open (criterion 20). */
  currentText(file: string): string | undefined {
    const local = this.localPath(file);
    return (local === undefined ? undefined : this.access.openText(local)) ?? this.savedContent(file)?.toString('utf8');
  }

  /** The context value of each mutant of the shown run, each file's text asked once until the next refresh. */
  mutantContexts(): ReadonlyMap<string, MutantContext> {
    if (this.contexts === undefined) {
      const mutants = this.shown?.run.mutants ?? [];
      const texts = new Map<string, string | undefined>();
      const textOf = (file: string): string | undefined => {
        if (!texts.has(file)) {
          texts.set(file, this.currentText(file));
        }
        return texts.get(file);
      };
      const contexts = mutantContexts(mutants, textOf);
      this.contexts = this.parser === undefined ? contexts : withIgnored(contexts, mutants, textOf, this.parser, this.verdicts);
    }
    return this.contexts;
  }

  /** The node ids of the shown run's mutants written into their files (criterion 13, «applied»). */
  appliedMutants(): ReadonlySet<string> {
    this.applied ??= new Set([...this.mutantContexts()].filter(([, context]) => context === 'testoMutant.revert').map(([nodeId]) => nodeId));
    return this.applied;
  }
}
