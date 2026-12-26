import * as vscode from 'vscode';
import { nodeIdOf } from '../panel/protocol';
import type { PanelView } from '../panel/panelView';
import { configurationChoices, type ProfileKind } from '../testo/profiles';
import type { NamedProfiles } from './profiles';
import { runWithProfile } from './profileRuns';
import type { TestTree } from './testTree';

/** The entry «Run with Configuration…» shows when there is no named profile (S12 criterion 13). */
const EDIT_CONFIGURATIONS = 'Edit Run Configurations…';

/**
 * The commands of the Tests view's node menu (spec S12, criteria 11–15). Each takes the row's context, which VS Code
 * hands it, and does nothing for a node that no longer maps to an item.
 */
export function registerResultsMenu(
  panel: PanelView,
  tree: TestTree,
  builtIn: Readonly<Record<ProfileKind, vscode.TestRunProfile>>,
  /** The named profiles and the presets (spec S14, criterion 7). */
  named: Pick<NamedProfiles, 'list' | 'find'>,
  editConfigurations: () => void,
): vscode.Disposable[] {
  const itemOf = (context: unknown): vscode.TestItem | undefined => {
    const nodeId = nodeIdOf(context);
    const id = nodeId === undefined ? undefined : panel.session.itemOfNode(nodeId);
    return id === undefined ? undefined : tree.itemById(id);
  };
  const runIn = (kind: ProfileKind) => async (context: unknown): Promise<void> => {
    const item = itemOf(context);
    if (item !== undefined) {
      await runWithProfile(builtIn[kind], [item]);
    }
  };
  return [
    vscode.commands.registerCommand('testo.results.run', runIn('run')),
    vscode.commands.registerCommand('testo.results.debug', runIn('debug')),
    vscode.commands.registerCommand('testo.results.coverage', runIn('coverage')),
    vscode.commands.registerCommand('testo.results.mutation', runIn('mutation')),
    vscode.commands.registerCommand('testo.results.runWithConfiguration', async (context: unknown) => {
      const item = itemOf(context);
      if (item !== undefined) {
        await runWithConfiguration(named, editConfigurations, [item]);
      }
    }),
    vscode.commands.registerCommand('testo.results.jumpToSource', (context: unknown) => {
      const nodeId = nodeIdOf(context);
      if (nodeId !== undefined) {
        panel.session.receive({ type: 'open', nodeId });
      }
    }),
    vscode.commands.registerCommand('testo.results.showOutput', (context: unknown) => {
      const nodeId = nodeIdOf(context);
      if (nodeId !== undefined) {
        panel.session.showOutput(nodeId);
      }
    }),
  ];
}

/**
 * Asks for a named profile or preset and runs [include] (every test when undefined) with it (S12 criterion 13; S14
 * criterion 7); with none, offers to edit the run configurations.
 */
export async function runWithConfiguration(named: Pick<NamedProfiles, 'list' | 'find'>, editConfigurations: () => void, include: readonly vscode.TestItem[] | undefined): Promise<void> {
  const choices = configurationChoices(named.list);
  if (choices.length === 0) {
    const picked = await vscode.window.showQuickPick([{ label: EDIT_CONFIGURATIONS }], { title: 'Run with Configuration' });
    if (picked !== undefined) {
      editConfigurations();
    }
    return;
  }
  // A quick pick item's own `kind` is a separator flag, so the choice rides beside the label.
  const items = choices.map((choice) => ({ label: choice.label, choice }));
  const picked = await vscode.window.showQuickPick(items, { title: 'Run with Configuration' });
  const profile = picked === undefined ? undefined : named.find(picked.choice.name, picked.choice.kind);
  if (profile !== undefined) {
    await runWithProfile(profile, include);
  }
}
