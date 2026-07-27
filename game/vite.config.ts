/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Vertical-slice web build. `base: './'` keeps asset paths relative so the same
// dist/ drops cleanly into a Capacitor/WebView shell for the Android wrap.
export default defineConfig({
  base: './',
  build: { target: 'es2022', outDir: 'dist' },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
