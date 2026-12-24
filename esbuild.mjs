import { copyFileSync, mkdirSync } from 'node:fs';
import * as esbuild from 'esbuild';
import { bundles, copies } from './scripts/bundles.mjs';

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

mkdirSync('dist', { recursive: true });
for (const [from, to] of copies) {
  copyFileSync(from, to);
}

const contexts = await Promise.all(
  bundles.map((options) =>
    esbuild.context({ ...options, sourcemap: !production, minify: production, logLevel: 'info' }),
  ),
);

for (const context of contexts) {
  if (watch) {
    await context.watch();
  } else {
    await context.rebuild();
    await context.dispose();
  }
}
