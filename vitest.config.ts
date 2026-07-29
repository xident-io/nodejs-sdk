import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    include: ['tests/**/*.test.ts'],
    // Hide console output from tests that PASS — tests that deliberately drive
    // an error branch make the production code log its own warnings, and that
    // noise makes a green run look broken. A FAILING test still prints its logs
    // in full, which is why `true` was rejected: it hides them exactly when you
    // need them.
    silent: 'passed-only',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts'],
      thresholds: {
        statements: 95,
        branches: 90,
        functions: 95,
        lines: 95,
      },
    },
  },
});
