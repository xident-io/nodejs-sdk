import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SessionStatus, isTerminalStatus, normalizeStatus } from '../src/enums.js';

/**
 * The API renamed the pass verdict from "completed" to "success" and dropped
 * the British "cancelled" from the browser callback. This SDK kept the old
 * vocabulary and so reported every verified user as unverified.
 *
 * The api repo has a guard for this, but it walks only the api module and is
 * structurally incapable of seeing a sibling repo — which is exactly how all
 * seven SDKs missed the rename. There is no CI spanning the eight repos, so
 * each one needs its own copy.
 */

/** The value the pass verdict carried before July 2026. */
const LEGACY_SUCCESS = 'completed';

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (path.endsWith('.ts') && !path.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

/**
 * Strip comments so the literal check does not flag the docblock that
 * explains the rename. The spelling check deliberately runs on the raw text
 * instead — stale prose is a real defect, and a "British spelling" note in a
 * comment is precisely what misled integrators here.
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('status vocabulary', () => {
  // examples/ is shipped documentation — an integrator copies it verbatim, so
  // a stale comparison there is as harmful as one in the library.
  const files = [...sourceFiles('src'), ...sourceFiles('examples')];

  it('scans a non-zero number of files', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('never uses the British "cancelled"', () => {
    const offenders = files.filter((f) => readFileSync(f, 'utf8').includes('cancelled'));
    expect(
      offenders,
      'the API uses "canceled" on every surface, including the browser callback',
    ).toEqual([]);
  });

  it('never hardcodes the retired "completed" literal', () => {
    // The face 2FA CHALLENGE vocabulary is a different wire enum where
    // "completed" is the genuine current terminal value (the API's
    // Face2FAStatusCompleted) — only the SESSION verdict was renamed to
    // "success". Exempt exactly the file that defines that enum, so any
    // other reappearance of the literal still fails.
    const exempt = [join('src', 'responses', 'face-2fa-status.ts')];
    const offenders = files.filter((f) => {
      if (exempt.some((e) => f.endsWith(e))) return false;
      const code = stripComments(readFileSync(f, 'utf8'));
      // The one legitimate occurrence is the constant naming the legacy wire
      // value so normalizeStatus can map it forward.
      const withoutLegacyConst = code.replace(/const LEGACY_SUCCESS = '[^']*';/, '');
      return /['"]completed['"]/.test(withoutLegacyConst);
    });
    expect(offenders, 'the pass verdict is "success"').toEqual([]);
  });

  it('exposes the current wire values', () => {
    expect(SessionStatus.Success).toBe('success');
    expect(SessionStatus.Canceled).toBe('canceled');
    // No member may still carry the retired literal.
    expect(Object.values(SessionStatus)).not.toContain(LEGACY_SUCCESS);
  });

  it('normalises the legacy value and rejects nonsense', () => {
    expect(normalizeStatus(LEGACY_SUCCESS)).toBe(SessionStatus.Success);
    expect(normalizeStatus('success')).toBe(SessionStatus.Success);
    expect(normalizeStatus('nope')).toBeNull();
  });

  it('treats success as terminal', () => {
    expect(isTerminalStatus(SessionStatus.Success)).toBe(true);
  });
});
