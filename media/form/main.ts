import type { FormHostMessage, FormWebviewMessage } from '../../src/form/protocol';
import { createForm } from './form';

declare function acquireVsCodeApi(): { postMessage(message: FormWebviewMessage): void };

const vscode = acquireVsCodeApi();
const container = document.getElementById('form');
if (container !== null) {
  const form = createForm(container, (message) => {
    vscode.postMessage(message);
  });
  // The host is the only sender of messages to a webview.
  window.addEventListener('message', (event: MessageEvent<FormHostMessage>) => {
    form.receive(event.data);
  });
}
