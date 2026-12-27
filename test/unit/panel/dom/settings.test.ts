// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createSettings, type Settings } from '../../../../media/settings/settings';
import { FILTER_NOTE, sidebarNotes, sidebarRows, type SidebarInput } from '../../../../src/form/model/sidebarFields';
import type { SettingsView, SettingsWebviewMessage } from '../../../../src/form/sidebarProtocol';

// S12 criteria 19–24, S14 criteria 9, 10, 13, 15–24: the Settings view's webview draws what the host posts and posts each
// committed edit.

const input: SidebarInput = {
  values: { php: '', config: 'testo.php', 'coverage.engine': 'xdebug', 'coverage.level': 'auto', 'codeLens.run': true },
  detectedPhp: '/usr/bin/php',
  typedPhp: ['/opt/php/bin/php'],
  problems: {},
  groups: ['slow', 'db, write'],
  suites: ['Unit', 'Feature'],
  types: ['rector-fixture'],
};

const one: SettingsView = {
  folders: [{ uri: 'file:///app', name: 'app' }],
  folder: 'file:///app',
  presets: [],
  preset: '',
  rows: sidebarRows(input),
  notes: sidebarNotes(input.preset),
  edited: false,
  changedOnDisk: false,
};

const presetInput: SidebarInput = {
  ...input,
  values: { ...input.values, config: 'tests/testo.php', 'coverage.engine': 'pcov', types: ['test'], groups: ['db, write'] },
  preset: { interpreterName: 'PHP 8.4', interpreterPath: undefined },
};

const withPreset: SettingsView = {
  ...one,
  presets: [
    { name: 'All', relativePath: 'all.run.xml' },
    { name: 'Unit', relativePath: '.run/Unit.run.xml' },
  ],
  preset: '.run/Unit.run.xml',
  rows: sidebarRows(presetInput),
  notes: sidebarNotes(presetInput.preset),
};

let container: HTMLElement;
let posted: SettingsWebviewMessage[];
let settings: Settings;

function draw(view: SettingsView): void {
  settings.receive({ type: 'view', view });
}

function row(key: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`.row[data-key="${key}"]`);
  if (found === null) {
    throw new Error(`no row ${key}`);
  }
  return found;
}

/** The values of the datalist a list row offers. */
function options(key: string): string[] {
  const id = control(key, 'input').getAttribute('list');
  return [...(id === null ? [] : container.querySelectorAll(`datalist[id="${id}"] option`))].map((option) => (option as HTMLOptionElement).value);
}

function control(key: string, selector: 'input'): HTMLInputElement;
function control(key: string, selector: 'select'): HTMLSelectElement;
function control(key: string, selector: 'button'): HTMLButtonElement;
function control(key: string, selector: 'input' | 'select' | 'button'): HTMLElement {
  const found = row(key).querySelector(selector);
  if (found === null) {
    throw new Error(`no ${selector} in ${key}`);
  }
  return found;
}

function presetPicker(): HTMLSelectElement {
  const found = container.querySelector<HTMLSelectElement>('select.preset');
  if (found === null) {
    throw new Error('no preset picker');
  }
  return found;
}

function tags(key: string): string[] {
  return [...row(key).querySelectorAll('.tag')].map((tag) => tag.firstChild?.textContent ?? '');
}

beforeEach(() => {
  document.body.innerHTML = '<div id="settings"></div>';
  container = document.getElementById('settings') as HTMLElement;
  posted = [];
  settings = createSettings(container, (message) => posted.push(message));
  expect(posted).toEqual([{ type: 'ready' }]);
  posted = [];
  draw(one);
});

