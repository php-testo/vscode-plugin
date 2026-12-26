import type { InfectionOptionsHostMessage, InfectionOptionsWebviewMessage } from '../../src/form/infectionProtocol';
import type { SettingsHostMessage, SettingsWebviewMessage } from '../../src/form/sidebarProtocol';
import { createInfectionOptions } from './infectionOptions';
import { createSettings } from './settings';

// One script for the Settings view and «Infection Options» (spec S17): the page's root says which one it is.

declare function acquireVsCodeApi(): { postMessage(message: SettingsWebviewMessage | InfectionOptionsWebviewMessage): void };

const vscode = acquireVsCodeApi();
const post = (message: SettingsWebviewMessage | InfectionOptionsWebviewMessage): void => {
  vscode.postMessage(message);
};
const settingsRoot = document.getElementById('settings');
const infectionRoot = document.getElementById('infection-options');
// The host is the only sender of messages to a webview.
if (settingsRoot !== null) {
  const settings = createSettings(settingsRoot, post);
  window.addEventListener('message', (event: MessageEvent<SettingsHostMessage>) => {
    settings.receive(event.data);
  });
} else if (infectionRoot !== null) {
  const options = createInfectionOptions(infectionRoot, post);
  window.addEventListener('message', (event: MessageEvent<InfectionOptionsHostMessage>) => {
    options.receive(event.data);
  });
}
