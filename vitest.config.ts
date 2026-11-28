import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./tests/globalSetup.mjs'],
    testTimeout: 20000,
    hookTimeout: 60000,
    fileParallelism: false,
    pool: 'forks',
  },
});
