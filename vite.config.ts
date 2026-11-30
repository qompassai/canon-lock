import { defineConfig } from 'vite';

// Plain Vite + TypeScript. No framework is baked into the cell: the
// concept app that lands on this starter tree brings its own UI layer.
export default defineConfig({
  server: { port: 5173 },
  build: { outDir: 'dist', sourcemap: true },
});
