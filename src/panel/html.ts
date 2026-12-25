import { randomBytes } from 'node:crypto';

/** The addresses a page load needs, as webview URIs. */
export interface PanelPage {
  /** The webview's `cspSource`. */
  readonly cspSource: string;
  readonly nonce: string;
  readonly script: string;
  readonly styles: readonly string[];
  /** The id of the element the script draws into; `panel` unless given. */
  readonly root?: string;
  /** What the panel page shows: the sidebar's `tests` or the bottom `output`; the whole run when not given. */
  readonly mode?: 'tests' | 'output';
}

/** The webview's page: no inline code, the script allowed by its nonce only (criterion 45). */
export function panelHtml(page: PanelPage): string {
  const source = page.cspSource;
  const policy =
    `default-src 'none'; script-src 'nonce-${page.nonce}'; style-src ${source}; font-src ${source}; img-src ${source}`;
  const styles = page.styles.map((href) => `  <link rel="stylesheet" href="${escape(href)}">`).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${escape(policy)}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
${styles}
</head>
<body>
  <div id="${escape(page.root ?? 'panel')}"${page.mode === undefined ? '' : ` data-mode="${page.mode}"`}></div>
  <script nonce="${escape(page.nonce)}" src="${escape(page.script)}"></script>
</body>
</html>
`;
}

/** A fresh nonce for one page load. */
export function newNonce(): string {
  return randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '').padEnd(32, '0').slice(0, 32);
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
