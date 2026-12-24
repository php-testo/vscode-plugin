import type { ReportAction } from '../../src/panel/protocol';
import type { ReportButton } from '../../src/testo/reportButton';
import { element } from './dom';

/** What the report cells ask of the page: act on a report, or open and close its menu. */
export interface ReportHandlers {
  act(path: string, action: ReportAction): void;
  toggleMenu(path: string, anchor: HTMLElement): void;
}

/**
 * The cell at the end of the summary row: per report a button with the report icon and name, and an arrow that opens
 * its menu (S5 criteria 15–17, IDEA's split report button). [menuFor] is the path whose menu is open.
 */
export function renderReports(buttons: readonly ReportButton[], menuFor: string | undefined, handlers: ReportHandlers): Node[] {
  if (buttons.length === 0) {
    return [];
  }
  const cell = element('span', 'reports');
  for (const button of buttons) {
    const icon = element('span', 'codicon codicon-indent');
    icon.setAttribute('aria-hidden', 'true');
    const open = element('button', 'report-open', icon, element('span', 'report-label', button.label));
    open.title = button.tooltip;
    open.dataset['path'] = button.path;
    open.addEventListener('click', () => {
      handlers.act(button.path, 'press');
    });
    const arrow = element('button', 'report-arrow', chevron());
    arrow.title = 'Choose where to open the report';
    arrow.setAttribute('aria-label', `${button.label}: more`);
    arrow.setAttribute('aria-haspopup', 'menu');
    arrow.setAttribute('aria-expanded', String(menuFor === button.path));
    arrow.dataset['path'] = button.path;
    arrow.addEventListener('click', (event) => {
      event.stopPropagation();
      handlers.toggleMenu(button.path, arrow);
    });
    const report = element('span', 'report', open, arrow);
    report.dataset['look'] = button.look;
    cell.append(report);
  }
  return [cell];
}

function chevron(): HTMLElement {
  const icon = element('span', 'codicon codicon-chevron-down');
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

/** The menu of one report button: its entries from the latest state, under the arrow that opened it (criterion 19). */
export class ReportMenu {
  readonly element = element('div', 'report-menu');
  private path: string | undefined;

  constructor(
    private readonly act: (path: string, action: ReportAction) => void,
    private readonly changed: () => void,
  ) {
    this.element.setAttribute('role', 'menu');
    this.element.hidden = true;
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.close();
      }
    });
    document.addEventListener('click', (event) => {
      if (!(event.target instanceof Node && this.element.contains(event.target))) {
        this.close();
      }
    });
  }

  /** The path whose menu is open. */
  get openFor(): string | undefined {
    return this.path;
  }

  toggle(path: string, anchor: HTMLElement, buttons: readonly ReportButton[]): void {
    if (this.path === path) {
      this.close();
      return;
    }
    this.path = path;
    const box = anchor.getBoundingClientRect();
    this.element.style.top = `${String(box.bottom)}px`;
    this.element.style.left = `${String(Math.max(0, box.right - 180))}px`;
    this.render(buttons);
    this.changed();
  }

  /** Shows the entries [buttons] give the open menu's report; closes it when they have no such report. */
  render(buttons: readonly ReportButton[]): void {
    const button = buttons.find((each) => each.path === this.path);
    if (button === undefined) {
      this.hide();
      return;
    }
    const items = button.menu.map((entry) => {
      const item = element('button', 'report-menu-item', entry.label);
      item.setAttribute('role', 'menuitem');
      item.disabled = !entry.enabled;
      item.addEventListener('click', () => {
        this.act(button.path, entry.action);
        this.close();
      });
      return item;
    });
    this.element.replaceChildren(...items);
    this.element.hidden = false;
  }

  private close(): void {
    if (this.path !== undefined) {
      this.hide();
      this.changed();
    }
  }

  private hide(): void {
    this.path = undefined;
    this.element.replaceChildren();
    this.element.hidden = true;
  }
}
