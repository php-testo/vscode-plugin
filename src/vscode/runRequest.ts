import * as vscode from 'vscode';
import { distinctTargets } from '../testo/abstractRuns';
import type { TestLocation } from '../testo/locationHint';
import { scopeRequest } from '../testo/repeatRequest';
import { locationKey, runLabel } from '../testo/runArchive';
import type { RunRequest } from '../testo/runManifest';
import { scopeLabel } from '../testo/runScope';
import { selectTests, withoutCovered } from '../testo/selection';
import { runTargets } from './abstractOutcomes';
import type { RunJob } from './runJob';
import type { TestTree } from './testTree';

/** What a Test Explorer request runs and what `run.json` records of it. */
export class RunRequests {
  constructor(private readonly tree: TestTree) {}

  /** The label and request `run.json` records: a CodeLens run records its scope (S7 0.6, criteria 2, 17). */
  recordedRequest(job: RunJob): { label: string; request: RunRequest } {
    const [folder] = job.byFolder.keys();
    if (job.scope !== undefined && folder !== undefined) {
      return { label: scopeLabel(job.scope), request: scopeRequest(job.scope, { name: folder.name, path: folder.uri.fsPath }) };
    }
    return { label: runLabel(job.request.include?.map((item) => item.label)), request: this.requestKeys(job.request) };
  }

  /** The location keys of the items [request] includes and excludes (S7 criteria 2, 4). */
  private requestKeys(request: vscode.TestRunRequest): RunRequest {
    if (request.include === undefined && (request.exclude ?? []).length === 0) {
      return 'all';
    }
    return { include: this.keysOf(request.include ?? []), exclude: this.keysOf(request.exclude ?? []) };
  }

  /** The location keys of [items], leaving out those with no location or workspace folder. */
  keysOf(items: readonly vscode.TestItem[]): string[] {
    return items.flatMap((item) => {
      const location = this.tree.locationOf(item);
      // The folder of the location, not of the item: a copy of an abstract test is declared in another file.
      const folder = location === undefined ? undefined : vscode.workspace.getWorkspaceFolder(vscode.Uri.file(location.path));
      return location === undefined || folder === undefined ? [] : [locationKey(folder.name, folder.uri.fsPath, location)];
    });
  }

  /** The fewest items that run what [request] asks for; undefined: everything. */
  itemsToRun(request: vscode.TestRunRequest): vscode.TestItem[] | undefined {
    const excluded = new Set(request.exclude ?? []);
    if (request.include === undefined && excluded.size === 0) {
      return undefined;
    }
    const requested = withoutCovered(request.include ?? this.tree.roots(), (item) => item.parent);
    return excluded.size === 0 ? requested : selectTests(requested, excluded, (item) => this.tree.childrenOf(item));
  }

  /**
   * The locations of [items] by workspace folder, each test once; undefined [items] run every folder whole. A
   * location's folder is that of its own file: a copy of an abstract test may lie in another folder than the item.
   */
  targetsByFolder(items: readonly vscode.TestItem[] | undefined): Map<vscode.WorkspaceFolder, TestLocation[] | undefined> {
    const byFolder = new Map<vscode.WorkspaceFolder, TestLocation[] | undefined>();
    if (items === undefined) {
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        byFolder.set(folder, undefined);
      }
      return byFolder;
    }
    const targets = items.flatMap((item) => {
      const location = this.tree.locationOf(item);
      return location === undefined ? [] : runTargets(this.tree, item, location);
    });
    for (const target of distinctTargets(targets)) {
      const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(target.path));
      if (folder !== undefined) {
        byFolder.set(folder, [...(byFolder.get(folder) ?? []), target]);
      }
    }
    return byFolder;
  }
}
