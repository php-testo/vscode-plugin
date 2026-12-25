import type { SettingsHostMessage, SettingsWebviewMessage } from '../../src/form/sidebarProtocol';
import { createSettings } from './settings';

declare function acquireVsCodeApi(): { postMessage(message: SettingsWebviewMessage): void };

const vscode = acquireVsCodeApi();
const container = document.getElementById('settings');
if (container !== null) {
  const settings = createSettings(container, (message) => {
    vscode.postMessage(message);
  });
  // The host is the only sender of messages to a webview.
  window.addEventListener('message', (event: MessageEvent<SettingsHostMessage>) => {
    settings.receive(event.data);
  });
}
