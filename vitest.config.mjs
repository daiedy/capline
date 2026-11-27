import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.test.{js,mjs}'],
    setupFiles: ['test/setup.mjs'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    // The tests that load a CAP model start node:sqlite, which prints an ExperimentalWarning into
    // every run. The warning has no code, so its type is the narrowest filter Node offers.
    execArgv: ['--disable-warning=ExperimentalWarning'],
  },
});
