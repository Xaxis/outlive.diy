import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // PGlite boots a whole Postgres per suite, and the link-code stretch is
    // deliberately slow; both are seconds on a busy machine. The boot happens
    // in each file's first beforeEach, so the hook needs the same room: at
    // the default ten seconds the first test of a file failed whenever the
    // machine was loaded, before it had asserted anything.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
