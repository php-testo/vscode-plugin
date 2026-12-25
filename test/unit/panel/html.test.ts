import { describe, expect, it } from 'vitest';
import { newNonce, panelHtml } from '../../../src/panel/html';

const page = panelHtml({
  cspSource: 'https://file+.vscode-resource.vscode-cdn.net',
  nonce: 'abc123',
  script: 'https://res/dist/panel.js',
  styles: ['https://res/dist/codicon.css', 'https://res/media/panel/panel.css'],
});

describe('panelHtml', () => {
  it('sets the content security policy of the spec, with the nonce of this load', () => {
    expect(page).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-abc123'; ` +
        `style-src https://file+.vscode-resource.vscode-cdn.net; font-src https://file+.vscode-resource.vscode-cdn.net; ` +
        `img-src https://file+.vscode-resource.vscode-cdn.net">`,
    );
  });

  it('loads the script with the nonce and each style sheet', () => {
    expect(page).toContain('<script nonce="abc123" src="https://res/dist/panel.js"></script>');
    expect(page).toContain('<link rel="stylesheet" href="https://res/dist/codicon.css">');
    expect(page).toContain('<link rel="stylesheet" href="https://res/media/panel/panel.css">');
  });

  it("names the page's mode on the root element, and leaves it out when none is given (S12)", () => {
    expect(panelHtml({ cspSource: 'a', nonce: 'n', script: 's', styles: [], mode: 'tests' })).toContain('<div id="panel" data-mode="tests"></div>');
    expect(page).toContain('<div id="panel"></div>');
  });

  it('escapes what it puts in attributes', () => {
    expect(panelHtml({ cspSource: 'a', nonce: 'n', script: 'x"><b', styles: [] })).toContain('src="x&quot;&gt;&lt;b"');
  });
});

describe('newNonce', () => {
  it('differs per call and holds only letters and digits', () => {
    const first = newNonce();

    expect(first).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(newNonce()).not.toBe(first);
  });
});
