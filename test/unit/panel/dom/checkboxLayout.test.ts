// @vitest-environment testo-happy-dom
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createForm } from '../../../../media/form/form';
import { FormModel } from '../../../../src/form/model/formModel';
import { createSettings } from '../../../../media/settings/settings';
import { sidebarRows } from '../../../../src/form/model/sidebarFields';

// #618: a checkbox sits at the left of its column, as in VS Code's settings, not stretched across it and centred.

function useSheet(file: string): void {
  const style = document.createElement('style');
  style.textContent = readFileSync(path.join(__dirname, '..', '..', '..', '..', file), 'utf8');
  document.head.replaceChildren(style);
}

describe('checkbox layout (#618)', () => {
  it('starts the folder-defaults checkbox of the run configuration form at the left of its grid column', () => {
    useSheet('media/form/form.css');
    document.body.innerHTML = '<div id="form"></div>';
    const container = document.getElementById('form') as HTMLElement;
    const model = new FormModel({
      folders: [{ uri: 'file:///app', name: 'app', values: { 'reports.html': true }, ownEnv: {}, widerEnv: [] }],
      profiles: { user: [], workspace: [] },
    });
    const form = createForm(container, () => undefined);
    form.receive({ type: 'view', view: model.view() });
    const boxes = [...container.querySelectorAll<HTMLInputElement>('.field input[type="checkbox"]')];
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(getComputedStyle(box).justifySelf, box.closest<HTMLElement>('.field')?.dataset['key']).toBe('start');
    }
  });

  it('keeps the Settings view checkbox at its natural width, at the start of the control area', () => {
    useSheet('media/settings/settings.css');
    document.body.innerHTML = '<div id="settings"></div>';
    const container = document.getElementById('settings') as HTMLElement;
    const settings = createSettings(container, () => undefined);
    const rows = sidebarRows({ values: {}, detectedPhp: undefined, typedPhp: [], problems: {}, groups: [], suites: [], types: [] });
    settings.receive({ type: 'view', view: { folders: [{ uri: 'file:///app', name: 'app' }], folder: 'file:///app', presets: [], preset: '', rows, notes: {}, edited: false, changedOnDisk: false } });
    const box = container.querySelector<HTMLInputElement>('input.check');
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(getComputedStyle(box).flexGrow).toBe('0');
      expect(getComputedStyle(box.closest('.line') as HTMLElement).justifyContent).toBe('flex-start');
    }
  });
});
