import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const root = path.dirname(fileURLToPath(import.meta.url));

// Relative base so the static build works from any path (e.g. GitHub Pages project sites).
// Alias `fflate` to our pako-backed unzip: fflate's inflt throws "invalid distance" on
// Chrome 83 / Android System WebView (the `build:android` target). See src/lib/fflate-unzip.ts.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      fflate: path.resolve(root, 'src/lib/fflate-unzip.ts'),
    },
  },
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
});
