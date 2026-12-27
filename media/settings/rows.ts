import { BROWSE, type FieldRow, type SidebarValue } from '../../src/form/model/sidebarFields';
import type { BrowseKey, SettingsFolder } from '../../src/form/sidebarProtocol';
import { offeredBesides, pickedValue } from '../../src/form/model/tagPick';
import { element } from '../panel/dom';

// The rows of a folder's settings, shared by the Settings view (spec S12, 19–24) and «Infection Options» (spec S17).

/** What a row posts: an edit of its key, or «Browse…» of a path. */
export interface RowActions<K extends string> {
  set(key: K, value: SidebarValue): void;
  browse(key: BrowseKey): void;
}

/** The value a text input showed when it was drawn or last posted: a different value is an edit not yet written. */
const committed = new WeakMap<HTMLInputElement, string>();

/** Puts [page] in [container] in place of what it showed, keeping the focus and a text typed but not yet posted. */
export function redraw(container: HTMLElement, page: HTMLElement): void {
  const focus = focusOf(container);
  container.replaceChildren(page);
  if (focus !== undefined) {
    restoreFocus(container, focus);
  }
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
  // A text with an edit not yet posted stays as typed (`S12:` criterion 23); a committed one shows the host's value.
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

/** The picker of the folder shown (`S12:` criterion 20). */
export function folderPicker(folders: readonly SettingsFolder[], folder: string, choose: (uri: string) => void): HTMLElement {
  const picker = element('select', 'folder');
  picker.setAttribute('aria-label', 'Workspace folder');
  picker.dataset['focus'] = 'folder';
  for (const each of folders) {
    const option = element('option', '', each.name);
    option.value = each.uri;
    picker.append(option);
  }
  picker.value = folder;
  picker.addEventListener('change', () => {
    choose(picker.value);
  });
  return picker;
}

/** [rows], each heading with its note right before the first row under it. */
export function rowsWithHeadings<K extends string>(rows: readonly FieldRow<K>[], notes: Readonly<Partial<Record<string, string>>>, actions: RowActions<K>): HTMLElement[] {
  const drawn: HTMLElement[] = [];
  let section: string | undefined;
  for (const row of rows) {
    if (row.section !== undefined && row.section !== section) {
      section = row.section;
      drawn.push(element('div', 'heading', section));
      const note = notes[section];
      if (note !== undefined) {
        drawn.push(element('div', 'note', note));
      }
    }
    drawn.push(rowOf(row, actions));
  }
  return drawn;
}

/** The link at the bottom of the page, such as «All options…». */
export function footer(name: string, click: () => void): HTMLElement {
  const link = element('button', 'all-options', name);
  link.type = 'button';
  link.dataset['focus'] = 'all-options';
  link.addEventListener('click', click);
  return element('div', 'footer', link);
}

function rowOf<K extends string>(row: FieldRow<K>, actions: RowActions<K>): HTMLElement {
  const id = `field-${row.key.replace('.', '-')}`;
  const icon = element('span', `codicon codicon-${row.icon}`);
  icon.setAttribute('aria-hidden', 'true');
  const label = element('label', 'label', row.label);
  label.htmlFor = id;
  const box = element('div', `row control-${row.control}`, element('div', 'line', icon, label, controlOf(row, id, actions)));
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

function controlOf<K extends string>(row: FieldRow<K>, id: string, actions: RowActions<K>): HTMLElement {
  switch (row.control) {
    case 'checkbox':
      return checkbox(row, id, actions);
    case 'choice':
    case 'php':
      return choice(row, id, actions);
    case 'file': {
      const browse = element('button', 'browse codicon codicon-folder-opened');
      browse.type = 'button';
      browse.dataset['focus'] = `${row.key}:browse`;
      browse.title = 'Browse…';
      browse.setAttribute('aria-label', 'Browse…');
      browse.addEventListener('click', () => {
        actions.browse('config');
      });
      return element('span', 'with-button', text(row, id, actions), browse);
    }
    case 'text':
      return text(row, id, actions);
    case 'list':
      return list(row, id, actions);
  }
}

/** One tag per entry with a remove button, and a box that adds one on Enter or on a pick of a suggestion (S14 criterion 22, S23). */
function list<K extends string>(row: FieldRow<K>, id: string, actions: RowActions<K>): HTMLElement {
  const items = Array.isArray(row.value) ? (row.value as readonly string[]) : [];
  const tags = items.map((item, index) => {
    const remove = element('button', 'codicon codicon-close');
    remove.type = 'button';
    remove.title = `Remove ${item}`;
    remove.setAttribute('aria-label', `Remove ${item}`);
    remove.dataset['focus'] = `${row.key}:remove:${String(index)}`;
    remove.addEventListener('click', () => {
      actions.set(row.key, items.filter((_, at) => at !== index));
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
  const offered = offeredBesides(row.choices?.map((choice) => choice.value) ?? [], items);
  if (row.choices !== undefined) {
    const listId = `${id}-names`;
    input.setAttribute('list', listId);
    const options = offered.map((value) => {
      const option = element('option', '');
      option.value = value;
      return option;
    });
    box.append(Object.assign(element('datalist', '', ...options), { id: listId }));
  }
  input.addEventListener('input', (event) => {
    const picked = pickedValue(event instanceof InputEvent ? event.inputType : undefined, input.value, offered);
    if (picked !== undefined) {
      actions.set(row.key, [...items, picked]);
      input.value = '';
    }
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && input.value.trim() !== '') {
      event.preventDefault();
      actions.set(row.key, [...items, input.value.trim()]);
      input.value = '';
    }
  });
  return box;
}

function text<K extends string>(row: FieldRow<K>, id: string, actions: RowActions<K>): HTMLInputElement {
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
      actions.set(row.key, input.value);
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

function checkbox<K extends string>(row: FieldRow<K>, id: string, actions: RowActions<K>): HTMLInputElement {
  const input = element('input', 'check');
  input.type = 'checkbox';
  input.id = id;
  input.dataset['focus'] = row.key;
  input.checked = row.value === true;
  input.addEventListener('change', () => {
    actions.set(row.key, input.checked);
  });
  return input;
}

function choice<K extends string>(row: FieldRow<K>, id: string, actions: RowActions<K>): HTMLSelectElement {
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
      actions.browse('php');
    } else {
      actions.set(row.key, select.value);
    }
  });
  return select;
}
