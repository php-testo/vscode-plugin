import type { HostMessage, ViewState, WebviewMessage } from '../../src/panel/protocol';
import type { PanelState } from '../../src/panel/model/runModel';
import { element } from './dom';
import { OutputView } from './output';
import { patchChildren } from './patch';
import { renderReports, ReportMenu } from './reports';
import { renderSummary } from './summary';
import { TreeView } from './tree';

/** The page: summary row above the tree. It renders what the host sends and posts what the user does. */
export interface Panel {
  receive(message: HostMessage): void;
}

export function createPanel(container: HTMLElement, post: (message: WebviewMessage) => void): Panel {
  let state: PanelState | undefined;
  let run: number | undefined;
  let view: ViewState = { filter: null, selected: null, minLevel: 'info' };
  const summary = element('div', 'summary');
  const tree = new TreeView({
    select: (nodeId) => {
      view = { ...view, selected: nodeId };
      post({ type: 'select', nodeId });
      if (state !== undefined) {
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
  container.replaceChildren(summary, element('div', 'body', tree.element), output.element, menu.element);

  const render = (): void => {
    if (state === undefined) {
      return;
    }
    const reports = state.reports;
    menu.render(reports);
    patchChildren(summary, [
      ...renderSummary(state, view.filter, (status) => {
        view = { ...view, filter: status };
        post({ type: 'filter', status });
        render();
      }),
      ...renderReports(reports, menu.openFor, {
        act: (path, action) => {
          post({ type: 'report', path, action });
        },
        toggleMenu: (path, anchor) => {
          menu.toggle(path, anchor, reports);
        },
      }),
    ]);
    tree.render(state, view.filter, view.selected);
    output.render(state, view);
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
          render();
          return;
        case 'expand':
          tree.expandAll();
          return;
        case 'collapse':
          tree.collapseAll();
          return;
      }
    },
  };
}
