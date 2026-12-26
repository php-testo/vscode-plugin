import { isInfectionOptionKey, type InfectionOptionKey, type InfectionOptionRow } from './model/infectionFields';
import type { SettingsFolder } from './sidebarProtocol';

/** Everything the «Infection Options» view draws (spec S17, criteria 2, 3, 5). */
export interface InfectionOptionsView {
  /** Every workspace folder; the picker shows when there are two or more (criterion 3). */
  readonly folders: readonly SettingsFolder[];
  /** The URI of the folder shown. */
  readonly folder: string;
  readonly rows: readonly InfectionOptionRow[];
  /** Above the rows while the folder's active preset is not «Default» (criterion 8). */
  readonly note?: string;
}

/** A message from the extension to the view's webview. */
export interface InfectionOptionsHostMessage {
  readonly type: 'view';
  readonly view: InfectionOptionsView;
}

/** A message from the view's webview: `ready` to get the view, a folder, an edit, or «Edit Infection Options…». */
export type InfectionOptionsWebviewMessage =
  | { readonly type: 'ready' | 'allOptions' }
  | { readonly type: 'chooseFolder'; readonly uri: string }
  | { readonly type: 'set'; readonly key: InfectionOptionKey; readonly value: string | boolean };

/** The message the webview posted, checked; undefined when it is not one the protocol knows. */
export function parseInfectionOptionsMessage(value: unknown): InfectionOptionsWebviewMessage | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const message = value as Record<string, unknown>;
  switch (message['type']) {
    case 'ready':
    case 'allOptions':
      return { type: message['type'] };
    case 'chooseFolder': {
      const uri = message['uri'];
      return typeof uri === 'string' ? { type: 'chooseFolder', uri } : undefined;
    }
    case 'set': {
      const key = message['key'];
      const field = message['value'];
      return isInfectionOptionKey(key) && (typeof field === 'string' || typeof field === 'boolean') ? { type: 'set', key, value: field } : undefined;
    }
    default:
      return undefined;
  }
}
