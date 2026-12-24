import { defineConfig } from '@vscode/test-cli';

// Built-in extensions that activate at start-up and held the extension host for seconds at a time, so VS Code
// logged it unresponsive before Testo even activated (#529); no test needs them. --disable-extensions would make
// VS Code ignore this list, and the test instance has no other extension installed.
const launchArgs = [
  ...[
    'vscode.git',
    'vscode.git-base',
    'vscode.github',
    'vscode.github-authentication',
    'vscode.emmet',
    'vscode.merge-conflict',
    'vscode.typescript-language-features',
    'vscode.json-language-features',
    'vscode.configuration-editing',
    'TypeScriptTeam.jsts-chat-features',
  ].flatMap((id) => ['--disable-extension', id]),
];
const mocha = { ui: 'bdd', timeout: 120000 };

export default defineConfig([
  { label: 'testo', files: 'out/test/extension/**/*.test.js', workspaceFolder: './test/fixtures/workspace', launchArgs, mocha },
  // A PHP project without Testo: Testo stays hidden until a testo.php appears (#516).
  { label: 'plain', files: 'out/test/extension/**/*.plain.js', workspaceFolder: './test/fixtures/plain-php', launchArgs, mocha },
]);
