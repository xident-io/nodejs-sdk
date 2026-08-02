import { defineConfig } from 'vitest/config';
import { version } from './package.json';

export default defineConfig({
  // Mirrors the `define` in tsup.config.ts so `__XIDENT_SDK_VERSION__` resolves
  // under test exactly as it does in a published bundle — and from the same
  // source, package.json, so a test asserting the version asserts the shipped one.
  define: {
    __XIDENT_SDK_VERSION__: JSON.stringify(version),
  },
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
      // src/index.ts used to be excluded. It is the package's entire public
      // surface — a barrel of re-exports — so excluding it hid the one thing
      // consumers actually depend on: that every documented name resolves.
      // tests/index.test.ts covers it instead.
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
});
