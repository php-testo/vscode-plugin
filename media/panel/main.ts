import type { HostMessage, WebviewMessage } from '../../src/panel/protocol';
import { createPanel, modeOf } from './panel';

declare function acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };

const vscode = acquireVsCodeApi();
const container = document.getElementById('panel');
if (container !== null) {
  const panel = createPanel(
    container,
    (message) => {
      vscode.postMessage(message);
    },
    modeOf(container),
  );
  // The host is the only sender of messages to a webview.
  window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
    panel.receive(event.data);
  });
}
