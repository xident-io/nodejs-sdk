import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

/**
 * Fails a release whose git tag disagrees with package.json's `version`.
 *
 * Unlike go-sdk (no manifest — the git tag IS the version, resolved by `go
 * get` straight from git), this package has a manifest that is the single
 * source of truth (`package.json`, injected into the bundle at build time —
 * see config.ts / tsup.config.ts). So this guard exists for a narrower but
 * still real failure mode: cutting a tag that doesn't match what was
 * actually published to npm, e.g. a forgotten `npm version` bump or a
 * re-tagged commit.
 *
 * The tag is INJECTED via the environment rather than read from git here —
 * `.github/workflows/release.yml` hands it over as
 * XIDENT_RELEASE_VERSION on a tag push (github.ref_name needs no git
 * history, so the default shallow checkout is enough). Outside a release the
 * variable is unset and there is no tag to compare against yet, so the guard
 * is skipped rather than failing every normal `npm test` run.
 */
describe('release version guard', () => {
  const tag = process.env['XIDENT_RELEASE_VERSION'];

  it.skipIf(!tag)('package.json version matches the release tag', () => {
    const want = (tag as string).replace(/^v/, '');
    expect(pkg.version).toBe(want);
  });
});
