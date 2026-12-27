import type { EnvRow, FieldValue } from '../../src/form/model/drafts';
import type { FieldView } from '../../src/form/model/fieldView';
import type { FormView } from '../../src/form/model/formView';
import { offeredBesides, pickedValue } from '../../src/form/model/tagPick';
import { element } from '../panel/dom';

/** What a field widget reports: the field's new value, null to unset it (criterion 15). */
export type SetValue = (value: FieldValue | null) => void;

/** The names the Filter lists offer, by kind. */
type OfferedLists = FormView['names'];

/** A field: its label, its editor, the flag note under it (criterion 13) and its error (criterion 17). */
export function fieldRow(field: FieldView, names: OfferedLists, set: SetValue): HTMLElement {
  const label = element('label', 'field-label', field.label);
  const editor = editorOf(field, names, set);
  const row = element('div', `field field-${field.kind}`, label, editor, element('div', 'field-note', field.note));
  row.dataset['key'] = field.key;
  if (field.error !== undefined) {
    row.classList.add('invalid');
    row.append(element('div', 'field-error', field.error));
  }
  return row;
}

function editorOf(field: FieldView, names: OfferedLists, set: SetValue): HTMLElement {
  switch (field.kind) {
    case 'text':
      return textEditor(field, set);
    case 'boolean':
      return booleanEditor(field, set);
    case 'list':
      return withInherit(field, set, listEditor(field, names, set));
    case 'env':
      return withInherit(field, set, envEditor(field, set));
    case 'choice':
      return choiceEditor(field, set);
  }
}

/** A folder's choice offers its values; a profile's offers «inherit (<folder's value>)» first (criterion 15). */
function choiceEditor(field: FieldView, set: SetValue): HTMLElement {
  const select = element('select', 'choice');
  const values = field.options ?? [];
  const label = (value: string): string => field.optionLabels?.[value] ?? value;
  const entries: [string, string][] = values.map((value) => [value, label(value)]);
  if (field.inheritable) {
    entries.unshift(['inherit', `inherit (${typeof field.placeholder === 'string' ? label(field.placeholder) : ''})`]);
  }
  for (const [value, text] of entries) {
    const option = element('option', '', text);
    option.value = value;
    select.append(option);
  }
  select.value = typeof field.value === 'string' ? field.value : 'inherit';
  focusKey(select, field.key);
  select.addEventListener('change', () => {
    set(field.inheritable && select.value === 'inherit' ? null : select.value);
  });
  return select;
}

function textEditor(field: FieldView, set: SetValue): HTMLElement {
  const input = element('input', 'text');
  input.type = 'text';
  input.value = typeof field.value === 'string' ? field.value : '';
  if (typeof field.placeholder === 'string') {
    input.placeholder = field.placeholder;
  }
  focusKey(input, field.key);
  input.addEventListener('input', () => {
    set(input.value === '' && field.inheritable ? null : input.value);
  });
  return input;
}

/** A folder's boolean is a checkbox; a profile's offers «inherit (on|off)», «on» and «off» (criterion 15). */
function booleanEditor(field: FieldView, set: SetValue): HTMLElement {
  if (!field.inheritable) {
    const box = element('input', 'checkbox');
    box.type = 'checkbox';
    box.checked = field.value === true;
    focusKey(box, field.key);
    box.addEventListener('change', () => {
      set(box.checked);
    });
    return box;
  }
  const select = element('select', 'tristate');
  const inherit = `inherit (${field.placeholder === true ? 'on' : 'off'})`;
  for (const [value, text] of [['inherit', inherit], ['on', 'on'], ['off', 'off']] as const) {
    const option = element('option', '', text);
    option.value = value;
    select.append(option);
  }
  select.value = field.value === null ? 'inherit' : field.value === true ? 'on' : 'off';
  focusKey(select, field.key);
  select.addEventListener('change', () => {
    set(select.value === 'inherit' ? null : select.value === 'on');
  });
  return select;
}

/** A profile's list or variables with «inherit» apart from an empty value (criterion 15). */
function withInherit(field: FieldView, set: SetValue, editor: HTMLElement): HTMLElement {
  if (!field.inheritable) {
    return editor;
  }
  const box = element('input', 'inherit-box');
  box.type = 'checkbox';
  box.checked = field.value === null;
  focusKey(box, `${field.key}:inherit`);
  box.addEventListener('change', () => {
    set(box.checked ? null : field.kind === 'env' ? [] : copyOf(field.placeholder));
  });
  return element('div', 'inheritable', element('label', 'inherit', box, 'inherit'), editor);
}

