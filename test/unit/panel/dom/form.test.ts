// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createForm, type Form } from '../../../../media/form/form';
import type { SettingsSnapshot } from '../../../../src/form/model/drafts';
import { FormModel } from '../../../../src/form/model/formModel';
import type { FormWebviewMessage } from '../../../../src/form/protocol';

const snapshot: SettingsSnapshot = {
  folders: [
    {
      uri: 'file:///app',
      name: 'app',
      values: { php: 'php', executable: 'vendor/bin/testo', runnerOptions: ['-q'], 'reports.html': true, 'reports.junit': false, 'coverage.engine': 'pcov', 'coverage.formats': ['cobertura'] },
      ownEnv: {},
      widerEnv: [{ name: 'SHARED', value: 'user', level: 'User' }],
    },
  ],
  profiles: { user: [], workspace: [{ name: 'Db', groups: ['db'], kinds: ['debug'] }] },
};

let container: HTMLElement;
let posted: FormWebviewMessage[];
let form: Form;
let model: FormModel;

/** Draws the model as the host would post it. */
function draw(): void {
  form.receive({ type: 'view', view: model.view() });
}

/** Applies what the webview posted to the model, as the host does, and draws again. */
function settle(): void {
  for (const message of posted.splice(0)) {
    switch (message.type) {
      case 'select':
        model.select(message.id);
        break;
      case 'setField':
        model.setField(message.id, message.key, message.value);
        break;
      case 'setName':
        model.setName(message.id, message.name);
        break;
      default:
        break;
    }
  }
  draw();
}

const field = (key: string): HTMLElement => {
  const found = container.querySelector<HTMLElement>(`.field[data-key="${key}"]`);
  if (found === null) {
    throw new Error(`no field ${key}`);
  }
  return found;
};

function selectDb(): void {
  container.querySelectorAll<HTMLElement>('.entry')[1]?.click();
  settle();
}

beforeEach(() => {
  document.body.innerHTML = '<div id="form"></div>';
  container = document.getElementById('form') as HTMLElement;
  posted = [];
  model = new FormModel(snapshot);
  model.setGroups(['db', 'slow']);
  model.setFolderNames({ 'file:///app': { suites: ['Unit', 'Feature'], types: ['rector-fixture'] } });
  form = createForm(container, (message) => posted.push(message));
  expect(posted).toEqual([{ type: 'ready' }]);
  posted = [];
  draw();
});

