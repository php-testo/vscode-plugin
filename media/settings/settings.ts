import { BROWSE, type SidebarRow, type SidebarSection } from '../../src/form/model/sidebarFields';
import type { PresetAction, SettingsHostMessage, SettingsView, SettingsWebviewMessage } from '../../src/form/sidebarProtocol';
import { element } from '../panel/dom';

/** The Settings view's webview side: it draws what the host posts and posts each committed edit (spec S12, 19–24; S14, 9, 10, 13, 15–24). */
export interface Settings {
  receive(message: SettingsHostMessage): void;
}

type Post = (message: SettingsWebviewMessage) => void;

/** The value a text input showed when it was drawn or last posted: a different value is an edit not yet written. */
const committed = new WeakMap<HTMLInputElement, string>();

export function createSettings(container: HTMLElement, post: Post): Settings {
  post({ type: 'ready' });
  return {
    receive: (message) => {
      const focus = focusOf(container);
      container.replaceChildren(page(message.view, post));
      if (focus !== undefined) {
        restoreFocus(container, focus);
      }
    },
  };
}

/** The control that had the keyboard focus, by its `data-focus` id, and the text typed in it but not yet posted. */
interface Focus {
  readonly id: string;
  readonly edit?: { readonly value: string; readonly start: number | null; readonly end: number | null };
}

function focusOf(container: HTMLElement): Focus | undefined {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !container.contains(active)) {
    return undefined;
  }
  const id = active.dataset['focus'];
  if (id === undefined) {
    return undefined;
  }
  // A text with an edit not yet posted stays as typed (criterion 23); a committed one shows the host's value.
  if (active instanceof HTMLInputElement && active.type === 'text' && active.value !== committed.get(active)) {
    return { id, edit: { value: active.value, start: active.selectionStart, end: active.selectionEnd } };
  }
  return { id };
}

/** Puts the focus back on the new page's control of [focus], so a redraw after the user's own edit keeps their place. */
function restoreFocus(container: HTMLElement, focus: Focus): void {
  const target = [...container.querySelectorAll<HTMLElement>('[data-focus]')].find((each) => each.dataset['focus'] === focus.id);
  if (target === undefined) {
    return;
  }
  target.focus();
  if (focus.edit !== undefined && target instanceof HTMLInputElement) {
    target.value = focus.edit.value;
    if (focus.edit.start !== null && focus.edit.end !== null) {
      target.setSelectionRange(focus.edit.start, focus.edit.end);
    }
  }
}

function page(view: SettingsView, post: Post): HTMLElement {
  if (view.folders.length === 0) {
    return element('div', 'empty', 'Open a folder to edit its Testo settings.');
  }
  const root = element('div', 'settings');
  if (view.folders.length > 1) {
    root.append(folderPicker(view, post));
  }
  root.append(presetPicker(view, post), presetActions(view, post));
  if (view.changedOnDisk) {
    root.append(element('div', 'changed-on-disk', 'The file changed on disk.', actionButton('Reload', 'reload', false, post)));
  }
  if (view.error !== undefined) {
    root.append(element('div', 'preset-error', view.error));
  }
  // The filters and the editor switches each come under a heading (spec S14, criterion 20; S13, criterion 3).
  let section: SidebarSection | undefined;
  for (const row of view.rows) {
    if (row.section !== undefined && row.section !== section) {
      section = row.section;
      root.append(element('div', 'heading', section));
      const note = view.notes[section];
      if (note !== undefined) {
        root.append(element('div', 'note', note));
      }
    }
    root.append(rowOf(row, post));
  }
  const all = element('button', 'all-options', 'All options…');
  all.type = 'button';
  all.dataset['focus'] = 'all-options';
  all.addEventListener('click', () => {
    post({ type: 'allOptions' });
  });
  root.append(element('div', 'footer', all));
  return root;
}