function copyOf(value: FieldValue | undefined): FieldValue {
  return Array.isArray(value) ? [...(value as readonly string[])] : [];
}

/**
 * Tags with a text box: Enter adds one, any text, and a pick of a suggestion adds it at once (spec S23); Groups suggest the `#[Group]` names of the test tree (criterion 14),
 * Suite and Type the folder's suites and types (spec S20, criteria 6–8), a closed list its values.
 */
function listEditor(field: FieldView, names: OfferedLists, set: SetValue): HTMLElement {
  const unset = field.value === null;
  const items = (unset ? field.placeholder ?? [] : field.value) as readonly string[];
  const tags = items.map((item, index) => {
    const tag = element('span', 'tag', item);
    if (!unset) {
      const remove = element('button', 'codicon codicon-close');
      remove.title = `Remove ${item}`;
      remove.addEventListener('click', () => {
        set(items.filter((_, at) => at !== index));
      });
      tag.append(remove);
    }
    return tag;
  });
  const list = element('div', unset ? 'tags inherited' : 'tags', ...tags);
  if (unset) {
    return list;
  }
  const input = element('input', 'tag-input');
  input.type = 'text';
  input.placeholder = 'Type a name and press Enter';
  focusKey(input, `${field.key}:new`);
  const source = field.options === undefined ? field.offers : 'options';
  const suggested = field.options ?? (field.offers === undefined ? undefined : names[field.offers]);
  const offered = offeredBesides(suggested ?? [], items);
  if (source !== undefined && suggested !== undefined) {
    const listId = `${source}-${field.key}`;
    input.setAttribute('list', listId);
    const options = offered.map((value) => {
      const option = element('option', '');
      option.value = value;
      return option;
    });
    list.append(Object.assign(element('datalist', '', ...options), { id: listId }));
  }
  input.addEventListener('input', (event) => {
    const picked = pickedValue(event instanceof InputEvent ? event.inputType : undefined, input.value, offered);
    if (picked !== undefined) {
      set([...items, picked]);
      input.value = '';
    }
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && input.value.trim() !== '') {
      event.preventDefault();
      set([...items, input.value.trim()]);
      input.value = '';
    }
  });
  list.append(input);
  return list;
}

/** Variable rows; the inherited ones show greyed with their level and cannot be removed here (criterion 16). */
function envEditor(field: FieldView, set: SetValue): HTMLElement {
  const rows = (field.value ?? []) as readonly EnvRow[];
  const table = element('div', 'env');
  const change = (index: number, row: EnvRow | undefined): void => {
    set(row === undefined ? rows.filter((_, at) => at !== index) : rows.map((old, at) => (at === index ? row : old)));
  };
  if (field.value !== null) {
    rows.forEach((row, index) => {
      const name = element('input', 'env-name');
      name.value = row.name;
      name.placeholder = 'NAME';
      focusKey(name, `env:${String(index)}:name`);
      name.addEventListener('input', () => {
        change(index, { name: name.value, value: row.value });
      });
      const value = element('input', 'env-value');
      value.value = row.value;
      focusKey(value, `env:${String(index)}:value`);
      value.addEventListener('input', () => {
        change(index, { name: row.name, value: value.value });
      });
      const remove = element('button', 'codicon codicon-close');
      remove.title = `Remove ${row.name}`;
      remove.addEventListener('click', () => {
        change(index, undefined);
      });
      table.append(element('div', 'env-row', name, value, remove));
    });
    const add = element('button', 'add-variable', 'Add variable');
    add.addEventListener('click', () => {
      set([...rows, { name: '', value: '' }]);
    });
    table.append(add);
  }
  const own = new Set(rows.map((row) => row.name));
  for (const variable of field.inherited ?? []) {
    const overridden = field.value !== null && own.has(variable.name);
    const row = element('div', overridden ? 'env-row inherited overridden' : 'env-row inherited',
      element('span', 'env-name', variable.name), element('span', 'env-value', variable.value), element('span', 'env-level', variable.level));
    table.append(row);
  }
  return table;
}

/** Marks [input] so a redraw can give the focus and the caret back to it. */
function focusKey(input: HTMLElement, key: string): void {
  input.dataset['focus'] = key;
}
