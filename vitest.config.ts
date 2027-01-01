import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/diagnose.test.ts', 'node_modules/**'],
    testTimeout: 120000,
    hookTimeout: 60000,
  },
});
