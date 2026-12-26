import type { SidebarKey } from '../../src/form/model/sidebarFields';
import type { PresetAction, SettingsHostMessage, SettingsView, SettingsWebviewMessage } from '../../src/form/sidebarProtocol';
import { element } from '../panel/dom';
import { folderPicker, footer, redraw, rowsWithHeadings, type RowActions } from './rows';

/** The Settings view's webview side: it draws what the host posts and posts each committed edit (spec S12, 19–24; S14, 9, 10, 13, 15–24). */
export interface Settings {
  receive(message: SettingsHostMessage): void;
}

type Post = (message: SettingsWebviewMessage) => void;

export function createSettings(container: HTMLElement, post: Post): Settings {
  post({ type: 'ready' });
  return {
    receive: (message) => {
      redraw(container, page(message.view, post));
    },
  };
}

function page(view: SettingsView, post: Post): HTMLElement {
  if (view.folders.length === 0) {
    return element('div', 'empty', 'Open a folder to edit its Testo settings.');
  }
  const root = element('div', 'settings');
  if (view.folders.length > 1) {
    root.append(folderPicker(view.folders, view.folder, (uri) => {
      post({ type: 'chooseFolder', uri });
    }));
  }
  root.append(presetPicker(view, post), presetActions(view, post));
  if (view.changedOnDisk) {
    root.append(element('div', 'changed-on-disk', 'The file changed on disk.', actionButton('Reload', 'reload', false, post)));
  }
  if (view.error !== undefined) {
    root.append(element('div', 'preset-error', view.error));
  }
  // The filters and the editor switches each come under a heading (spec S14, criterion 20; S13, criterion 3).
  const actions: RowActions<SidebarKey> = {
    set: (key, value) => {
      post({ type: 'set', key, value });
    },
    browse: (key) => {
      post({ type: 'browse', key });
    },
  };
  root.append(
    ...rowsWithHeadings(view.rows, view.notes, actions),
    footer('All options…', () => {
      post({ type: 'allOptions' });
    }),
  );
  return root;
}

/** «Default», then the folder's presets, each with its relative path as tooltip (spec S14, criterion 9). */
function presetPicker(view: SettingsView, post: Post): HTMLElement {
  const picker = element('select', 'preset');
  picker.id = 'preset';
  picker.dataset['focus'] = 'preset';
  const entries = [{ name: 'Default', relativePath: '', title: 'The folder settings' }, ...view.presets.map((preset) => ({ ...preset, title: preset.relativePath }))];
  for (const entry of entries) {
    const option = element('option', '', entry.name);
    option.value = entry.relativePath;
    option.title = entry.title;
    picker.append(option);
  }
  picker.value = view.preset;
  picker.addEventListener('change', () => {
    post({ type: 'choosePreset', preset: picker.value });
  });
  const icon = element('span', 'codicon codicon-settings');
  icon.setAttribute('aria-hidden', 'true');
  const label = element('label', 'label', 'Preset');
  label.htmlFor = 'preset';
  const line = element('div', 'line preset-line', icon, label, picker);
  if (view.edited) {
    line.append(element('span', 'edited', 'Edited'));
  }
  return line;
}

/** Save while the shown preset is edited, Save As…, and Delete on a preset (spec S14, criteria 13, 15, 16). */
function presetActions(view: SettingsView, post: Post): HTMLElement {
  return element(
    'div',
    'preset-actions',
    actionButton('Save', 'save', !view.edited, post),
    actionButton('Save As…', 'saveAs', false, post),
    actionButton('Delete', 'delete', view.preset === '', post),
  );
}

function actionButton(name: string, action: PresetAction, disabled: boolean, post: Post): HTMLButtonElement {
  const button = element('button', 'action', name);
  button.type = 'button';
  button.disabled = disabled;
  button.dataset['focus'] = `action:${action}`;
  button.addEventListener('click', () => {
    post({ type: action });
  });
  return button;
}
