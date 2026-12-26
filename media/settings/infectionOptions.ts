import type { InfectionOptionsHostMessage, InfectionOptionsView, InfectionOptionsWebviewMessage } from '../../src/form/infectionProtocol';
import type { InfectionOptionKey } from '../../src/form/model/infectionFields';
import { element } from '../panel/dom';
import { folderPicker, footer, redraw, rowsWithHeadings, type RowActions } from './rows';

/** The «Infection Options» view's webview side: the Settings view's rows for `testo.infection.*` (spec S17, criteria 2–7). */
export interface InfectionOptions {
  receive(message: InfectionOptionsHostMessage): void;
}

type Post = (message: InfectionOptionsWebviewMessage) => void;

export function createInfectionOptions(container: HTMLElement, post: Post): InfectionOptions {
  post({ type: 'ready' });
  return {
    receive: (message) => {
      redraw(container, page(message.view, post));
    },
  };
}

function page(view: InfectionOptionsView, post: Post): HTMLElement {
  if (view.folders.length === 0) {
    return element('div', 'empty', 'Open a folder to edit its Infection options.');
  }
  const root = element('div', 'settings');
  if (view.folders.length > 1) {
    root.append(
      folderPicker(view.folders, view.folder, (uri) => {
        post({ type: 'chooseFolder', uri });
      }),
    );
  }
  const actions: RowActions<InfectionOptionKey> = {
    set: (key, value) => {
      // The view's rows are choices, a text and checkboxes: never a list.
      if (typeof value === 'string' || typeof value === 'boolean') {
        post({ type: 'set', key, value });
      }
    },
    // No row of the view has «Browse…».
    browse: () => undefined,
  };
  if (view.note !== undefined) {
    root.append(element('div', 'note', view.note));
  }
  root.append(
    ...rowsWithHeadings(view.rows, {}, actions),
    footer('Edit Infection Options…', () => {
      post({ type: 'allOptions' });
    }),
  );
  return root;
}
