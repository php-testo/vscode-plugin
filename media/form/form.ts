import type { FormView } from '../../src/form/model/formModel';
import type { FormHostMessage, FormWebviewMessage } from '../../src/form/protocol';
import type { FormSection } from '../../src/form/model/fields';
import { PROFILE_KINDS } from '../../src/testo/profiles';
import { element } from '../panel/dom';
import { fieldRow } from './fields';

/** The form's webview side: it draws what the host posts and posts every edit back (criterion 22). */
export interface Form {
  receive(message: FormHostMessage): void;
}

export function createForm(container: HTMLElement, post: (message: FormWebviewMessage) => void): Form {
  let composing = false;
  let shown: string | undefined;
  /** A section to scroll to that a view dropped during a composition revealed (criterion 23). */
  let pendingReveal: FormSection | undefined;
  const draw = (message: FormHostMessage): void => {
    const same = message.view.selected === shown;
    const focus = focused(container);
    const typed = same ? typedTags(container) : new Map<string, string>();
    // A redraw builds a new scroll container: the entry shown again keeps its place, a new one starts at the top.
    const scrollTop = same ? container.querySelector('.details')?.scrollTop : undefined;
    shown = message.view.selected;
    container.replaceChildren(page(message.view, post));
    restore(container, focus);
    restoreTags(container, typed);
    const details = container.querySelector('.details');
    if (scrollTop !== undefined && details !== null) {
      details.scrollTop = scrollTop;
    }
    const reveal = message.reveal ?? pendingReveal;
    pendingReveal = undefined;
    if (reveal !== undefined) {
      container.querySelector(`section[data-section="${reveal}"]`)?.scrollIntoView({ block: 'start' });
    }
  };
  // A redraw replaces the input an input method composes in, which ends the composition: no view is drawn during one.
  // A view dropped then may hold a change no edit of the composition will answer (a setting changed outside, or the
  // composition cancelled), so its end asks for the view again; the host answers after the committed text's edit.
  let dropped = false;
  container.addEventListener('compositionstart', () => {
    composing = true;
  });
  container.addEventListener('compositionend', () => {
    composing = false;
    if (dropped) {
      dropped = false;
      post({ type: 'ready' });
    }
  });
  post({ type: 'ready' });
  return {
    receive: (message) => {
      if (composing) {
        dropped = true;
        pendingReveal = message.reveal ?? pendingReveal;
      } else {
        draw(message);
      }
    },
  };
}

/** The text typed but not entered in each tag box of the shown entry, by its focus key: the model does not hold it. */
function typedTags(container: HTMLElement): Map<string, string> {
  const typed = new Map<string, string>();
  for (const input of container.querySelectorAll<HTMLInputElement>('input.tag-input')) {
    const key = input.dataset['focus'];
    if (key !== undefined && input.value !== '') {
      typed.set(key, input.value);
    }
  }
  return typed;
}

function restoreTags(container: HTMLElement, typed: ReadonlyMap<string, string>): void {
  for (const input of container.querySelectorAll<HTMLInputElement>('input.tag-input')) {
    const value = input.dataset['focus'] === undefined ? undefined : typed.get(input.dataset['focus']);
    if (value !== undefined) {
      input.value = value;
    }
  }
}

function page(view: FormView, post: (message: FormWebviewMessage) => void): HTMLElement {
  return element('div', 'form', entryList(view, post), details(view, post));
}

/** The left list: «Folder defaults» per folder and each named profile with its source (criterion 12). */
function entryList(view: FormView, post: (message: FormWebviewMessage) => void): HTMLElement {
  const toolbar = element(
    'div',
    'toolbar',
    button('add', 'Add', 'codicon-add', () => {
      post({ type: 'add' });
    }),
    button('duplicate', 'Duplicate', 'codicon-copy', () => {
      post({ type: 'duplicate' });
    }),
    button('remove', 'Delete', 'codicon-trash', () => {
      post({ type: 'remove' });
    }, !view.selected.startsWith('profile:')),
    button('reload', 'Reload', 'codicon-refresh', () => {
      post({ type: 'reload' });
    }),
  );
  const items = view.entries.map((entry) => {
    const item = element('li', entry.id === view.selected ? 'entry selected' : 'entry', element('span', 'entry-label', entry.label), element('span', 'entry-detail', entry.detail));
    item.dataset['id'] = entry.id;
    item.tabIndex = 0;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(entry.id === view.selected));
    if (entry.invalid) {
      item.classList.add('invalid');
    }
    item.addEventListener('click', () => {
      post({ type: 'select', id: entry.id });
    });
    return item;
  });
  const list = element('ul', 'entries', ...items);
  list.setAttribute('role', 'listbox');
  return element('div', 'side', toolbar, list);
}