describe('the Settings view webview (S12 criteria 19–24, S14 criterion 20)', () => {
  it('draws one row per field, with its codicon, label and the flag hint as tooltip', () => {
    expect([...container.querySelectorAll('.row')].map((each) => each.querySelector('label')?.textContent)).toEqual([
      'PHP interpreter',
      'Configuration file',
      'Coverage engine',
      'Coverage level',
      'Types',
      'Suites',
      'Groups',
      'Exclude groups',
      'Run lenses',
      'Show history lens',
      'Covering tests lens',
      'Test file badge',
    ]);
    expect(row('config').querySelector('.codicon-gear')).not.toBeNull();
    expect(row('config').title).toBe(one.rows.find((each) => each.key === 'config')?.hint);
  });

  it('heads the filters «Filter» and the editor switches «Editor», each right before its first row (S13 criterion 3)', () => {
    const headings = [...container.querySelectorAll('.heading')];
    expect(headings.map((heading) => heading.textContent)).toEqual(['Filter', 'Editor']);
    expect(headings[1]?.nextElementSibling).toBe(row('codeLens.run'));
  });

  it('shows the folder values in their controls', () => {
    expect(control('php', 'select').value).toBe('');
    expect([...control('php', 'select').options].map((option) => option.textContent)).toEqual(['Detected: /usr/bin/php', '/opt/php/bin/php', 'Browse…']);
    expect(control('config', 'input').value).toBe('testo.php');
    expect(control('coverage.engine', 'select').value).toBe('xdebug');
    expect([...control('coverage.level', 'select').options].map((option) => option.textContent)).toEqual(['Auto', 'Line', 'Branch', 'Path']);
    expect(control('codeLens.run', 'input').checked).toBe(true);
    expect(control('codeLens.history', 'input').checked).toBe(false);
  });

  it('posts a text edit when the field is left or Enter is pressed, and only when it changed', () => {
    const config = control('config', 'input');
    config.focus();
    config.dispatchEvent(new Event('blur'));
    expect(posted).toEqual([]);
    config.value = 'tests/testo.php';
    config.dispatchEvent(new Event('input'));
    expect(posted).toEqual([]);
    config.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(posted).toEqual([{ type: 'set', key: 'config', value: 'tests/testo.php' }]);
    config.dispatchEvent(new Event('blur'));
    expect(posted).toHaveLength(1);
  });

  it('posts a choice, a checkbox and a PHP path at once', () => {
    const level = control('coverage.level', 'select');
    level.value = 'branch';
    level.dispatchEvent(new Event('change'));
    const history = control('codeLens.history', 'input');
    history.checked = true;
    history.dispatchEvent(new Event('change'));
    const php = control('php', 'select');
    php.value = '/opt/php/bin/php';
    php.dispatchEvent(new Event('change'));
    expect(posted).toEqual([
      { type: 'set', key: 'coverage.level', value: 'branch' },
      { type: 'set', key: 'codeLens.history', value: true },
      { type: 'set', key: 'php', value: '/opt/php/bin/php' },
    ]);
  });

  it('asks for a file on Browse… and keeps the PHP shown until the host answers', () => {
    const php = control('php', 'select');
    php.selectedIndex = php.options.length - 1;
    php.dispatchEvent(new Event('change'));
    expect(posted).toEqual([{ type: 'browse', key: 'php' }]);
    expect(php.value).toBe('');
    control('config', 'button').click();
    expect(posted.at(-1)).toEqual({ type: 'browse', key: 'config' });
  });

  it('shows the reason of a refused edit under the field, with the typed value kept (S12 criterion 22)', () => {
    draw({ ...one, rows: sidebarRows({ ...input, problems: { config: { typed: 'missing.php', reason: 'No folder is open.' } } }) });
    expect(control('config', 'input').value).toBe('missing.php');
    expect(row('config').querySelector('.problem')?.textContent).toBe('No folder is open.');
    expect(container.querySelectorAll('.problem')).toHaveLength(1);
  });

  it('shows a value changed outside, except in the field being edited (S12 criterion 23)', () => {
    const config = control('config', 'input');
    config.focus();
    config.value = 'typing';
    config.dispatchEvent(new Event('input'));
    draw({ ...one, rows: sidebarRows({ ...input, values: { ...input.values, config: 'outside', 'coverage.engine': 'pcov' } }) });
    expect(control('config', 'input').value).toBe('typing');
    expect(control('coverage.engine', 'select').value).toBe('pcov');
    expect(document.activeElement).toBe(control('config', 'input'));
  });

  it('keeps the focus on the control in use across a redraw, with the new value shown (S12 criteria 19, 21)', () => {
    const redraw = (): void => {
      draw({ ...one, rows: sidebarRows({ ...input, values: { ...input.values, config: 'bin/testo.php' } }) });
    };
    control('config', 'input').focus();
    redraw();
    expect(document.activeElement).toBe(control('config', 'input'));
    expect(control('config', 'input').value).toBe('bin/testo.php');
    control('codeLens.history', 'input').focus();
    redraw();
    expect(document.activeElement).toBe(control('codeLens.history', 'input'));
    control('coverage.engine', 'select').focus();
    redraw();
    expect(document.activeElement).toBe(control('coverage.engine', 'select'));
    control('config', 'button').focus();
    redraw();
    expect(document.activeElement).toBe(control('config', 'button'));
    container.querySelector<HTMLButtonElement>('button.all-options')?.focus();
    redraw();
    expect(document.activeElement).toBe(container.querySelector('button.all-options'));
  });

  it('keeps the focus on the folder picker and the preset picker across a redraw', () => {
    const two: SettingsView = { ...withPreset, folders: [{ uri: 'file:///app', name: 'app' }, { uri: 'file:///lib', name: 'lib' }] };
    draw(two);
    container.querySelector<HTMLSelectElement>('select.folder')?.focus();
    draw({ ...two, folder: 'file:///lib' });
    expect(document.activeElement).toBe(container.querySelector('select.folder'));
    presetPicker().focus();
    draw({ ...two, preset: '' });
    expect(document.activeElement).toBe(presetPicker());
  });

  it('shows the folder picker only with two or more folders, and posts the choice (S12 criterion 20)', () => {
    expect(container.querySelector('select.folder')).toBeNull();
    draw({ ...one, folders: [{ uri: 'file:///app', name: 'app' }, { uri: 'file:///lib', name: 'lib' }] });
    const picker = container.querySelector<HTMLSelectElement>('select.folder');
    expect([...(picker?.options ?? [])].map((option) => option.textContent)).toEqual(['app', 'lib']);
    expect(picker?.value).toBe('file:///app');
    if (picker === null) {
      throw new Error('no picker');
    }
    picker.value = 'file:///lib';
    picker.dispatchEvent(new Event('change'));
    expect(posted).toEqual([{ type: 'chooseFolder', uri: 'file:///lib' }]);
  });

  it('opens the run configuration form, or the shown preset’s file, from «All options…» (criterion 24)', () => {
    const link = container.querySelector<HTMLButtonElement>('button.all-options');
    expect(link?.textContent).toBe('All options…');
    link?.click();
    expect(posted).toEqual([{ type: 'allOptions' }]);
  });

  it('asks for a folder when the workspace has none', () => {
    draw({ folders: [], folder: '', presets: [], preset: '', rows: [], notes: {}, edited: false, changedOnDisk: false });
    expect(container.textContent).toBe('Open a folder to edit its Testo settings.');
  });
});

