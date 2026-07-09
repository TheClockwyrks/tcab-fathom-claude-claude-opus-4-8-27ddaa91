import { defineConfig } from 'vite';

// Relative base so the build runs from any sub-path (see specs/assets.md).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
