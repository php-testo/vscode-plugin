// @vitest-environment testo-happy-dom
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createForm } from '../../../../media/form/form';
import type { FormWebviewMessage } from '../../../../src/form/protocol';
import { FormModel } from '../../../../src/form/model/formModel';
import { createSettings } from '../../../../media/settings/settings';
import { sidebarRows } from '../../../../src/form/model/sidebarFields';

// #793: in Default Dark Modern the focused Name field of the run configuration form was a white box, and Save As… and
// Delete of the Settings view had no box. The colours are VS Code 1.151.1's (`extensions/theme-defaults/themes/`),
// which VS Code hands a webview as `--vscode-*` variables; Dark Modern makes a secondary button transparent and draws
// it by `button.border`.
interface Theme {
  readonly name: string;
  readonly input: readonly [background: string, foreground: string, border: string];
  readonly button: readonly [background: string, foreground: string, border: string];
}

const THEMES: readonly Theme[] = [
  { name: 'Dark Modern', input: ['#313131', '#cccccc', '#3c3c3c'], button: ['#00000000', '#cccccc', '#ffffff1a'] },
  { name: 'Light Modern', input: ['#ffffff', '#3b3b3b', '#cecece'], button: ['#e5e5e5', '#3b3b3b', '#0000001a'] },
];

function useSheet(file: string, theme: Theme): void {
  const variables = `:root {
  --vscode-input-background: ${theme.input[0]};
  --vscode-input-foreground: ${theme.input[1]};
  --vscode-input-border: ${theme.input[2]};
  --vscode-button-secondaryBackground: ${theme.button[0]};
  --vscode-button-secondaryForeground: ${theme.button[1]};
  --vscode-button-border: ${theme.button[2]};
}
`;
  const style = document.createElement('style');
  style.textContent = variables + readFileSync(path.join(__dirname, '..', '..', '..', '..', file), 'utf8');
  document.head.replaceChildren(style);
}

describe.each(THEMES)('theme colours in $name (#793)', (theme) => {
  it('gives the Name field of the run configuration form the theme input colours, and its buttons the theme button border', () => {
    useSheet('media/form/form.css', theme);
    document.body.innerHTML = '<div id="form"></div>';
    const container = document.getElementById('form') as HTMLElement;
    const model = new FormModel({
      folders: [{ uri: 'file:///app', name: 'app', values: {}, ownEnv: {}, widerEnv: [] }],
      profiles: { user: [], workspace: [{ name: 'Arithmetic only', groups: ['arithmetic'] }] },
    });
    const posted: FormWebviewMessage[] = [];
    const form = createForm(container, (message) => posted.push(message));
    form.receive({ type: 'view', view: model.view() });

    // The folder defaults, shown first, have the variables editor with its Add variable.
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.toolbar button, button.add-variable')];
    expect(buttons.map((each) => each.textContent)).toEqual(['Add', 'Duplicate', 'Delete', 'Reload', 'Add variable']);
    for (const button of buttons) {
      const style = getComputedStyle(button);
      expect([style.borderTopStyle, style.borderTopColor, style.backgroundColor, style.color], button.textContent).toEqual(['solid', theme.button[2], theme.button[0], theme.button[1]]);
    }

    container.querySelectorAll<HTMLElement>('.entry')[1]?.click();
    for (const message of posted) {
      if (message.type === 'select') {
        model.select(message.id);
      }
    }
    form.receive({ type: 'view', view: model.view() });

    const name = container.querySelector<HTMLInputElement>('input[data-focus="name"]');
    expect(name).not.toBeNull();
    if (name !== null) {
      name.focus();
      const style = getComputedStyle(name);
      expect([style.backgroundColor, style.color, style.borderTopColor]).toEqual([...theme.input]);
    }
  });

  it('draws Save As… and Delete of the Settings view with the theme button border and secondary colours', () => {
    useSheet('media/settings/settings.css', theme);
    document.body.innerHTML = '<div id="settings"></div>';
    const container = document.getElementById('settings') as HTMLElement;
    const settings = createSettings(container, () => undefined);
    const rows = sidebarRows({ values: {}, detectedPhp: undefined, typedPhp: [], problems: {}, groups: [], suites: [], types: [] });
    settings.receive({
      type: 'view',
      view: { folders: [{ uri: 'file:///app', name: 'app' }], folder: 'file:///app', presets: [{ name: 'Unit', relativePath: '.run/Unit.run.xml' }], preset: '.run/Unit.run.xml', rows, notes: {}, edited: false, changedOnDisk: false },
    });

    const actions = [...container.querySelectorAll<HTMLButtonElement>('button.action')];
    expect(actions.map((each) => each.textContent)).toEqual(['Save', 'Save As…', 'Delete']);
    for (const action of actions) {
      const style = getComputedStyle(action);
      expect([style.borderTopStyle, style.borderTopColor, style.backgroundColor, style.color], action.textContent).toEqual(['solid', theme.button[2], theme.button[0], theme.button[1]]);
    }
  });
});
