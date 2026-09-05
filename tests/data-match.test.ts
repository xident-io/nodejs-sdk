import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SessionResult } from '../src/responses/session-result';

/**
 * checks.data_match is OPTIONAL on the wire (sent since 2026-09-05). Two
 * fixtures pin both states: the base golden has no data_match key and must
 * parse to null; the data_match golden has it and must parse in full.
 */
const load = (name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'testdata', name), 'utf8')) as Record<string, unknown>;

describe('checks.dataMatch', () => {
  it('is null on the base golden (absent means not performed)', () => {
    const result = SessionResult.fromObject(load('tenant_result_v1.golden.json'));
    expect(result.checks.dataMatch).toBeNull();
  });

  it('is parsed in full from its golden', () => {
    const result = SessionResult.fromObject(load('tenant_result_v1_data_match.golden.json'));
    const dm = result.checks.dataMatch;
    expect(dm).not.toBeNull();
    expect(dm?.performed).toBe(true);
    expect(dm?.passed).toBe(false);
    expect(dm?.fields).toEqual({
      firstName: 'match',
      lastName: null,
      dateOfBirth: 'mismatch',
      documentNumber: null,
      nationality: null,
    });
    // Report policy: a mismatch and a successful verification coexist.
    expect(result.verified).toBe(true);
  });

  it('maps an unknown outcome to null and tolerates a malformed object', () => {
    const result = SessionResult.fromObject({
      token: 'xtk_x',
      status: 'success',
      checks: { data_match: { performed: true, passed: false, fields: { first_name: 'maybe', last_name: 'match' } } },
    });
    expect(result.checks.dataMatch?.fields.firstName).toBeNull();
    expect(result.checks.dataMatch?.fields.lastName).toBe('match');

    const junk = SessionResult.fromObject({ token: 'xtk_x', status: 'success', checks: { data_match: 'nope' } });
    expect(junk.checks.dataMatch).toBeNull();
  });
});