function details(view: FormView, post: (message: FormWebviewMessage) => void): HTMLElement {
  const id = view.selected;
  const parts: HTMLElement[] = [];
  if (view.outsideChange) {
    parts.push(banner('Settings changed outside the form', 'Reload', () => {
      post({ type: 'reload' });
    }));
  }
  if (view.saveError !== undefined) {
    parts.push(element('div', 'banner error', view.saveError));
  }
  if (view.header !== undefined) {
    parts.push(header(view, post));
  }
  for (const section of view.sections) {
    const fields = section.fields.map((field) =>
      fieldRow(field, view.names, (value) => {
        post({ type: 'setField', id, key: field.key, value });
      }),
    );
    const shown = element('section', 'section', element('h2', '', section.title), ...fields);
    shown.dataset['section'] = section.title;
    parts.push(shown);
  }
  parts.push(footer(view, post));
  return element('div', 'details', ...parts);
}

/** Name, Kinds and, in a multi-root workspace, the folder whose values the unset fields show (criterion 12). */
function header(view: FormView, post: (message: FormWebviewMessage) => void): HTMLElement {
  const shown = view.header;
  const id = view.selected;
  const rows: HTMLElement[] = [];
  if (shown === undefined) {
    return element('div', 'header');
  }
  const name = element('input', 'text');
  // The style sheet gives the theme input colours by type: without it the field is the browser's white box (#793).
  name.type = 'text';
  name.value = shown.name;
  name.dataset['focus'] = 'name';
  name.addEventListener('input', () => {
    post({ type: 'setName', id, name: name.value });
  });
  rows.push(headerRow('Name', name, shown.nameError));
  const kinds = PROFILE_KINDS.map((kind) => {
    const box = element('input', '');
    box.type = 'checkbox';
    box.checked = shown.kinds.includes(kind);
    box.dataset['focus'] = `kind:${kind}`;
    box.addEventListener('change', () => {
      post({ type: 'setKinds', id, kinds: PROFILE_KINDS.filter((each) => (each === kind ? box.checked : shown.kinds.includes(each))) });
    });
    return element('label', 'kind', box, kind);
  });
  rows.push(headerRow('Kinds', element('div', 'kinds', ...kinds), shown.kindsError));
  if (shown.folders !== undefined) {
    const select = element('select', 'folder');
    for (const folder of shown.folders) {
      const option = element('option', '', folder.name);
      option.value = folder.uri;
      select.append(option);
    }
    select.value = shown.folder ?? '';
    select.dataset['focus'] = 'folder';
    select.addEventListener('change', () => {
      post({ type: 'chooseFolder', uri: select.value });
    });
    rows.push(headerRow('Show values of', select, undefined));
  }
  return element('div', 'header', ...rows);
}

function headerRow(label: string, editor: HTMLElement, error: string | undefined): HTMLElement {
  const row = element('div', 'field', element('label', 'field-label', label), editor);
  if (error !== undefined) {
    row.classList.add('invalid');
    row.append(element('div', 'field-error', error));
  }
  return row;
}

/** Save and Run, disabled while a field is invalid; Run also for a profile without the Run kind (criteria 17, 19). */
function footer(view: FormView, post: (message: FormWebviewMessage) => void): HTMLElement {
  const save = button('save', 'Save', 'codicon-save', () => {
    post({ type: 'save' });
  }, !view.canSave || !view.dirty);
  const run = button('run', 'Run', 'codicon-play', () => {
    post({ type: 'run' });
  }, view.runDisabled !== undefined);
  const parts: HTMLElement[] = [save, run];
  if (view.runDisabled !== undefined) {
    run.title = view.runDisabled;
    parts.push(element('span', 'run-disabled', view.runDisabled));
  }
  return element('div', 'footer', ...parts);
}

function banner(text: string, action: string, act: () => void): HTMLElement {
  const press = element('button', 'banner-action', action);
  press.addEventListener('click', act);
  return element('div', 'banner', element('span', '', text), press);
}

function button(name: string, text: string, icon: string, act: () => void, disabled = false): HTMLButtonElement {
  const pressed = element('button', `button button-${name}`, element('span', `codicon ${icon}`), text);
  pressed.disabled = disabled;
  pressed.addEventListener('click', act);
  return pressed;
}

/** The element with the focus and its caret, by the key it carries. */
function focused(container: HTMLElement): { key: string; start: number | null; end: number | null } | undefined {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !container.contains(active) || active.dataset['focus'] === undefined) {
    return undefined;
  }
  const input = active instanceof HTMLInputElement ? active : undefined;
  return { key: active.dataset['focus'], start: input?.selectionStart ?? null, end: input?.selectionEnd ?? null };
}

/** Gives the focus and the caret back after a redraw, so typing goes on. */
function restore(container: HTMLElement, focus: ReturnType<typeof focused>): void {
  if (focus === undefined) {
    return;
  }
  const again = [...container.querySelectorAll<HTMLElement>('[data-focus]')].find((candidate) => candidate.dataset['focus'] === focus.key);
  again?.focus();
  if (again instanceof HTMLInputElement && again.type === 'text' && focus.start !== null) {
    again.setSelectionRange(focus.start, focus.end);
  }
}
