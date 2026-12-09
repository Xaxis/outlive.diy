import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // PGlite boots a whole Postgres per suite, and the link-code stretch is
    // deliberately slow; both are seconds on a busy machine.
    testTimeout: 30_000,
  },
})
