import type { ToolbarState } from '../../src/panel/model/toolbar';
import type { ToolbarCommand } from '../../src/panel/protocol';
import { placePopup } from '../../src/panel/model/popupPlacement';
import { element } from './dom';

/** An entry of a split button's menu. */
interface MenuEntry {
  readonly label: string;
  readonly command: ToolbarCommand;
}

/** A toolbar button: command, tooltip and codicon; a split button adds an arrow with a menu of more commands. */
interface ButtonSpec {
  readonly command: ToolbarCommand;
  readonly title: string;
  readonly icon: string;
  readonly more?: { readonly title: string; readonly entries: readonly MenuEntry[] };
  /** The `webviewSection` of the native context menu both parts open (S13 criterion 5). */
  readonly section?: string;
}

/** The buttons of the Tests view's toolbar, in order (S12 criterion 2, S13 criteria 4, 7; IDEA's rerun split). */
const BUTTONS: readonly ButtonSpec[] = [
  {
    command: 'testo.runAll.run',
    title: 'Run All Tests',
    icon: 'run-all',
    section: 'runAll',
    more: {
      title: 'More ways to run all tests',
      entries: [
        { label: 'Run All Tests', command: 'testo.runAll.run' },
        { label: 'Debug All Tests', command: 'testo.runAll.debug' },
        { label: 'Run All Tests with Coverage', command: 'testo.runAll.coverage' },
        { label: 'Run All Tests with Mutation', command: 'testo.runAll.mutation' },
        { label: 'Run All Tests with Configuration…', command: 'testo.runAll.withConfiguration' },
      ],
    },
  },
  {
    // The main part repeats the shown run in its recorded kind (S7 criterion 17); the entry «Rerun» runs it as a Run.
    command: 'testo.history.repeat',
    title: 'Rerun',
    icon: 'debug-restart',
    more: {
      title: 'More ways to rerun',
      entries: [
        { label: 'Rerun', command: 'testo.rerun.run' },
        { label: 'Rerun with Debugger', command: 'testo.rerun.debug' },
        { label: 'Rerun with Coverage', command: 'testo.rerun.coverage' },
        { label: 'Rerun with Mutation', command: 'testo.rerun.mutation' },
      ],
    },
  },
  { command: 'testing.reRunFailTests', title: 'Rerun Failed Tests', icon: 'debug-rerun' },
  { command: 'testing.cancelRun', title: 'Stop', icon: 'debug-stop' },
  { command: 'testo.refresh', title: 'Refresh Tests', icon: 'refresh' },
  { command: 'workbench.view.testing.focus', title: 'Show Test Explorer', icon: 'beaker' },
];

/**
 * The toolbar row of the Tests view; Rerun, Rerun Failed and Stop stay disabled until the host enables them. The menu
 * of a split button is [menu]'s element, which the page places outside the row.
 */
export class Toolbar {
  readonly element = element('div', 'toolbar');
  readonly menu: ToolbarMenu;
  private readonly buttons = new Map<ToolbarCommand, HTMLButtonElement[]>();

  constructor(press: (command: ToolbarCommand) => void) {
    this.element.setAttribute('role', 'toolbar');
    this.menu = new ToolbarMenu(press);
    for (const spec of BUTTONS) {
      const main = iconButton('toolbar-button', spec.title, spec.icon);
      main.addEventListener('click', () => {
        press(spec.command);
      });
      const parts = [main];
      const { more } = spec;
      if (more !== undefined) {
        main.classList.add('split-main');
        const arrow = iconButton('toolbar-button split-arrow', more.title, 'chevron-down');
        arrow.setAttribute('aria-haspopup', 'menu');
        arrow.setAttribute('aria-expanded', 'false');
        // The click goes on to the document, so the report menu closes; this menu's own listener skips its arrow.
        arrow.addEventListener('click', () => {
          this.menu.toggle(arrow, more.entries);
        });
        parts.push(arrow);
      }
      if (spec.section !== undefined) {
        const context = JSON.stringify({ webviewSection: spec.section, preventDefaultContextMenuItems: true });
        for (const part of parts) {
          part.dataset['vscodeContext'] = context;
        }
      }
      this.buttons.set(spec.command, parts);
      this.element.append(parts.length === 1 ? main : element('span', 'split', ...parts));
    }
    this.render({ stop: false, rerunFailed: false, rerun: false });
  }

  render(state: ToolbarState): void {
    this.setEnabled('testing.cancelRun', state.stop);
    this.setEnabled('testing.reRunFailTests', state.rerunFailed);
    this.setEnabled('testo.history.repeat', state.rerun);
  }

  private setEnabled(command: ToolbarCommand, enabled: boolean): void {
    for (const button of this.buttons.get(command) ?? []) {
      button.disabled = !enabled;
      if (!enabled) {
        this.menu.closeFor(button);
      }
    }
  }
}

function iconButton(className: string, title: string, icon: string): HTMLButtonElement {
  const glyph = element('span', `codicon codicon-${icon}`);
  glyph.setAttribute('aria-hidden', 'true');
  const button = element('button', className, glyph);
  button.type = 'button';
  button.title = title;
  button.setAttribute('aria-label', title);
  return button;
}

/** The one open menu of the toolbar's split buttons, under the arrow that opened it and inside the view. */
export class ToolbarMenu {
  readonly element = element('div', 'toolbar-menu');
  private anchor: HTMLElement | undefined;

  constructor(private readonly press: (command: ToolbarCommand) => void) {
    this.element.setAttribute('role', 'menu');
    this.element.hidden = true;
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.close();
      }
    });
    document.addEventListener('click', (event) => {
      const inside = event.target instanceof Node && (this.element.contains(event.target) || this.anchor?.contains(event.target) === true);
      if (!inside) {
        this.close();
      }
    });
  }

  toggle(anchor: HTMLElement, entries: readonly MenuEntry[]): void {
    const same = this.anchor === anchor;
    this.close();
    if (same) {
      return;
    }
    this.anchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    this.element.replaceChildren(
      ...entries.map((entry) => {
        const item = element('button', 'toolbar-menu-item', entry.label);
        item.type = 'button';
        item.setAttribute('role', 'menuitem');
        item.addEventListener('click', () => {
          this.close();
          this.press(entry.command);
        });
        return item;
      }),
    );
    this.element.hidden = false;
    const view = document.documentElement;
    const at = placePopup(anchor.getBoundingClientRect(), this.element.getBoundingClientRect(), { width: view.clientWidth, height: view.clientHeight });
    this.element.style.left = `${String(at.left)}px`;
    this.element.style.top = `${String(at.top)}px`;
  }

  /** Closes the menu when [anchor] opened it. */
  closeFor(anchor: HTMLElement): void {
    if (this.anchor === anchor) {
      this.close();
    }
  }

  close(): void {
    this.anchor?.setAttribute('aria-expanded', 'false');
    this.anchor = undefined;
    this.element.replaceChildren();
    this.element.hidden = true;
  }
}
