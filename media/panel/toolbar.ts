import type { ToolbarState } from '../../src/panel/model/toolbar';
import type { ToolbarCommand } from '../../src/panel/protocol';
import { element } from './dom';

/** The buttons of the Tests view's toolbar, in order: command, tooltip and codicon (S12 criterion 2). */
const BUTTONS: readonly { readonly command: ToolbarCommand; readonly title: string; readonly icon: string }[] = [
  { command: 'testing.runAll', title: 'Run All Tests', icon: 'run-all' },
  { command: 'testing.reRunFailTests', title: 'Rerun Failed Tests', icon: 'debug-rerun' },
  { command: 'testing.cancelRun', title: 'Stop', icon: 'debug-stop' },
  { command: 'testo.refresh', title: 'Refresh Tests', icon: 'refresh' },
  { command: 'workbench.view.testing.focus', title: 'Show Test Explorer', icon: 'beaker' },
];

/** The toolbar row of the Tests view; Rerun Failed and Stop stay disabled until the host enables them. */
export class Toolbar {
  readonly element = element('div', 'toolbar');
  private readonly buttons = new Map<ToolbarCommand, HTMLButtonElement>();

  constructor(press: (command: ToolbarCommand) => void) {
    this.element.setAttribute('role', 'toolbar');
    for (const { command, title, icon } of BUTTONS) {
      const glyph = element('span', `codicon codicon-${icon}`);
      glyph.setAttribute('aria-hidden', 'true');
      const button = element('button', 'toolbar-button', glyph);
      button.type = 'button';
      button.title = title;
      button.setAttribute('aria-label', title);
      button.addEventListener('click', () => {
        press(command);
      });
      this.buttons.set(command, button);
      this.element.append(button);
    }
    this.render({ stop: false, rerunFailed: false });
  }

  render(state: ToolbarState): void {
    this.setEnabled('testing.cancelRun', state.stop);
    this.setEnabled('testing.reRunFailTests', state.rerunFailed);
  }

  private setEnabled(command: ToolbarCommand, enabled: boolean): void {
    const button = this.buttons.get(command);
    if (button !== undefined) {
      button.disabled = !enabled;
    }
  }
}
