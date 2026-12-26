import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Fails the build if the scramble worker would load the app itself. That crashes the worker, and the
 * published site then has no scrambles even though the development server works.
 */
function checkScrambleWorker(): Plugin {
  return {
    name: 'check-scramble-worker',
    generateBundle(_, bundle) {
      const worker = Object.values(bundle).find(
        (file) => file.type === 'chunk' && file.name.startsWith('search-worker-entry'),
      );
      if (!worker) this.error('The scramble worker is missing from the build.');
      const seen = new Set<string>();
      const visit = (name: string) => {
        const file = bundle[name];
        if (seen.has(name) || file?.type !== 'chunk') return;
        seen.add(name);
        if (file.isEntry) this.error(`The scramble worker would load the app (${name}) and crash.`);
        [...file.imports, ...file.dynamicImports].forEach(visit);
      };
      visit(worker.fileName);
    },
  };
}

export default defineConfig({
  plugins: [react(), checkScrambleWorker()],
  resolve: {
    alias: {
      'smartcube-web-bluetooth': fileURLToPath(
        new URL('./vendor/smartcube-web-bluetooth/src/index.ts', import.meta.url),
      ),
    },
  },
  // cubing.js starts its own scramble worker; pre-bundling it in dev breaks the worker's path.
  optimizeDeps: { exclude: ['cubing'] },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Preloading adds page-only code to files the worker also runs.
    modulePreload: false,
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'preload-helper', test: /vite[\\/]preload-helper/ }] } },
    },
  },
  // Finding solutions takes a while when everything is tested at once.
  test: { include: ['src/**/*.test.ts'], testTimeout: 20_000 },
});