describe('the Preset dropdown (S14 criteria 9, 10)', () => {
  it('lists «Default», then the presets, each with its relative path as tooltip, under the folder picker', () => {
    draw({ ...withPreset, folders: [{ uri: 'file:///app', name: 'app' }, { uri: 'file:///lib', name: 'lib' }] });
    const picker = presetPicker();
    expect(container.querySelector('select.folder')?.nextElementSibling).toBe(picker.closest('.preset-line'));
    expect([...picker.options].map((option) => [option.textContent, option.value, option.title])).toEqual([
      ['Default', '', 'The folder settings'],
      ['All', 'all.run.xml', 'all.run.xml'],
      ['Unit', '.run/Unit.run.xml', '.run/Unit.run.xml'],
    ]);
    expect(picker.value).toBe('.run/Unit.run.xml');
  });

  it('shows «Default» while the folder has no preset', () => {
    expect([...presetPicker().options].map((option) => option.textContent)).toEqual(['Default']);
    expect(presetPicker().value).toBe('');
  });

  it('posts the chosen entry by its relative path, «Default» as the empty path', () => {
    draw(withPreset);
    const picker = presetPicker();
    picker.value = 'all.run.xml';
    picker.dispatchEvent(new Event('change'));
    picker.value = '';
    picker.dispatchEvent(new Event('change'));
    expect(posted).toEqual([
      { type: 'choosePreset', preset: 'all.run.xml' },
      { type: 'choosePreset', preset: '' },
    ]);
  });
});

