import type { MutantDiffHostMessage, MutantDiffPageMessage } from '../../src/testo/infection/mutantDiffPage';
import { createMutantDiff } from './mutantDiff';

declare function acquireVsCodeApi(): { postMessage(message: MutantDiffPageMessage): void };

const vscode = acquireVsCodeApi();
const container = document.getElementById('mutantDiff');
if (container !== null) {
  const page = createMutantDiff(container);
  // The host is the only sender of messages to a webview.
  window.addEventListener('message', (event: MessageEvent<MutantDiffHostMessage>) => {
    page.receive(event.data);
  });
  vscode.postMessage({ type: 'ready' });
}
