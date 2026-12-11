import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the SPA into web/dist, which the Nest app serves (the kit's `bootstrap` handles the SPA
// fallback). The SPA reads its runtime settings from /config.json, so one build runs anywhere.
const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  publicDir: false,
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom', '@tanstack/react-query'] },
  build: { outDir: 'dist', emptyOutDir: true },
});