describe('the Filter fields (S14 criterion 22, S20 criterion 1)', () => {
  it('edits them while «Default» is shown, with «Applies when the whole folder runs» under the heading', () => {
    const heading = container.querySelector('.heading');
    expect(heading?.nextElementSibling?.textContent).toBe(FILTER_NOTE);
    expect(FILTER_NOTE).toBe('Applies when the whole folder runs');
    for (const key of ['types', 'suites', 'groups', 'excludeGroups']) {
      expect(row(key).classList.contains('disabled'), key).toBe(false);
      expect(control(key, 'input').disabled, key).toBe(false);
      expect(tags(key), key).toEqual([]);
    }
  });

  it('posts a typed «!bench» and a name with a comma on «Default», each as its own entry, next to the offered names (S20 criterion 8)', () => {
    expect(options('types')).toEqual(['test', 'inline', 'bench', 'rector-fixture']);
    expect(options('suites')).toEqual(['Unit', 'Feature']);
    const types = control('types', 'input');
    types.value = '!bench';
    types.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const groups = control('groups', 'input');
    groups.value = 'db, write';
    groups.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const suites = control('suites', 'input');
    suites.value = 'Api, v2';
    suites.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(posted).toEqual([
      { type: 'set', key: 'types', value: ['!bench'] },
      { type: 'set', key: 'groups', value: ['db, write'] },
      { type: 'set', key: 'suites', value: ['Api, v2'] },
    ]);
  });

  it('shows a preset’s lists entry by entry, a comma kept inside its entry, and no hint', () => {
    draw(withPreset);
    expect(tags('types')).toEqual(['test']);
    expect(tags('groups')).toEqual(['db, write']);
    expect(container.querySelector('.heading')?.nextElementSibling).toBe(row('types'));
  });

  it('offers the #[Group] names of the test tree on Groups and Exclude groups, less the field\'s own tags (S23 criterion 4)', () => {
    draw(withPreset);
    expect(options('groups')).toEqual(['slow']);
    expect(options('excludeGroups')).toEqual(['slow', 'db, write']);
  });

  it('adds an offered value picked from the suggestions at once, posted as the whole list, and clears the box (S23 criterion 1)', () => {
    draw(withPreset);
    const groups = control('groups', 'input');
    groups.value = 'slow';
    groups.dispatchEvent(new InputEvent('input', { inputType: 'insertReplacementText' }));
    const suites = control('suites', 'input');
    suites.value = 'Feature';
    suites.dispatchEvent(new InputEvent('input', { inputType: 'insertReplacementText' }));

    expect(posted).toEqual([
      { type: 'set', key: 'groups', value: ['db, write', 'slow'] },
      { type: 'set', key: 'suites', value: ['Feature'] },
    ]);
    expect(groups.value).toBe('');
    expect(suites.value).toBe('');
  });

  it('adds nothing while the user types, even an offered name, until Enter (S23 criterion 3)', () => {
    const suites = control('suites', 'input');
    suites.value = 'Unit';
    suites.dispatchEvent(new InputEvent('input', { inputType: 'insertText' }));
    expect(posted).toEqual([]);
    expect(suites.value).toBe('Unit');

    suites.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(posted).toEqual([{ type: 'set', key: 'suites', value: ['Unit'] }]);
  });

  it('adds an entry on Enter and removes one with its button on a preset, each posted as the whole list', () => {
    draw(withPreset);
    const add = control('groups', 'input');
    add.value = ' api, v2 ';
    add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    row('groups').querySelector<HTMLButtonElement>('.tag button')?.click();
    expect(posted).toEqual([
      { type: 'set', key: 'groups', value: ['db, write', 'api, v2'] },
      { type: 'set', key: 'groups', value: [] },
    ]);
  });
});

