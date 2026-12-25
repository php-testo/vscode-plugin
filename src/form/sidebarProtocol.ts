import { SIDEBAR_FIELDS, type SidebarKey, type SidebarRow } from './model/sidebarFields';

/** A workspace folder the Settings view can show. */
export interface SettingsFolder {
  readonly uri: string;
  readonly name: string;
}

/** Everything the Settings view draws (spec S12, criteria 19–24). */
export interface SettingsView {
  /** Every workspace folder; the picker shows when there are two or more (criterion 20). */
  readonly folders: readonly SettingsFolder[];
  /** The URI of the folder shown. */
  readonly folder: string;
  readonly rows: readonly SidebarRow[];
}

/** A message from the extension to the Settings view's webview. */
export interface SettingsHostMessage {
  readonly type: 'view';
  readonly view: SettingsView;
}

/** The fields whose row has «Browse…». */
export type BrowseKey = Extract<SidebarKey, 'php' | 'config'>;

/** A message from the Settings view's webview: `ready` to get the view, a folder, an edit, Browse… or «All options…». */
export type SettingsWebviewMessage =
  | { readonly type: 'ready' | 'allOptions' }
  | { readonly type: 'chooseFolder'; readonly uri: string }
  | { readonly type: 'set'; readonly key: SidebarKey; readonly value: string | boolean }
  | { readonly type: 'browse'; readonly key: BrowseKey };

/** The message the webview posted, checked; undefined when it is not one the protocol knows. */
export function parseSettingsMessage(value: unknown): SettingsWebviewMessage | undefined {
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
      const key = SIDEBAR_FIELDS.find((field) => field.key === message['key'])?.key;
      const field = message['value'];
      return key !== undefined && (typeof field === 'string' || typeof field === 'boolean') ? { type: 'set', key, value: field } : undefined;
    }
    case 'browse': {
      const key = message['key'];
      return key === 'php' || key === 'config' ? { type: 'browse', key } : undefined;
    }
    default:
      return undefined;
  }
}
