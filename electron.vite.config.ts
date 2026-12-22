import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      rollupOptions: { input: 'src/main/index.ts' },
      // Everything ends up in out/, so the installer doesn't need node_modules.
      externalizeDeps: false,
      license: { fileName: 'licenses.md' },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: 'src/preload/index.ts',
        // Sandboxed preload scripts have to be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    // Less script for the window to keep in memory.
    // Images stay files, because the page's policy blocks ones that are part of the script.
    build: { minify: true, assetsInlineLimit: 0, license: { fileName: 'licenses.md' } },
    // The one that colors code loads each language when it's needed, which needs modules.
    worker: { format: 'es' },
    // Otherwise the dev server only finds out what the worker needs once it runs, and replaces it while it loads.
    optimizeDeps: { entries: ['index.html', 'colors.worker.ts'] },
    plugins: [
      react(),
      {
        // Hot reload needs an inline script and a websocket. Only the dev server gets them.
        name: 'dev-csp',
        apply: 'serve',
        transformIndexHtml: (html) =>
          html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'; connect-src 'self' ws:"),
      },
    ],
  },
})