function folderPicker(view: SettingsView, post: Post): HTMLElement {
  const picker = element('select', 'folder');
  picker.setAttribute('aria-label', 'Workspace folder');
  picker.dataset['focus'] = 'folder';
  for (const folder of view.folders) {
    const option = element('option', '', folder.name);
    option.value = folder.uri;
    picker.append(option);
  }
  picker.value = view.folder;
  picker.addEventListener('change', () => {
    post({ type: 'chooseFolder', uri: picker.value });
  });
  return picker;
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

function rowOf(row: SidebarRow, post: Post): HTMLElement {
  const id = `field-${row.key.replace('.', '-')}`;
  const icon = element('span', `codicon codicon-${row.icon}`);
  icon.setAttribute('aria-hidden', 'true');
  const label = element('label', 'label', row.label);
  label.htmlFor = id;
  const box = element('div', `row control-${row.control}`, element('div', 'line', icon, label, controlOf(row, id, post)));
  box.dataset['key'] = row.key;
  box.title = row.hint;
  if (row.disabled === true) {
    box.classList.add('disabled');
    for (const each of box.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button')) {
      each.disabled = true;
    }
  }
  if (row.problem !== undefined) {
    box.classList.add('invalid');
    box.querySelector('input, select')?.setAttribute('aria-invalid', 'true');
    box.append(element('div', 'problem', row.problem));
  }
  return box;
}

function controlOf(row: SidebarRow, id: string, post: Post): HTMLElement {
  switch (row.control) {
    case 'checkbox':
      return checkbox(row, id, post);
    case 'choice':
    case 'php':
      return choice(row, id, post);
    case 'file': {
      const browse = element('button', 'browse codicon codicon-folder-opened');
      browse.type = 'button';
      browse.dataset['focus'] = `${row.key}:browse`;
      browse.title = 'Browse…';
      browse.setAttribute('aria-label', 'Browse…');
      browse.addEventListener('click', () => {
        post({ type: 'browse', key: 'config' });
      });
      return element('span', 'with-button', text(row, id, post), browse);
    }
    case 'list':
      return list(row, id, post);
  }
}

/** One tag per entry with a remove button, and a box that adds one on Enter (spec S14, criterion 22). */
function list(row: SidebarRow, id: string, post: Post): HTMLElement {
  const items = Array.isArray(row.value) ? (row.value as readonly string[]) : [];
  const tags = items.map((item, index) => {
    const remove = element('button', 'codicon codicon-close');
    remove.type = 'button';
    remove.title = `Remove ${item}`;
    remove.setAttribute('aria-label', `Remove ${item}`);
    remove.dataset['focus'] = `${row.key}:remove:${String(index)}`;
    remove.addEventListener('click', () => {
      post({ type: 'set', key: row.key, value: items.filter((_, at) => at !== index) });
    });
    return element('span', 'tag', item, remove);
  });
  const input = element('input', 'tag-input');
  input.type = 'text';
  input.id = id;
  input.placeholder = 'Add…';
  input.dataset['focus'] = row.key;
  committed.set(input, '');
  const box = element('span', 'tags', ...tags, input);
  if (row.choices !== undefined) {
    const listId = `${id}-names`;
    input.setAttribute('list', listId);
    const options = row.choices.map((choice) => {
      const option = element('option', '');
      option.value = choice.value;
      return option;
    });
    box.append(Object.assign(element('datalist', '', ...options), { id: listId }));
  }
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && input.value.trim() !== '') {
      event.preventDefault();
      post({ type: 'set', key: row.key, value: [...items, input.value.trim()] });
      input.value = '';
    }
  });
  return box;
}

function text(row: SidebarRow, id: string, post: Post): HTMLInputElement {
  const input = element('input', 'text');
  input.type = 'text';
  input.id = id;
  input.dataset['focus'] = row.key;
  input.value = typeof row.value === 'string' ? row.value : '';
  committed.set(input, input.value);
  const commit = (): void => {
    // A redraw removes the old input; whatever it held was carried over to the new one.
    if (input.isConnected && input.value !== committed.get(input)) {
      committed.set(input, input.value);
      post({ type: 'set', key: row.key, value: input.value });
    }
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      commit();
    }
  });
  input.addEventListener('blur', commit);
  return input;
}

function checkbox(row: SidebarRow, id: string, post: Post): HTMLInputElement {
  const input = element('input', 'check');
  input.type = 'checkbox';
  input.id = id;
  input.dataset['focus'] = row.key;
  input.checked = row.value === true;
  input.addEventListener('change', () => {
    post({ type: 'set', key: row.key, value: input.checked });
  });
  return input;
}

function choice(row: SidebarRow, id: string, post: Post): HTMLSelectElement {
  const select = element('select', 'choice');
  select.id = id;
  select.dataset['focus'] = row.key;
  for (const each of row.choices ?? []) {
    const option = element('option', '', each.label);
    option.value = each.value;
    select.append(option);
  }
  const shown = typeof row.value === 'string' ? row.value : '';
  select.value = shown;
  select.addEventListener('change', () => {
    if (select.value === BROWSE) {
      select.value = shown;
      post({ type: 'browse', key: 'php' });
    } else {
      post({ type: 'set', key: row.key, value: select.value });
    }
  });
  return select;
}
