import { createRequire } from 'node:module';
import { populateGlobal, type Environment } from 'vitest/runtime';
import { bundlePathOf } from './bundleHappyDom.mjs';

interface HappyDomWindow {
  readonly happyDOM: { abort(): Promise<void> };
  close(): void;
}

interface HappyDomBundle {
  readonly GlobalWindow: new (options: object) => HappyDomWindow;
}

/**
 * Vitest's `happy-dom` environment, loading happy-dom from the bundle `bundleHappyDom.mts` builds. Name it in a test
 * file as `// @vitest-environment testo-happy-dom` (`vitest.config.mts` maps the name to this file).
 */
const environment: Environment = {
  name: 'happy-dom',
  viteEnvironment: 'client',
  setup(global: typeof globalThis, options) {
    const bundle = bundlePathOf(options);
    const { GlobalWindow } = createRequire(bundle)(bundle) as HappyDomBundle;
    const window = new GlobalWindow({
      console: global.console,
      url: 'http://localhost:3000',
      settings: { disableErrorCapturing: true },
    });
    // The same globals as vitest's own happy-dom environment.
    const { keys, originals } = populateGlobal(global, window, {
      bindFunctions: true,
      additionalKeys: [
        'Request',
        'Response',
        'MessagePort',
        'fetch',
        'Headers',
        'AbortController',
        'AbortSignal',
        'URL',
        'URLSearchParams',
        'FormData',
      ],
    });
    return {
      async teardown(global: object): Promise<void> {
        await window.happyDOM.abort();
        window.close();
        keys.forEach((key) => Reflect.deleteProperty(global, key));
        originals.forEach((descriptor, key) => {
          Object.defineProperty(global, key, descriptor);
        });
      },
    };
  },
};

export default environment;