describe('the form webview (S11 criteria 12-15, 17, 19)', () => {
  it('lists the folder defaults and the profiles, and shows the sections in order, Filter for both (S20 Q2)', () => {
    expect([...container.querySelectorAll('.entry')].map((entry) => entry.textContent)).toEqual(['appFolder defaults', 'DbWorkspace']);
    expect([...container.querySelectorAll('h2')].map((heading) => heading.textContent)).toEqual(['Test runner', 'Command line', 'Filter', 'Reports', 'Coverage', 'Mutation']);
    selectDb();
    expect([...container.querySelectorAll('h2')].map((heading) => heading.textContent)).toEqual(['Test runner', 'Command line', 'Filter', 'Reports', 'Coverage', 'Mutation']);
    expect(container.querySelector<HTMLInputElement>('.header input.text')?.value).toBe('Db');
  });

  it('shows the flag note under a field', () => {
    selectDb();
    expect(field('excludeGroups').querySelector('.field-note')?.textContent).toBe('One --group=!<name> per tag: the CLI reads the ! prefix as an exclusion');
  });

  it("shows an unset text greyed with the folder's value, and posts an edit", () => {
    selectDb();
    const input = field('php').querySelector<HTMLInputElement>('input');
    expect(input?.value).toBe('');
    expect(input?.placeholder).toBe('php');
    if (input === null) {
      throw new Error('no input');
    }
    input.value = '/opt/php';
    input.dispatchEvent(new Event('input'));
    expect(posted.at(-1)).toMatchObject({ type: 'setField', key: 'php', value: '/opt/php' });
    input.value = '';
    input.dispatchEvent(new Event('input'));
    expect(posted.at(-1)).toMatchObject({ type: 'setField', key: 'php', value: null });
  });

  it('offers inherit (on), on and off for a profile boolean', () => {
    selectDb();
    const select = field('reports.html').querySelector('select');
    expect([...(select?.options ?? [])].map((option) => option.textContent)).toEqual(['inherit (on)', 'on', 'off']);
    expect(select?.value).toBe('inherit');
  });

  it("offers a choice key's values to the folder, and inherit (<folder's value>) first to a profile, the engines by name (S16 criterion 1)", () => {
    const folderSelect = field('coverage.engine').querySelector('select');
    expect([...(folderSelect?.options ?? [])].map((option) => option.textContent)).toEqual(['Xdebug', 'PCOV', 'Turbocov', 'None']);
    expect([...(folderSelect?.options ?? [])].map((option) => option.value)).toEqual(['xdebug', 'pcov', 'turbocov', 'none']);
    expect(folderSelect?.value).toBe('pcov');
    selectDb();
    const select = field('coverage.engine').querySelector('select');
    expect([...(select?.options ?? [])].map((option) => option.textContent)).toEqual(['inherit (PCOV)', 'Xdebug', 'PCOV', 'Turbocov', 'None']);
    expect(select?.value).toBe('inherit');
    if (select === null) {
      throw new Error('no select');
    }
    select.value = 'none';
    select.dispatchEvent(new Event('change'));
    expect(posted.at(-1)).toMatchObject({ type: 'setField', key: 'coverage.engine', value: 'none' });
    select.value = 'inherit';
    select.dispatchEvent(new Event('change'));
    expect(posted.at(-1)).toMatchObject({ type: 'setField', key: 'coverage.engine', value: null });
  });

  it('offers the values a closed list takes, less the field\'s own tags (S23 criterion 4)', () => {
    expect([...field('coverage.formats').querySelectorAll('.tag')].map((tag) => tag.textContent)).toEqual(['cobertura']);
    expect([...container.querySelectorAll('#options-coverage\\.formats option')].map((option) => (option as HTMLOptionElement).value))
      .toEqual(['clover', 'coverage-xml']);
  });

  it('adds a group tag on Enter in the folder defaults, written to the folder (S20 Q2)', () => {
    const input = field('groups').querySelector<HTMLInputElement>('.tag-input');
    if (input === null) {
      throw new Error('no input');
    }
    input.value = 'slow';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    settle();
    expect([...field('groups').querySelectorAll('.tag')].map((tag) => tag.textContent)).toEqual(['slow']);
    expect(model.writes().folders).toEqual([{ uri: 'file:///app', key: 'filter.groups', value: ['slow'] }]);
  });

  it('offers the folder suites on Suite and the Testo types on Type, and posts a typed «!bench» and a value outside them (S20 criteria 6-8)', () => {
    const offered = (key: string): string[] => [...container.querySelectorAll(`#${key}-${key} option`)].map((option) => (option as HTMLOptionElement).value);
    for (const show of [() => undefined, selectDb]) {
      show();
      expect(offered('suites')).toEqual(['Unit', 'Feature']);
      expect(offered('types')).toEqual(['test', 'inline', 'bench', 'rector-fixture']);
    }
    const type = field('types').querySelector<HTMLInputElement>('.tag-input');
    if (type === null) {
      throw new Error('no input');
    }
    type.value = '!bench';
    type.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    settle();
    const suite = field('suites').querySelector<HTMLInputElement>('.tag-input');
    if (suite === null) {
      throw new Error('no input');
    }
    suite.value = 'Api, v2';
    suite.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    settle();
    expect([...field('types').querySelectorAll('.tag')].map((tag) => tag.textContent)).toEqual(['!bench']);
    expect([...field('suites').querySelectorAll('.tag')].map((tag) => tag.textContent)).toEqual(['Api, v2']);
    expect(model.writes().profiles.workspace?.[0]).toMatchObject({ name: 'Db', types: ['!bench'], suites: ['Api, v2'] });
  });

  it('adds an offered value picked from the suggestions at once in Suite, Group and Reports, and clears the box (S23 criterion 2)', () => {
    const pick = (key: string, value: string): HTMLInputElement => {
      const input = field(key).querySelector<HTMLInputElement>('.tag-input');
      if (input === null) {
        throw new Error(`no input in ${key}`);
      }
      input.value = value;
      input.dispatchEvent(new InputEvent('input', { inputType: 'insertReplacementText' }));
      return input;
    };
    const picked = [pick('suites', 'Feature'), pick('groups', 'slow'), pick('coverage.formats', 'clover')];
    expect(picked.map((input) => input.value)).toEqual(['', '', '']);
    settle();

    const tagsOf = (key: string): string[] => [...field(key).querySelectorAll('.tag')].map((tag) => tag.textContent);
    expect([tagsOf('suites'), tagsOf('groups'), tagsOf('coverage.formats')]).toEqual([['Feature'], ['slow'], ['cobertura', 'clover']]);
  });

  it('adds nothing while the user types, even an offered name, until Enter (S23 criterion 3)', () => {
    const input = field('suites').querySelector<HTMLInputElement>('.tag-input');
    if (input === null) {
      throw new Error('no input');
    }
    input.value = 'Unit';
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
    expect(posted).toEqual([]);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    settle();
    expect([...field('suites').querySelectorAll('.tag')].map((tag) => tag.textContent)).toEqual(['Unit']);
  });

  it('adds a group tag on Enter and offers the tree groups less the profile\'s own (S23 criterion 4)', () => {
    selectDb();
    const input = field('groups').querySelector<HTMLInputElement>('.tag-input');
    expect([...container.querySelectorAll('#groups-groups option')].map((option) => (option as HTMLOptionElement).value)).toEqual(['slow']);
    if (input === null) {
      throw new Error('no input');
    }
    input.value = 'slow';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    settle();
    expect([...field('groups').querySelectorAll('.tag')].map((tag) => tag.textContent)).toEqual(['db', 'slow']);
  });

  it('keeps a tag typed but not entered across a redraw (review point 9)', () => {
    selectDb();
    const input = field('groups').querySelector<HTMLInputElement>('.tag-input');
    if (input === null) {
      throw new Error('no input');
    }
    input.value = 'sl';
    draw();
    expect(field('groups').querySelector<HTMLInputElement>('.tag-input')?.value).toBe('sl');
    container.querySelectorAll<HTMLElement>('.entry')[0]?.click();
    settle();
    selectDb();
    expect(field('groups').querySelector<HTMLInputElement>('.tag-input')?.value).toBe('');
  });

  it('skips a redraw while an input method composes; the reply to the committed text draws next (review point 9)', () => {
    selectDb();
    const input = field('executable').querySelector<HTMLInputElement>('input');
    if (input === null) {
      throw new Error('no input');
    }
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    model.setField(model.view().selected, 'php', 'php9');
    draw();
    expect(field('executable').querySelector('input')).toBe(input);
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(field('executable').querySelector('input')).toBe(input);
    draw();
    expect(field('php').querySelector<HTMLInputElement>('input')?.value).toBe('php9');
  });

  it('asks for the view again when a composition that dropped one ends; not after one that dropped none (review rev 11 of #555)', () => {
    selectDb();
    const input = field('executable').querySelector<HTMLInputElement>('input');
    if (input === null) {
      throw new Error('no input');
    }
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(posted).toEqual([]);

    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    draw();
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(posted).toEqual([{ type: 'ready' }]);
  });

  // Review of 98955ad, finding 1: a new tab draws the view that reveals Mutation, then the reply to its own `ready`.
  it('keeps the revealed section in view across the next redraws of the entry; another entry starts at the top', () => {
    const details = (): HTMLElement | null => container.querySelector<HTMLElement>('.details');
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      const scroller = this.closest<HTMLElement>('.details');
      if (scroller !== null) {
        scroller.scrollTop = 500;
      }
    });
    try {
      form.receive({ type: 'view', view: model.view(), reveal: 'Mutation' });
      draw();
      draw();
    } finally {
      spy.mockRestore();
    }
    expect(details()?.scrollTop).toBe(500);

    selectDb();
    expect(details()?.scrollTop).toBe(0);
  });

  it('scrolls to a section revealed by a view dropped during a composition at the next draw (review of 98955ad, 4)', () => {
    const scrolled: string[] = [];
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this.querySelector('h2')?.textContent ?? this.tagName);
    });
    try {
      const input = field('executable').querySelector<HTMLInputElement>('input');
      input?.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      form.receive({ type: 'view', view: model.view(), reveal: 'Mutation' });
      expect(scrolled).toEqual([]);
      input?.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      draw();
      draw();
    } finally {
      spy.mockRestore();
    }
    expect(scrolled).toEqual(['Mutation']);
  });

  it('scrolls to the section a view reveals, and only for that view (criterion 23)', () => {
    const scrolled: string[] = [];
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      scrolled.push(this.querySelector('h2')?.textContent ?? this.tagName);
    });
    try {
      form.receive({ type: 'view', view: model.view(), reveal: 'Mutation' });
      draw();
    } finally {
      spy.mockRestore();
    }
    expect(scrolled).toEqual(['Mutation']);
  });

  it('adds no tag on the Enter that confirms an input method candidate (review 50849e4, 2)', () => {
    selectDb();
    const input = field('groups').querySelector<HTMLInputElement>('.tag-input');
    if (input === null) {
      throw new Error('no input');
    }
    input.value = 'sl';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }));
    expect(posted).toEqual([]);
    expect(input.value).toBe('sl');
  });

  it('keeps the focus and the caret in a text field across a redraw', () => {
    selectDb();
    const input = field('executable').querySelector<HTMLInputElement>('input');
    input?.focus();
    if (input === null) {
      throw new Error('no input');
    }
    input.value = 'bin/t';
    input.setSelectionRange(5, 5);
    input.dispatchEvent(new Event('input'));
    settle();
    const again = field('executable').querySelector<HTMLInputElement>('input');
    expect(document.activeElement).toBe(again);
    expect(again?.selectionStart).toBe(5);
  });

  it('marks an invalid name and disables Save and Run; names why Run is disabled', () => {
    selectDb();
    expect(container.querySelector('.run-disabled')?.textContent).toBe('Db has no Run kind.');
    const name = container.querySelector<HTMLInputElement>('.header input.text');
    if (name === null) {
      throw new Error('no name');
    }
    name.value = '';
    name.dispatchEvent(new Event('input'));
    settle();
    expect(container.querySelector('.header .field-error')?.textContent).toBe('A profile needs a name.');
    expect(container.querySelector<HTMLButtonElement>('.button-save')?.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('.button-run')?.disabled).toBe(true);
  });

  it("shows a folder's wider variables marked with their level", () => {
    expect([...field('env').querySelectorAll('.env-row.inherited')].map((row) => row.textContent)).toEqual(['SHAREDuserUser']);
  });
});
