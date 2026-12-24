import * as path from 'node:path';
import * as vscode from 'vscode';
import { dynamicLaunches, emptyPathsNotice, innermostAt, launchError, lineAppliesTo, profileProblem, readLaunch, splitLine, type LaunchKind, type LaunchProfile } from '../testo/launchConfig';
import { normalizePath } from '../testo/locationHint';
import type { TestTree } from './testTree';

export const LAUNCH_TYPE = 'testo';

/** What the launch configurations of type `testo` need from the rest of the extension. */
export interface LaunchHost {
  readonly tree: TestTree;
  /** The test run profile of [kind]: the named one of `testo.profiles` when [name] is given, else the built-in one. */
  profileFor(kind: LaunchKind, name: string | undefined): vscode.TestRunProfile | undefined;
  /** The entries of `testo.profiles`. */
  profiles(): readonly LaunchProfile[];
}

/**
 * Runs Testo from Run and Debug. A `testo` configuration starts no debug adapter: it starts a test run with the profile
 * it names and resolves to `undefined`, which ends the launch. A debug run opens its own PHP Debug session.
 */
export class TestoLaunchProvider implements vscode.DebugConfigurationProvider {
  /** [host] gives `undefined` while the workspace is not a Testo project, else the host once Testo has started. */
  constructor(private readonly host: () => Promise<LaunchHost> | undefined) {}

  async provideDebugConfigurations(): Promise<vscode.DebugConfiguration[]> {
    const host = await this.host();
    return dynamicLaunches(host?.profiles() ?? []).map((entry) => ({ ...entry, ...(entry.paths === undefined ? {} : { paths: [...entry.paths] }) }));
  }

  async resolveDebugConfigurationWithSubstitutedVariables(
    folder: vscode.WorkspaceFolder | undefined,
    configuration: vscode.DebugConfiguration,
  ): Promise<undefined> {
    const name = configuration.name;
    const started = this.host();
    if (started === undefined) {
      void vscode.window.showErrorMessage(launchError(name, 'this workspace is not a Testo project'));
      return undefined;
    }
    const host = await started;
    const read = readLaunch(configuration);
    if (!read.ok) {
      void vscode.window.showErrorMessage(launchError(name, read.reason));
      return undefined;
    }
    const { launch } = read;
    const problem = profileProblem(launch, host.profiles());
    const profile = problem === undefined ? host.profileFor(launch.kind, launch.profile) : undefined;
    if (profile === undefined) {
      void vscode.window.showErrorMessage(launchError(name, problem ?? `no ${launch.kind} profile`));
      return undefined;
    }
    const items = this.itemsOf(host.tree, folder, launch.paths, name);
    if (items?.length === 0) {
      return undefined;
    }
    // A token nobody cancels: Stop in Test Results ends the run through the run's own token, which the runner follows.
    const never = new vscode.CancellationTokenSource();
    void Promise.resolve(profile.runHandler(new vscode.TestRunRequest(items, undefined, profile), never.token)).finally(() => {
      never.dispose();
    });
    return undefined;
  }

  /**
   * The file items of [paths], relative ones against [folder]; a file path with a `:<line>` suffix gives the test at
   * that line, or its file outside every test; a folder with one names no tests; every test of [folder] without paths, of the workspace
   * without a folder (`undefined`). Places that hold no test are named in a warning, or in an error when none holds one.
   */
  private itemsOf(
    tree: TestTree,
    folder: vscode.WorkspaceFolder | undefined,
    paths: readonly string[],
    name: string,
  ): vscode.TestItem[] | undefined {
    if (paths.length === 0 && folder === undefined) {
      return undefined;
    }
    const base = folder?.uri.fsPath;
    const found =
      paths.length === 0 && folder !== undefined
        ? [{ place: folder.name, items: tree.itemsUnder(folder.uri) }]
        : paths.map((entry) => {
            const { path: place, row } = splitLine(entry);
            const target = base === undefined ? place : path.resolve(base, place);
            const files = tree.itemsUnder(vscode.Uri.file(target));
            if (row === undefined) {
              return { place: entry, items: files };
            }
            const filePaths = files.map((file) => tree.locationOf(file)?.path ?? '');
            const items = lineAppliesTo(normalizePath(target), filePaths)
              ? files.map((file) => innermostAt(tree.childrenOf(file), row, linesOf, (item) => tree.childrenOf(item)) ?? file)
              : [];
            return { place: entry, items };
          });
    const notice = emptyPathsNotice(found.map(({ place, items }) => ({ place, tests: items.length })));
    if (notice !== undefined) {
      const message = launchError(name, notice.reason);
      void (notice.level === 'error' ? vscode.window.showErrorMessage(message) : vscode.window.showWarningMessage(message));
    }
    return found.flatMap(({ items }) => items);
  }
}

function linesOf(item: vscode.TestItem): { start: number; end: number } | undefined {
  return item.range === undefined ? undefined : { start: item.range.start.line, end: item.range.end.line };
}

/** Registers the `testo` configurations: those of launch.json, and the ones Run and Debug offers without it. */
export function registerLaunchProvider(host: () => Promise<LaunchHost> | undefined): vscode.Disposable[] {
  const provider = new TestoLaunchProvider(host);
  return [
    vscode.debug.registerDebugConfigurationProvider(LAUNCH_TYPE, provider),
    vscode.debug.registerDebugConfigurationProvider(LAUNCH_TYPE, provider, vscode.DebugConfigurationProviderTriggerKind.Dynamic),
  ];
}
