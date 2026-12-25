import { visibleNodes } from '../../src/panel/model/filter';
import type { PanelNode, PanelState } from '../../src/panel/model/runModel';
import type { TestoStatus } from '../../src/panel/model/status';
import { element, spinner, statusIcon } from './dom';
import { patchChildren } from './patch';

export const ROOT_ID = 'root';
const INDENT = 16;

/** What the tree tells the page. */
export interface TreeEvents {
  select(nodeId: string | null): void;
  open(nodeId: string): void;
}

interface Row {
  readonly id: string;
  readonly depth: number;
  readonly label: string;
  readonly node?: PanelNode;
  readonly children: readonly string[];
}

/**
 * The per-run tree: «Test Results» and the run's nodes, each with its status icon and duration (criteria 15–22).
 * It keeps which groups are collapsed and which row is selected across renders.
 */
export class TreeView {
  readonly element = element('div', 'tree');
  private readonly collapsed = new Set<string>();
  private state: PanelState | undefined;
  private filter: TestoStatus | null = null;
  private selected: string | null = null;
  private runnable: ReadonlySet<string> = new Set();
  private rows: Row[] = [];

  constructor(private readonly events: TreeEvents) {
    this.element.setAttribute('role', 'tree');
    this.element.setAttribute('aria-label', 'Test Results');
    this.element.tabIndex = 0;
    this.element.addEventListener('keydown', (event) => {
      this.onKey(event);
    });
  }

  /** A new run clears what the last one had collapsed. */
  reset(): void {
    this.collapsed.clear();
  }

  render(state: PanelState, filter: TestoStatus | null, selected: string | null, runnable: ReadonlySet<string> = new Set()): void {
    this.state = state;
    this.runnable = runnable;
    this.filter = filter;
    this.selected = selected;
    this.rows = this.buildRows();
    patchChildren(this.element, this.rows.map((row) => this.rowElement(row)));
    const active = this.selected === null ? null : rowId(this.selected);
    if (active === null) {
      this.element.removeAttribute('aria-activedescendant');
    } else {
      this.element.setAttribute('aria-activedescendant', active);
    }
  }

  /** Expands the selected subtree, or the whole tree when nothing is selected. */
  expandAll(): void {
    for (const id of this.subtree(this.selected ?? ROOT_ID)) {
      this.collapsed.delete(id);
    }
    this.rerender();
  }

  /** Collapses the selected subtree, or the whole tree when nothing is selected; the root stays open. */
  collapseAll(): void {
    for (const id of this.subtree(this.selected ?? ROOT_ID)) {
      if (id !== ROOT_ID) {
        this.collapsed.add(id);
      }
    }
    this.rerender();
  }

  private rerender(): void {
    if (this.state !== undefined) {
      this.render(this.state, this.filter, this.selected, this.runnable);
    }
  }

  private childrenOf(id: string): readonly string[] {
    return id === ROOT_ID ? (this.state?.root.children ?? []) : (this.state?.nodes[id]?.children ?? []);
  }

  private subtree(id: string): string[] {
    return [id, ...this.childrenOf(id).flatMap((child) => this.subtree(child))];
  }

  private buildRows(): Row[] {
    const state = this.state;
    if (state === undefined) {
      return [];
    }
    const visible = visibleNodes(state.root.children, state.nodes, this.filter);
    const rows: Row[] = [];
    const visit = (id: string, depth: number): void => {
      const node = id === ROOT_ID ? undefined : state.nodes[id];
      if (id !== ROOT_ID && (node === undefined || (visible !== undefined && !visible.has(id)))) {
        return;
      }
      const children = this.childrenOf(id).filter((child) => visible === undefined || visible.has(child));
      rows.push({ id, depth, label: node?.name ?? 'Test Results', children, ...(node === undefined ? {} : { node }) });
      if (!this.collapsed.has(id)) {
        children.forEach((child) => {
          visit(child, depth + 1);
        });
      }
    };
    visit(ROOT_ID, 0);
    return rows;
  }

