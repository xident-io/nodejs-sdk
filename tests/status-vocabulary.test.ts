import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SessionStatus, isTerminalStatus, normalizeStatus } from '../src/enums.js';
import { SessionResult } from '../src/responses/session-result.js';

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

  /**
   * Every word that this package knows, and what the two helpers say to it. The
   * API sends all of them but `claimed`, which it reports as `success`. The
   * four words of the review came later: until then they all read as
   * `pending`, so a site could not tell "a person is checking the document"
   * from "the visitor is not done yet", and waited for ever on a session that
   * was over.
   */
  it.each([
    ['pending', SessionStatus.Pending, 'waits'],
    ['in_progress', SessionStatus.InProgress, 'waits'],
    ['pending_tenant_review', SessionStatus.PendingTenantReview, 'waits'],
    ['awaiting_retake', SessionStatus.AwaitingRetake, 'waits'],
    ['success', SessionStatus.Success, 'over'],
    ['failed', SessionStatus.Failed, 'over'],
    ['canceled', SessionStatus.Canceled, 'over'],
    ['claimed', SessionStatus.Claimed, 'over'],
    ['expired', SessionStatus.Expired, 'over'],
    ['retaken', SessionStatus.Retaken, 'over'],
  ])('keeps the word %s of a result', (word, member, is) => {
    const result = SessionResult.fromObject({ status: word });

    expect(result.status).toBe(word);
    expect(member).toBe(word);
    expect(result.isPending()).toBe(is === 'waits');
    expect(result.isTerminal()).toBe(is === 'over');
    expect(isTerminalStatus(member)).toBe(is === 'over');
    // None of the new words is a pass or a refusal.
    expect(result.isVerified()).toBe(word === 'success');
    expect(result.isFailed()).toBe(word === 'failed');
  });

  it('has no word that the table above does not name', () => {
    expect([...new Set(Object.values(SessionStatus))].sort()).toEqual(
      ['awaiting_retake', 'canceled', 'claimed', 'expired', 'failed', 'in_progress', 'pending', 'pending_tenant_review', 'retaken', 'success'],
    );
  });

  it('reads a word that it does not know as pending', () => {
    const result = SessionResult.fromObject({ status: 'a_word_of_next_year' });

    expect(result.status).toBe(SessionStatus.Pending);
    expect(result.isPending()).toBe(true);
    expect(result.isTerminal()).toBe(false);
  });
});
