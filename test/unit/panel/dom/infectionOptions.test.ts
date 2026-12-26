// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createInfectionOptions, type InfectionOptions } from '../../../../media/settings/infectionOptions';
import type { InfectionOptionsView, InfectionOptionsWebviewMessage } from '../../../../src/form/infectionProtocol';
import { infectionOptionRows, type InfectionOptionsInput } from '../../../../src/form/model/infectionFields';

// Spec S17 criteria 2–7: the «Infection Options» webview draws what the host posts with the Settings view's rows and
// posts each committed edit.

const input: InfectionOptionsInput = { values: { 'infection.scope': 'git-lines', 'infection.gitDiffBase': 'origin/main', 'infection.withUncovered': true }, problems: {} };

const one: InfectionOptionsView = {
  folders: [{ uri: 'file:///app', name: 'app' }],
  folder: 'file:///app',
  rows: infectionOptionRows(input),
};

let container: HTMLElement;
let posted: InfectionOptionsWebviewMessage[];
let page: InfectionOptions;

function draw(view: InfectionOptionsView): void {
  page.receive({ type: 'view', view });
}

function row(key: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`.row[data-key="${key}"]`);
  if (found === null) {
    throw new Error(`no row ${key}`);
  }
  return found;
}

function control(key: string, selector: 'input'): HTMLInputElement;
function control(key: string, selector: 'select'): HTMLSelectElement;
function control(key: string, selector: 'input' | 'select'): HTMLElement {
  const found = row(key).querySelector(selector);
  if (found === null) {
    throw new Error(`no ${selector} in ${key}`);
  }
  return found;
}

beforeEach(() => {
  document.body.innerHTML = '<div id="infection-options"></div>';
  container = document.getElementById('infection-options') as HTMLElement;
  posted = [];
  page = createInfectionOptions(container, (message) => posted.push(message));
  expect(posted).toEqual([{ type: 'ready' }]);
  posted = [];
  draw(one);
});

