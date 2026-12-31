import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // Theme modules import each other through the theme's import map.
      '@theme/global': path('./tests/stubs/theme-global.ts'),
      '@theme/price-range': path('./theme/assets/price-range.js'),
      '@theme/keeb': path('./theme/assets/keeb.js'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
  },
});
