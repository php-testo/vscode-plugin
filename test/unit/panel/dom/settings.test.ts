// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createSettings, type Settings } from '../../../../media/settings/settings';
import { sidebarRows, type SidebarInput } from '../../../../src/form/model/sidebarFields';
import type { SettingsView, SettingsWebviewMessage } from '../../../../src/form/sidebarProtocol';

// S12 criteria 19–24: the Settings view's webview draws the rows the host posts and posts each committed edit.

const input: SidebarInput = {
  values: { php: '', phpOptions: ['-dmemory_limit=1G'], executable: 'vendor/bin/testo', cwd: 'tests', 'coverage.engine': 'xdebug', 'reports.html': true },
  detectedPhp: '/usr/bin/php',
  typedPhp: ['/opt/php/bin/php'],
  problems: {},
};

const one: SettingsView = { folders: [{ uri: 'file:///app', name: 'app' }], folder: 'file:///app', rows: sidebarRows(input) };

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

beforeEach(() => {
  document.body.innerHTML = '<div id="settings"></div>';
  container = document.getElementById('settings') as HTMLElement;
  posted = [];
  settings = createSettings(container, (message) => posted.push(message));
  expect(posted).toEqual([{ type: 'ready' }]);
  posted = [];
  draw(one);
});

describe('the Settings view webview (S12 criteria 19–24)', () => {
  it('draws one row per field, with its codicon, label and the flag hint as tooltip', () => {
    expect([...container.querySelectorAll('.row')].map((each) => each.querySelector('label')?.textContent)).toEqual([
      'PHP interpreter',
      'Interpreter options',
      'Testo executable',
      'Configuration file',
      'Working directory',
      'Test runner options',
      'Coverage engine',
      'HTML report',
      'JUnit report',
      'Run lenses',
      'Show history lens',
      'Covering tests lens',
      'Test file badge',
    ]);
    expect(row('cwd').querySelector('.codicon-folder')).not.toBeNull();
    expect(row('cwd').title).toBe(one.rows.find((each) => each.key === 'cwd')?.hint);
  });

  it('heads the editor switches «Editor», right before the first of them (S13 criterion 3)', () => {
    const heading = container.querySelector('.heading');
    expect(heading?.textContent).toBe('Editor');
    expect(heading?.nextElementSibling).toBe(row('codeLens.run'));
    expect(container.querySelectorAll('.heading')).toHaveLength(1);
  });

  it('shows the folder values in their controls', () => {
    expect(control('php', 'select').value).toBe('');
    expect([...control('php', 'select').options].map((option) => option.textContent)).toEqual([
      'Detected: /usr/bin/php',
      '/opt/php/bin/php',
      'Browse…',
    ]);
    expect(control('phpOptions', 'input').value).toBe('-dmemory_limit=1G');
    expect(control('coverage.engine', 'select').value).toBe('xdebug');
    expect(control('reports.html', 'input').checked).toBe(true);
    expect(control('reports.junit', 'input').checked).toBe(false);
  });

  it('posts a text edit when the field is left or Enter is pressed, and only when it changed', () => {
    const cwd = control('cwd', 'input');
    cwd.focus();
    cwd.dispatchEvent(new Event('blur'));
    expect(posted).toEqual([]);
    cwd.value = 'tests/Unit';
    cwd.dispatchEvent(new Event('input'));
    expect(posted).toEqual([]);
    cwd.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(posted).toEqual([{ type: 'set', key: 'cwd', value: 'tests/Unit' }]);
    cwd.dispatchEvent(new Event('blur'));
    expect(posted).toHaveLength(1);
    const executable = control('executable', 'input');
    executable.value = '';
    executable.dispatchEvent(new Event('blur'));
    expect(posted.at(-1)).toEqual({ type: 'set', key: 'executable', value: '' });
  });

  it('posts a choice, a checkbox and a PHP path at once', () => {
    const engine = control('coverage.engine', 'select');
    engine.value = 'pcov';
    engine.dispatchEvent(new Event('change'));
    const junit = control('reports.junit', 'input');
    junit.checked = true;
    junit.dispatchEvent(new Event('change'));
    const php = control('php', 'select');
    php.value = '/opt/php/bin/php';
    php.dispatchEvent(new Event('change'));
    expect(posted).toEqual([
      { type: 'set', key: 'coverage.engine', value: 'pcov' },
      { type: 'set', key: 'reports.junit', value: true },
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

  it('shows the reason of a refused edit under the field, with the typed value kept (criterion 22)', () => {
    draw({ ...one, rows: sidebarRows({ ...input, problems: { runnerOptions: { typed: '--group="a', reason: 'A quote is not closed.' } } }) });
    expect(control('runnerOptions', 'input').value).toBe('--group="a');
    expect(row('runnerOptions').querySelector('.problem')?.textContent).toBe('A quote is not closed.');
    expect(container.querySelectorAll('.problem')).toHaveLength(1);
  });

  it('shows a value changed outside, except in the field being edited (criterion 23)', () => {
    const cwd = control('cwd', 'input');
    cwd.focus();
    cwd.value = 'typing';
    cwd.dispatchEvent(new Event('input'));
    draw({ ...one, rows: sidebarRows({ ...input, values: { ...input.values, cwd: 'outside', executable: 'bin/testo' } }) });
    expect(control('cwd', 'input').value).toBe('typing');
    expect(control('executable', 'input').value).toBe('bin/testo');
    expect(document.activeElement).toBe(control('cwd', 'input'));
  });

  it('keeps the focus on the control in use across a redraw, with the new value shown (criteria 19, 21)', () => {
    const redraw = (): void => {
      draw({ ...one, rows: sidebarRows({ ...input, values: { ...input.values, executable: 'bin/testo' } }) });
    };
    control('executable', 'input').focus();
    redraw();
    expect(document.activeElement).toBe(control('executable', 'input'));
    expect(control('executable', 'input').value).toBe('bin/testo');
    control('reports.junit', 'input').focus();
    redraw();
    expect(document.activeElement).toBe(control('reports.junit', 'input'));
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

  it('keeps the focus on the field left with Enter after its edit is written', () => {
    const cwd = control('cwd', 'input');
    cwd.focus();
    cwd.value = 'tests/Unit';
    cwd.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    draw({ ...one, rows: sidebarRows({ ...input, values: { ...input.values, cwd: 'tests/Unit' } }) });
    expect(document.activeElement).toBe(control('cwd', 'input'));
    expect(control('cwd', 'input').value).toBe('tests/Unit');
  });

  it('keeps the focus on the folder picker across a redraw', () => {
    const two: SettingsView = { ...one, folders: [{ uri: 'file:///app', name: 'app' }, { uri: 'file:///lib', name: 'lib' }] };
    draw(two);
    container.querySelector<HTMLSelectElement>('select.folder')?.focus();
    draw({ ...two, folder: 'file:///lib' });
    expect(document.activeElement).toBe(container.querySelector('select.folder'));
  });

  it('shows the folder picker only with two or more folders, and posts the choice (criterion 20)', () => {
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

  it('opens the run configuration form from «All options…» (criterion 24)', () => {
    const link = container.querySelector<HTMLButtonElement>('button.all-options');
    expect(link?.textContent).toBe('All options…');
    link?.click();
    expect(posted).toEqual([{ type: 'allOptions' }]);
  });

  it('asks for a folder when the workspace has none', () => {
    draw({ folders: [], folder: '', rows: [] });
    expect(container.textContent).toBe('Open a folder to edit its Testo settings.');
  });
});
