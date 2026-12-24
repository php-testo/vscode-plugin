import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));
const happyDomVersion = (
  JSON.parse(readFileSync(`${root}node_modules/happy-dom/package.json`, 'utf8')) as { version: string }
).version;

export default defineConfig({
  resolve: {
    // Vitest looks a test file's `@vitest-environment <name>` up as the module `vitest-environment-<name>`.
    alias: { 'vitest-environment-testo-happy-dom': `${root}test/unit/environment/happyDom.mts` },
  },
  test: {
    include: ['test/unit/**/*.test.ts'],
    globalSetup: ['test/unit/environment/bundleHappyDom.mts'],
    environmentOptions: {
      happyDomBundle: `${root}node_modules/.cache/testo-vitest/happy-dom-${happyDomVersion}.cjs`,
    },
  },
});