describe('the «Infection Options» webview (S17 criteria 2–7)', () => {
  it('draws Mutate, Git base and Threads, then the flags under «Flags», each with its note as tooltip', () => {
    expect([...container.querySelectorAll('.row')].map((each) => each.querySelector('label')?.textContent)).toEqual([
      'Mutate',
      'Git base',
      'Threads',
      '--only-covering-test-cases',
      '--with-uncovered',
      '--with-timeouts',
    ]);
    const headings = [...container.querySelectorAll('.heading')];
    expect(headings.map((heading) => heading.textContent)).toEqual(['Flags']);
    expect(headings[0]?.nextElementSibling).toBe(row('infection.onlyCoveringTestCases'));
    expect(row('infection.threads').title).toBe('--threads=<n|max>; empty leaves it to infection.json5');
  });

  it('shows the folder values with IDEA\'s labels', () => {
    expect(control('infection.scope', 'select').value).toBe('git-lines');
    expect([...control('infection.scope', 'select').options].map((option) => option.textContent)).toEqual(['Files this run covers', 'Lines changed in git', 'Everything infection.json5 names']);
    expect(control('infection.gitDiffBase', 'input').value).toBe('origin/main');
    expect(control('infection.threads', 'select').value).toBe('');
    expect([...control('infection.threads', 'select').options].map((option) => option.textContent)).toEqual(['From infection.json5', 'All cores (max)', '1', '2', '4', '8']);
    expect(control('infection.withUncovered', 'input').checked).toBe(true);
    expect(control('infection.onlyCoveringTestCases', 'input').checked).toBe(false);
  });

  it('shows no folder picker for one folder, and one for two (criterion 3)', () => {
    expect(container.querySelector('select.folder')).toBeNull();
    draw({ ...one, folders: [...one.folders, { uri: 'file:///lib', name: 'lib' }] });
    const picker = container.querySelector<HTMLSelectElement>('select.folder');
    expect(picker?.value).toBe('file:///app');
    if (picker === null) {
      return;
    }
    picker.value = 'file:///lib';
    picker.dispatchEvent(new Event('change'));
    expect(posted).toEqual([{ type: 'chooseFolder', uri: 'file:///lib' }]);
  });

  it('posts a choice, a flag, and a text when it is left or Enter is pressed (criterion 4)', () => {
    const threads = control('infection.threads', 'select');
    threads.value = 'max';
    threads.dispatchEvent(new Event('change'));
    const flag = control('infection.timeoutsAsEscaped', 'input');
    flag.checked = true;
    flag.dispatchEvent(new Event('change'));
    const base = control('infection.gitDiffBase', 'input');
    base.focus();
    base.value = '';
    base.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(posted).toEqual([
      { type: 'set', key: 'infection.threads', value: 'max' },
      { type: 'set', key: 'infection.timeoutsAsEscaped', value: true },
      { type: 'set', key: 'infection.gitDiffBase', value: '' },
    ]);
  });

  it('keeps a refused value with its reason under the field (criterion 5)', () => {
    draw({ ...one, rows: infectionOptionRows({ ...input, values: { ...input.values, 'infection.threads': '4' }, problems: { 'infection.threads': { typed: 'many', reason: 'Threads is empty, max or a whole number from 1.' } } }) });
    expect(row('infection.threads').classList.contains('invalid')).toBe(true);
    expect(row('infection.threads').querySelector('.problem')?.textContent).toBe('Threads is empty, max or a whole number from 1.');
  });

  it('shows a value changed outside, except in the field being edited (criterion 6)', () => {
    const base = control('infection.gitDiffBase', 'input');
    base.focus();
    base.value = 'origin/ma';
    draw({ ...one, rows: infectionOptionRows({ ...input, values: { ...input.values, 'infection.gitDiffBase': 'outside', 'infection.scope': 'all' } }) });
    expect(control('infection.gitDiffBase', 'input').value).toBe('origin/ma');
    expect(control('infection.scope', 'select').value).toBe('all');
  });

  it('ends with «Edit Infection Options…», which posts allOptions (criterion 7)', () => {
    const link = container.querySelector<HTMLButtonElement>('.footer button');
    expect(link?.textContent).toBe('Edit Infection Options…');
    link?.click();
    expect(posted).toEqual([{ type: 'allOptions' }]);
  });

  it('asks for a folder while the workspace has none', () => {
    draw({ folders: [], folder: '', rows: [] });
    expect(container.textContent).toBe('Open a folder to edit its Infection options.');
  });
});

describe('while a preset is active (S17 criterion 8)', () => {
  const note = 'Preset «Nightly» is active: its Infection options apply. Edit them in Settings.';
  const preset: InfectionOptionsView = {
    ...one,
    note,
    rows: infectionOptionRows({
      ...input,
      preset: {
        name: 'Nightly',
        infection: { scope: 'all', gitDiffBase: '', threads: 'max', onlyCoveringTestCases: false, withUncovered: false, timeoutsAsEscaped: true, mutators: '', staticAnalysisTool: '', options: [] },
      },
    }),
  };

  it('draws the note above the rows and every control disabled, with the preset\'s values', () => {
    draw(preset);
    const first = container.querySelector('.note');
    expect(first?.textContent).toBe(note);
    expect(first?.compareDocumentPosition(row('infection.scope')) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(control('infection.scope', 'select').value).toBe('all');
    expect(control('infection.threads', 'select').value).toBe('max');
    expect(control('infection.timeoutsAsEscaped', 'input').checked).toBe(true);
    expect([...container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.row input, .row select')].every((each) => each.disabled)).toBe(true);
  });

  it('keeps «Edit Infection Options…», which posts allOptions', () => {
    draw(preset);
    container.querySelector<HTMLButtonElement>('.all-options')?.click();
    expect(posted).toEqual([{ type: 'allOptions' }]);
  });

  it('draws no note on «Default»', () => {
    expect(container.querySelector('.note')).toBeNull();
  });
});