  private rowElement(row: Row): HTMLElement {
    const label = element('span', 'label', row.label);
    const item = element('div', 'row', this.chevron(row), this.iconOf(row), label);
    item.id = rowId(row.id);
    item.dataset['nodeId'] = row.id;
    // The context of the row's menu in VS Code: the `when` keys and the argument of its commands (S12 criteria 11, 14).
    item.dataset['vscodeContext'] = JSON.stringify({
      webviewSection: 'node',
      nodeId: row.id,
      testoNodeRunnable: this.runnable.has(row.id),
      preventDefaultContextMenuItems: true,
    });
    item.setAttribute('role', 'treeitem');
    item.setAttribute('aria-level', String(row.depth + 1));
    item.setAttribute('aria-selected', String(row.id === this.selected));
    if (row.children.length > 0) {
      item.setAttribute('aria-expanded', String(!this.collapsed.has(row.id)));
    }
    item.style.paddingLeft = `${String(row.depth * INDENT + 4)}px`;
    const finished = row.node === undefined ? this.state?.verdict !== undefined : row.node.status !== undefined;
    const ms = row.node === undefined ? this.rootDuration() : row.node.duration;
    if (finished && ms !== undefined) {
      item.append(element('span', 'duration', `${String(ms)} ms`));
    }
    if (row.node?.description !== undefined) {
      item.title = row.node.description;
    }
    item.addEventListener('click', () => {
      this.select(row.id);
    });
    item.addEventListener('dblclick', () => {
      this.events.open(row.id);
    });
    return item;
  }

  private iconOf(row: Row): HTMLElement {
    if (row.node === undefined) {
      const verdict = this.state?.verdict;
      return verdict === undefined ? spinner() : statusIcon(verdict);
    }
    return row.node.status === undefined ? spinner() : statusIcon(row.node.status);
  }

  private rootDuration(): number | undefined {
    const durations = (this.state?.root.children ?? []).map((id) => this.state?.nodes[id]?.duration);
    const known = durations.filter((value) => value !== undefined);
    return known.length === 0 ? undefined : known.reduce((sum, value) => sum + value, 0);
  }

  private select(id: string): void {
    this.selected = id;
    this.events.select(id);
    this.rerender();
  }

  private toggle(id: string, open: boolean): void {
    if (open) {
      this.collapsed.delete(id);
    } else {
      this.collapsed.add(id);
    }
    this.rerender();
  }

  private onKey(event: KeyboardEvent): void {
    const index = this.rows.findIndex((row) => row.id === this.selected);
    const row = this.rows[index];
    const move = (to: number): void => {
      const target = this.rows[Math.max(0, Math.min(this.rows.length - 1, to))];
      if (target !== undefined) {
        this.select(target.id);
      }
    };
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1);
        break;
      case 'ArrowUp':
        move(index < 0 ? 0 : index - 1);
        break;
      case 'ArrowRight':
        if (row !== undefined && row.children.length > 0) {
          this.toggle(row.id, true);
        }
        break;
      case 'ArrowLeft':
        if (row !== undefined && row.children.length > 0 && !this.collapsed.has(row.id)) {
          this.toggle(row.id, false);
        }
        break;
      case 'Enter':
        if (row !== undefined) {
          this.events.open(row.id);
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /** The group's open or closed chevron, which toggles it; an empty slot for a leaf. */
  private chevron(row: Row): HTMLElement {
    if (row.children.length === 0) {
      return element('span', 'chevron-space');
    }
    const collapsed = this.collapsed.has(row.id);
    const icon = element('span', `chevron codicon codicon-chevron-${collapsed ? 'right' : 'down'}`);
    icon.setAttribute('aria-hidden', 'true');
    icon.addEventListener('click', (event) => {
      event.stopPropagation();
      this.toggle(row.id, collapsed);
    });
    return icon;
  }
}

/** The DOM id of a node's row; node ids may hold any character. */
function rowId(nodeId: string): string {
  return `row-${encodeURIComponent(nodeId).replace(/%/g, '_')}`;
}
