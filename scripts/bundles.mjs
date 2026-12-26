// What goes into dist/: read by esbuild.mjs to build it, and by the THIRD-PARTY-NOTICES test to know what ships.

/** Files copied as they are, `[from, to]`. */
export const copies = [
  // The PHP parser runs from two WebAssembly files that the bundle loads from its own directory.
  ['node_modules/web-tree-sitter/web-tree-sitter.wasm', 'dist/web-tree-sitter.wasm'],
  ['node_modules/tree-sitter-php/tree-sitter-php.wasm', 'dist/tree-sitter-php.wasm'],
  // The Testo panel's webview shows codicons from the font that ships with them.
  ['node_modules/@vscode/codicons/dist/codicon.css', 'dist/codicon.css'],
  ['node_modules/@vscode/codicons/dist/codicon.ttf', 'dist/codicon.ttf'],
];

/** esbuild options of each bundle, without the ones that depend on a production build. */
export const bundles = [
  {
    entryPoints: ['src/extension.ts'],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    outfile: 'dist/extension.js',
    external: ['vscode'],
    // web-tree-sitter is an ES module and reads import.meta.url, which a CommonJS bundle leaves empty.
    banner: { js: 'const __importMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
    define: { 'import.meta.url': '__importMetaUrl' },
  },
  // The Testo panel's webview script runs in the browser.
  {
    entryPoints: ['media/panel/main.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    outfile: 'dist/panel.js',
  },
  // The «Testo Run Configurations» form's webview script.
  {
    entryPoints: ['media/form/main.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    outfile: 'dist/form.js',
  },
  // The Settings view of the Testo sidebar.
  {
    entryPoints: ['media/settings/main.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    outfile: 'dist/settings.js',
  },
  // The «Mutant Diff» view of the Mutations container.
  {
    entryPoints: ['media/mutantDiff/main.ts'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    outfile: 'dist/mutantDiff.js',
  },
];
