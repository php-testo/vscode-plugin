import * as vscode from 'vscode';
import { diffProfiles, profileLabel, type ProfileKind, type ProfileSlot, type TestoProfile } from '../testo/profiles';
import { readProfilesSetting } from './settings';
import type { TestRunner } from './testRunner';

/** The VS Code kind of each profile kind (spec S11, criterion 5). */
const VS_CODE_KIND: Readonly<Record<ProfileKind, vscode.TestRunProfileKind>> = {
  run: vscode.TestRunProfileKind.Run,
  debug: vscode.TestRunProfileKind.Debug,
  coverage: vscode.TestRunProfileKind.Coverage,
  mutation: vscode.TestRunProfileKind.Coverage,
};

/** The kinds a named profile can run in now; `mutation` joins with S9's runner. */
const RUNNABLE: ReadonlySet<ProfileKind> = new Set(['run', 'debug', 'coverage']);

/** The test run profiles of `testo.profiles`, kept in step with the setting (spec S11, criteria 4–7). */
export class NamedProfiles implements vscode.Disposable {
  private profiles: readonly TestoProfile[] = [];
  private readonly created = new Map<string, vscode.TestRunProfile>();
  private readonly current = new Map<string, TestoProfile>();

  constructor(
    private readonly controller: vscode.TestController,
    private readonly runner: TestRunner,
  ) {}

  /** The test run profile of [name] for [kind], while `testo.profiles` has it. */
  find(name: string, kind: ProfileKind): vscode.TestRunProfile | undefined {
    return this.created.get(keyOf({ name, kind }));
  }

  /** Reads `testo.profiles` and applies it; shows each warning of the read once (criterion 4). */
  refresh(): void {
    const read = readProfilesSetting();
    for (const warning of read.warnings) {
      void vscode.window.showWarningMessage(warning);
    }
    const runnable = read.profiles.map((profile) => ({ ...profile, kinds: profile.kinds.filter((kind) => RUNNABLE.has(kind)) }));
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
        default:
          return this.runner.run(request, token, profile());
      }
    };
    const created = this.controller.createRunProfile(profileLabel(slot.name, slot.kind), VS_CODE_KIND[slot.kind], handler, false);
    if (slot.kind === 'coverage') {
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
