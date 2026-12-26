import { SIDEBAR_FIELDS, type SidebarKey, type SidebarRow, type SidebarSection, type SidebarValue } from './model/sidebarFields';

/** A workspace folder the Settings view can show. */
export interface SettingsFolder {
  readonly uri: string;
  readonly name: string;
}

/** A preset the «Preset» dropdown lists (spec S14, criterion 9). */
export interface SettingsPreset {
  /** The file's path relative to its folder: the entry's value and tooltip. */
  readonly relativePath: string;
  readonly name: string;
}

/** Everything the Settings view draws (spec S12, criteria 19–24; S14, criteria 9, 10, 13, 15–24). */
export interface SettingsView {
  /** Every workspace folder; the picker shows when there are two or more (`S12:` criterion 20). */
  readonly folders: readonly SettingsFolder[];
  /** The URI of the folder shown. */
  readonly folder: string;
  /** The folder's presets by name, listed after «Default». */
  readonly presets: readonly SettingsPreset[];
  /** The relative path of the preset shown; empty while «Default» is shown. */
  readonly preset: string;
  readonly rows: readonly SidebarRow[];
  /** What a heading says under it, such as the Filter hint on «Default» (criterion 23). */
  readonly notes: Readonly<Partial<Record<SidebarSection, string>>>;
  /** The shown preset differs from its file: «Save» is enabled (criterion 13). */
  readonly edited: boolean;
  /** The shown preset's file changed on disk while it was edited: «Reload» is offered (criterion 18). */
  readonly changedOnDisk: boolean;
  /** Why the last Save, Save As… or Delete failed (criterion 19). */
  readonly error?: string;
}

/** A message from the extension to the Settings view's webview. */
export interface SettingsHostMessage {
  readonly type: 'view';
  readonly view: SettingsView;
}

/** The fields whose row has «Browse…». */
export type BrowseKey = Extract<SidebarKey, 'php' | 'config'>;

/** The buttons of the shown preset (criteria 13, 15, 16, 18). */
export type PresetAction = 'save' | 'saveAs' | 'delete' | 'reload';

/**
 * A message from the Settings view's webview: `ready` to get the view, a folder, a preset, an edit, Browse…, «All
 * options…» or a button of the shown preset.
 */
export type SettingsWebviewMessage =
  | { readonly type: 'ready' | 'allOptions' | PresetAction }
  | { readonly type: 'chooseFolder'; readonly uri: string }
  | { readonly type: 'choosePreset'; readonly preset: string }
  | { readonly type: 'set'; readonly key: SidebarKey; readonly value: SidebarValue }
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
    case 'save':
    case 'saveAs':
    case 'delete':
    case 'reload':
      return { type: message['type'] };
    case 'chooseFolder': {
      const uri = message['uri'];
      return typeof uri === 'string' ? { type: 'chooseFolder', uri } : undefined;
    }
    case 'choosePreset': {
      const preset = message['preset'];
      return typeof preset === 'string' ? { type: 'choosePreset', preset } : undefined;
    }
    case 'set': {
      const key = SIDEBAR_FIELDS.find((field) => field.key === message['key'])?.key;
      const field = message['value'];
      return key !== undefined && isSidebarValue(field) ? { type: 'set', key, value: field } : undefined;
    }
    case 'browse': {
      const key = message['key'];
      return key === 'php' || key === 'config' ? { type: 'browse', key } : undefined;
    }
    default:
      return undefined;
  }
}

function isSidebarValue(value: unknown): value is SidebarValue {
  return typeof value === 'string' || typeof value === 'boolean' || (Array.isArray(value) && value.every((entry) => typeof entry === 'string'));
}
