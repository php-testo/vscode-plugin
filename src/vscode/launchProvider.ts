import * as path from 'node:path';
import * as vscode from 'vscode';
import { dynamicLaunches, launchError, profileProblem, readLaunch, type LaunchKind, type LaunchProfile } from '../testo/launchConfig';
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
    const base = folder?.uri.fsPath;
    const items =
      launch.paths.length === 0
        ? folder === undefined
          ? undefined
          : host.tree.itemsUnder(folder.uri)
        : launch.paths.flatMap((entry) => host.tree.itemsUnder(vscode.Uri.file(base === undefined ? entry : path.resolve(base, entry))));
    if (items?.length === 0) {
      void vscode.window.showErrorMessage(launchError(name, 'no Testo tests found there'));
      return undefined;
    }
    const cancellation = new vscode.CancellationTokenSource();
    void Promise.resolve(profile.runHandler(new vscode.TestRunRequest(items, undefined, profile), cancellation.token)).finally(() => {
      cancellation.dispose();
    });
    return undefined;
  }
}

/** Registers the `testo` configurations: those of launch.json, and the ones Run and Debug offers without it. */
export function registerLaunchProvider(host: () => Promise<LaunchHost> | undefined): vscode.Disposable[] {
  const provider = new TestoLaunchProvider(host);
  return [
    vscode.debug.registerDebugConfigurationProvider(LAUNCH_TYPE, provider),
    vscode.debug.registerDebugConfigurationProvider(LAUNCH_TYPE, provider, vscode.DebugConfigurationProviderTriggerKind.Dynamic),
  ];
}
