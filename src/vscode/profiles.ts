import * as vscode from 'vscode';
import { diffProfiles, profileLabel, runnableProfiles, sameProfiles, type ProfileKind, type ProfileSlot, type TestoProfile } from '../testo/profiles';
import { readProfilesSetting } from './settings';
import type { TestRunner } from './testRunner';

/** The VS Code kind of each profile kind (spec S11, criterion 5). */
const VS_CODE_KIND: Readonly<Record<ProfileKind, vscode.TestRunProfileKind>> = {
  run: vscode.TestRunProfileKind.Run,
  debug: vscode.TestRunProfileKind.Debug,
  coverage: vscode.TestRunProfileKind.Coverage,
  mutation: vscode.TestRunProfileKind.Coverage,
};

/** The kinds a named profile can run in. */
const RUNNABLE: ReadonlySet<ProfileKind> = new Set(['run', 'debug', 'coverage', 'mutation']);

/** The test run profiles of `testo.profiles`, kept in step with the setting (spec S11, criteria 4–7). */
export class NamedProfiles implements vscode.Disposable {
  private profiles: readonly TestoProfile[] = [];
  private readonly created = new Map<string, vscode.TestRunProfile>();
  private readonly current = new Map<string, TestoProfile>();
  private waiters: (() => void)[] = [];
  /** The gear of a named profile's test run profiles (spec S11, criterion 11). */
  configure: ((name: string) => void) | undefined;

  constructor(
    private readonly controller: vscode.TestController,
    private readonly runner: TestRunner,
  ) {}

  /** The named profiles the test run profiles follow now. */
  get list(): readonly TestoProfile[] {
    return this.profiles;
  }

  /** The test run profile of [name] for [kind], while `testo.profiles` has it. */
  find(name: string, kind: ProfileKind): vscode.TestRunProfile | undefined {
    return this.created.get(keyOf({ name, kind }));
  }

  /**
   * The test run profile of [name] for [kind] once a refresh has applied the list `testo.profiles` holds now (criterion
   * 19: Run waits until criterion 6 applied the list it saved, a changed profile as well as a new one); undefined when
   * that has not happened after [timeout] milliseconds.
   */
  async whenFound(name: string, kind: ProfileKind, timeout = 5000): Promise<vscode.TestRunProfile | undefined> {
    const deadline = Date.now() + timeout;
    while (!this.isCurrent() && Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    return this.isCurrent() ? this.find(name, kind) : undefined;
  }

  /** Whether the test run profiles follow `testo.profiles` as it is now. */
  private isCurrent(): boolean {
    return sameProfiles(this.profiles, runnableProfiles(readProfilesSetting().profiles, RUNNABLE).profiles);
  }

  /** Reads `testo.profiles` and applies it; shows each warning of the read once (criterion 4). */
  refresh(): void {
    const read = readProfilesSetting();
    const { profiles: runnable, warnings } = runnableProfiles(read.profiles, RUNNABLE);
    for (const warning of [...read.warnings, ...warnings]) {
      void vscode.window.showWarningMessage(warning);
    }
    const diff = diffProfiles(this.profiles, runnable);
    for (const slot of diff.remove) {
      this.created.get(keyOf(slot))?.dispose();
      this.created.delete(keyOf(slot));
      this.current.delete(keyOf(slot));
    }
    for (const slot of [...diff.keep, ...diff.add]) {
      this.current.set(keyOf(slot), slot.profile);
    }
    for (const slot of diff.add) {
      this.created.set(keyOf(slot), this.create(slot));
    }
    this.profiles = runnable;
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) {
      wake();
    }
  }

  private create(slot: ProfileSlot): vscode.TestRunProfile {
    const key = keyOf(slot);
    const profile = (): TestoProfile => this.current.get(key) ?? slot.profile;
    const handler = (request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> => {
      switch (slot.kind) {
        case 'debug':
          return this.runner.debug(request, token, profile());
        case 'coverage':
          return this.runner.coverage(request, token, profile());
        case 'mutation':
          return this.runner.mutation(request, token, profile());
        default:
          return this.runner.run(request, token, profile());
      }
    };
    const created = this.controller.createRunProfile(profileLabel(slot.name, slot.kind), VS_CODE_KIND[slot.kind], handler, false);
    created.configureHandler = () => {
      this.configure?.(slot.name);
    };
    if (slot.kind === 'coverage' || slot.kind === 'mutation') {
      created.loadDetailedCoverage = (_run, coverage) => Promise.resolve(this.runner.coverageStore.details(coverage));
      created.loadDetailedCoverageForTest = (_run, coverage, test) => Promise.resolve(this.runner.coverageStore.detailsForTest(coverage, test));
    }
    return created;
  }

  dispose(): void {
    for (const created of this.created.values()) {
      created.dispose();
    }
    this.created.clear();
  }
}

function keyOf(slot: Pick<ProfileSlot, 'name' | 'kind'>): string {
  return `${slot.kind}\n${slot.name}`;
}
