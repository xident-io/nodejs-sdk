import { defineConfig } from 'tsup';
import { version } from './package.json';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs', 'esm'],
  // The single source of truth for the SDK version is package.json. It is
  // substituted in at build time rather than imported at runtime: importing
  // package.json would inline the whole manifest into dist, and `rootDir` is
  // src/, so the declaration build would reject a file outside it.
  define: {
    __XIDENT_SDK_VERSION__: JSON.stringify(version),
  },
  dts: true,
  clean: true,
  splitting: false,
  sourcemap: true,
  outExtension({ format }) {
    return {
      js: format === 'cjs' ? '.cjs' : '.mjs',
    };
  },
});
