import type { HostMessage, ViewState, WebviewMessage } from '../../src/panel/protocol';
import type { PanelState } from '../../src/panel/model/runModel';
import { element } from './dom';
import { OutputView } from './output';
import { patchChildren } from './patch';
import { renderReports, ReportMenu } from './reports';
import { renderSummary } from './summary';
import { TimeTooltip } from './timeTooltip';
import { Toolbar } from './toolbar';
import { TreeView } from './tree';

/** The page: summary row above the tree. It renders what the host sends and posts what the user does. */
export interface Panel {
  receive(message: HostMessage): void;
}

/**
 * What the page shows (spec S12): `tests`, the sidebar's toolbar, summary row and tree; `output`, the bottom output
 * tabs and cards only; `whole`, all of them, as the S4 panel did.
 */
export type PanelMode = 'tests' | 'output' | 'whole';

/** The mode a page's root element names in `data-mode`; `whole` when it names none. */
export function modeOf(root: HTMLElement): PanelMode {
  const mode = root.dataset['mode'];
  return mode === 'tests' || mode === 'output' ? mode : 'whole';
}

export function createPanel(container: HTMLElement, post: (message: WebviewMessage) => void, mode: PanelMode = 'whole'): Panel {
  const showsTree = mode !== 'output';
  const showsOutput = mode !== 'tests';
  let state: PanelState | undefined;
  let run: number | undefined;
  let view: ViewState = { filter: null, selected: null, minLevel: 'info' };
  let runnable: ReadonlySet<string> = new Set();
  const summary = element('div', 'summary');
  const tree = new TreeView({
    select: (nodeId) => {
      view = { ...view, selected: nodeId };
      post({ type: 'select', nodeId });
      if (state !== undefined && showsOutput) {
        output.render(state, view);
      }
    },
    open: (nodeId) => {
      post({ type: 'open', nodeId });
    },
  });
  const output = new OutputView({
    select: (nodeId) => {
      view = { ...view, selected: nodeId };
      post({ type: 'select', nodeId });
      render();
    },
    setLevel: (level) => {
      view = { ...view, minLevel: level };
      post({ type: 'setLevel', level });
      render();
    },
    openFile: (path, line) => {
      post({ type: 'openFile', path, line });
    },
  });
  const menu = new ReportMenu(
    (path, action) => {
      post({ type: 'report', path, action });
    },
    () => {
      render();
    },
  );
  const timeTooltip = new TimeTooltip();
  const toolbar = new Toolbar((command) => {
    post({ type: 'command', command });
  });
  const empty = element('div', 'empty', 'No Testo run yet.');
  const body = element('div', 'body', tree.element);
  container.replaceChildren(
    ...(mode === 'tests' ? [toolbar.element] : []),
    ...(showsTree ? [summary, body] : []),
    ...(showsOutput ? [output.element] : []),
    menu.element,
    timeTooltip.element,
    ...(mode === 'tests' ? [toolbar.menu.element] : []),
  );

  const render = (): void => {
    if (state === undefined) {
      return;
    }
    if (mode === 'tests') {
      const noRun = run === 0;
      if (noRun) {
        summary.replaceWith(empty);
      } else {
        empty.replaceWith(summary);
      }
      body.hidden = noRun;
      if (noRun) {
        timeTooltip.close();
        return;
      }
    }
    if (!showsTree) {
      output.render(state, view);
      return;
    }
    const reports = state.reports;
    menu.render(reports);
    patchChildren(summary, [
      ...renderSummary(state, view.filter, (status) => {
        view = { ...view, filter: status };
        post({ type: 'filter', status });
        render();
      }, timeTooltip),
      ...renderReports(reports, menu.openFor, {
        act: (path, action) => {
          post({ type: 'report', path, action });
        },
        toggleMenu: (path, anchor) => {
          // The report arrow keeps its click from the document, so the toolbar's menu is closed here.
          toolbar.menu.close();
          menu.toggle(path, anchor, reports);
        },
      }),
    ]);
    timeTooltip.render(state.time.tooltip, summary.querySelector<HTMLElement>('.time') ?? undefined);
    tree.render(state, view.filter, view.selected, runnable);
    if (showsOutput) {
      output.render(state, view);
    }
  };

  post({ type: 'ready' });
  return {
    receive(message: HostMessage): void {
      switch (message.type) {
        case 'state':
          if (message.run !== run) {
            run = message.run;
            tree.reset();
            output.reset();
          }
          state = message.state;
          view = message.view;
          runnable = new Set(message.runnable);
          render();
          return;
        case 'expand':
          tree.expandAll();
          return;
        case 'collapse':
          tree.collapseAll();
          return;
        case 'toolbar':
          toolbar.render(message.toolbar);
          return;
      }
    },
  };
}
