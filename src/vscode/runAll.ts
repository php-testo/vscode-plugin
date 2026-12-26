import * as vscode from 'vscode';
import type { ProfileKind } from '../testo/profiles';
import type { NamedProfiles } from './profiles';
import { runWithProfile } from './profileRuns';
import { runWithConfiguration } from './resultsMenu';

/**
 * The commands of the Run All split button and its native context menu (spec S13, criteria 4–6): every test of the
 * workspace with the built-in profile of a kind, or with a named profile picked first. Arguments are ignored: the
 * context menu hands the button's context.
 */
export function registerRunAll(
  builtIn: Readonly<Record<ProfileKind, vscode.TestRunProfile>>,
  /** The named profiles and the presets (spec S14, criterion 7). */
  named: Pick<NamedProfiles, 'list' | 'find'>,
  editConfigurations: () => void,
): vscode.Disposable[] {
  const kinds: readonly ProfileKind[] = ['run', 'debug', 'coverage', 'mutation'];
  return [
    ...kinds.map((kind) => vscode.commands.registerCommand(`testo.runAll.${kind}`, () => runWithProfile(builtIn[kind], undefined))),
    vscode.commands.registerCommand('testo.runAll.withConfiguration', () => runWithConfiguration(named, editConfigurations, undefined)),
  ];
}