describe('a shown preset (S14 criteria 10, 13, 21, 22)', () => {
  it('makes its run values and filters editable', () => {
    draw(withPreset);
    expect(control('config', 'input').disabled).toBe(false);
    expect(control('coverage.engine', 'select').disabled).toBe(false);
    expect(control('coverage.engine', 'select').value).toBe('pcov');
    expect(control('coverage.level', 'select').disabled).toBe(false);
    expect(row('groups').querySelector<HTMLButtonElement>('.tag button')?.disabled).toBe(false);
    expect(control('php', 'select').disabled).toBe(false);
  });

  it('reads «<name> → pick a PHP» in the PHP field and posts a picked path', () => {
    draw(withPreset);
    const php = control('php', 'select');
    expect(php.options[php.selectedIndex]?.textContent).toBe('PHP 8.4 → pick a PHP');
    php.value = '/opt/php/bin/php';
    php.dispatchEvent(new Event('change'));
    expect(posted).toEqual([{ type: 'set', key: 'php', value: '/opt/php/bin/php' }]);
  });
});

describe('Save, Save As… and Delete (S14 criteria 13, 15, 16, 18, 19)', () => {
  function button(name: string): HTMLButtonElement {
    const found = [...container.querySelectorAll<HTMLButtonElement>('button.action')].find((each) => each.textContent === name);
    if (found === undefined) {
      throw new Error(`no button ${name}`);
    }
    return found;
  }

  it('offers Save As… on «Default», with Save and Delete disabled', () => {
    expect(button('Save').disabled).toBe(true);
    expect(button('Save As…').disabled).toBe(false);
    expect(button('Delete').disabled).toBe(true);
  });

  it('enables Delete on a preset, and Save once it is edited, marked in the dropdown', () => {
    draw(withPreset);
    expect(button('Save').disabled).toBe(true);
    expect(button('Delete').disabled).toBe(false);
    expect(container.querySelector('.edited')).toBeNull();
    draw({ ...withPreset, edited: true });
    expect(button('Save').disabled).toBe(false);
    expect(container.querySelector('.edited')?.textContent).toBe('Edited');
  });

  it('posts each button', () => {
    draw({ ...withPreset, edited: true });
    button('Save').click();
    button('Save As…').click();
    button('Delete').click();
    expect(posted).toEqual([{ type: 'save' }, { type: 'saveAs' }, { type: 'delete' }]);
  });

  it('says the file changed on disk, with Reload, while the preset is edited', () => {
    draw({ ...withPreset, edited: true, changedOnDisk: true });
    expect(container.querySelector('.changed-on-disk')?.textContent).toContain('The file changed on disk');
    button('Reload').click();
    expect(posted).toEqual([{ type: 'reload' }]);
  });

  it('shows why a write failed', () => {
    draw({ ...withPreset, edited: true, error: 'Testo: «Unit» could not be saved to .run/Unit.run.xml: EACCES' });
    expect(container.querySelector('.preset-error')?.textContent).toBe('Testo: «Unit» could not be saved to .run/Unit.run.xml: EACCES');
  });
});
