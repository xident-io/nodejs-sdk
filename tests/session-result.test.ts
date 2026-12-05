import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SessionResult } from '../src/responses/session-result.js';
import { SessionStatus } from '../src/enums.js';

/**
 * The v1 tenant result contract (`data` of `GET /verify/v1/result/{token}`,
 * and every webhook's `data` field) is FROZEN and additive-only — see the api
 * repo's `internal/domain/domain/services/session_result_view.go` and memory
 * `v1-result-contract-frozen`. This fixture is a byte-for-byte copy of the
 * api repo's `testdata/tenant_result_v1.golden.json` (source commit
 * ef6ca50), not a hand-rolled approximation of the shape.
 */
const GOLDEN_PATH = join('tests', 'testdata', 'tenant_result_v1.golden.json');

function loadGolden(): Record<string, unknown> {
  return JSON.parse(readFileSync(GOLDEN_PATH, 'utf8')) as Record<string, unknown>;
}

describe('SessionResult', () => {
  describe('fromObject() — v1 golden fixture', () => {
    it('parses every field of the frozen v1 contract', () => {
      const result = SessionResult.fromObject(loadGolden());

      expect(result.token).toBe('xtk_golden0001');
      expect(result.status).toBe(SessionStatus.Success);
      expect(result.verified).toBe(true);
      expect(result.reason).toBe('');
      expect(result.verificationType).toBe('full');
      expect(result.ipCountry).toBe('DE');
      expect(result.externalUserId).toBe('cust-4711');

      expect(result.checks.liveness).toEqual({ performed: true, passed: true });
      expect(result.checks.age).toEqual({ performed: true, passed: true, gate: 21 });
      expect(result.checks.document).toEqual({
        performed: true,
        passed: true,
        documentType: 'passport',
        country: 'DE',
      });
      expect(result.checks.faceMatch).toEqual({ performed: true, passed: true });

      expect(result.createdAt).toBe('2026-08-03T10:00:00Z');
      expect(result.completedAt).toBe('2026-08-03T10:02:30Z');
      expect(result.expiresAt).toBe('2026-08-03T10:15:00Z');
    });

    it('derives the documented helper results from the golden fixture', () => {
      const result = SessionResult.fromObject(loadGolden());

      expect(result.isVerified()).toBe(true);
      expect(result.ageBracket()).toBe(21);
      expect(result.method()).toBe('full');
    });
  });

  describe('fromObject() — defaults on minimal data', () => {
    it('should handle minimal data with defaults', () => {
      const result = SessionResult.fromObject({});

      expect(result.token).toBe('');
      expect(result.status).toBe(SessionStatus.Pending);
      expect(result.verified).toBe(false);
      expect(result.reason).toBe('');
      expect(result.verificationType).toBeNull();
      expect(result.ipCountry).toBeNull();
      expect(result.externalUserId).toBeNull();
      expect(result.checks.liveness).toEqual({ performed: false, passed: false });
      expect(result.checks.age).toEqual({ performed: false, passed: false, gate: null });
      expect(result.checks.document).toEqual({
        performed: false,
        passed: false,
        documentType: null,
        country: null,
      });
      expect(result.checks.faceMatch).toEqual({ performed: false, passed: false });
      expect(result.createdAt).toBe('');
      expect(result.completedAt).toBeNull();
      expect(result.expiresAt).toBeNull();
    });

    it('should default to Pending for unknown status', () => {
      const result = SessionResult.fromObject({ status: 'unknown_status' });
      expect(result.status).toBe(SessionStatus.Pending);
    });

    it('should parse all valid status values', () => {
      for (const status of ['pending', 'in_progress', 'success', 'failed', 'canceled', 'claimed']) {
        const result = SessionResult.fromObject({ status });
        expect(result.status).toBe(status);
      }
    });

    // A deployment older than the July 2026 rename still sends "completed".
    // An SDK outlives a rollout window, so it must keep understanding it.
    it('should normalise a legacy "completed" status to success', () => {
      const result = SessionResult.fromObject({ status: 'completed' });
      expect(result.status).toBe(SessionStatus.Success);
      expect(result.isVerified()).toBe(true);
      expect(result.isTerminal()).toBe(true);
    });

    it('should carry the reason for a non-success terminal status', () => {
      const result = SessionResult.fromObject({
        status: 'failed',
        reason: 'age_below_threshold',
      });
      expect(result.isVerified()).toBe(false);
      expect(result.reason).toBe('age_below_threshold');
    });
  });

  describe('fromObject() — tolerance for a pre-v1 (OLD verbose) payload', () => {
    // Before this change the SDK carried a completely different blob-shaped
    // response: liveness_result/age_result/ocr_result/face_match_result plus
    // ocr_task_id/country_code/regime/required_methods/remaining_attempts, all
    // at the top level with no `checks` object at all. An SDK outlives the
    // deployment it was written against, so a caller pointed at an
    // old/self-hosted API must not get a thrown exception — it must still be
    // able to read `status` and call isVerified().
    const oldVerbosePayload = {
      token: 'xtk_abc',
      status: 'success',
      liveness_result: { passed: true },
      age_result: { verified_bracket: 18, method: 'ml_fast' },
      ocr_result: { document_type: 'passport' },
      face_match_result: { match: true, distance: 0.15 },
      ocr_task_id: 'task_123',
      country_code: 'DE',
      regime: '18',
      required_methods: ['liveness', 'age'],
      remaining_attempts: 2,
      created_at: '2026-01-01T00:00:00Z',
      expires_at: '2026-01-01T00:10:00Z',
    };

    it('does not throw and still exposes the core fields', () => {
      expect(() => SessionResult.fromObject(oldVerbosePayload)).not.toThrow();

      const result = SessionResult.fromObject(oldVerbosePayload);
      expect(result.token).toBe('xtk_abc');
      expect(result.status).toBe(SessionStatus.Success);
      expect(result.createdAt).toBe('2026-01-01T00:00:00Z');
      expect(result.expiresAt).toBe('2026-01-01T00:10:00Z');
    });

    it('isVerified() still works from status alone', () => {
      const result = SessionResult.fromObject(oldVerbosePayload);
      expect(result.isVerified()).toBe(true);
    });

    it('falls back to a zero-value checks object rather than crashing on the missing `checks` key', () => {
      const result = SessionResult.fromObject(oldVerbosePayload);
      expect(result.checks.liveness).toEqual({ performed: false, passed: false });
      expect(result.checks.age).toEqual({ performed: false, passed: false, gate: null });
      expect(result.checks.document).toEqual({
        performed: false,
        passed: false,
        documentType: null,
        country: null,
      });
      expect(result.checks.faceMatch).toEqual({ performed: false, passed: false });
      expect(result.ageBracket()).toBeNull();
      expect(result.method()).toBeNull();
    });
  });

  describe('fromObject() — malformed/partial `checks`', () => {
    it('tolerates a non-object `checks` value', () => {
      expect(() => SessionResult.fromObject({ checks: 'nonsense' })).not.toThrow();
      const result = SessionResult.fromObject({ checks: 'nonsense' });
      expect(result.checks.liveness).toEqual({ performed: false, passed: false });
    });

    it('tolerates a null `checks` value', () => {
      const result = SessionResult.fromObject({ checks: null });
      expect(result.checks.age).toEqual({ performed: false, passed: false, gate: null });
    });

    it('tolerates a partially-populated `checks` object (only liveness present)', () => {
      const result = SessionResult.fromObject({ checks: { liveness: { performed: true, passed: true } } });
      expect(result.checks.liveness).toEqual({ performed: true, passed: true });
      expect(result.checks.age).toEqual({ performed: false, passed: false, gate: null });
      expect(result.checks.document).toEqual({
        performed: false,
        passed: false,
        documentType: null,
        country: null,
      });
      expect(result.checks.faceMatch).toEqual({ performed: false, passed: false });
    });

    it('tolerates a non-object sub-check value (e.g. checks.age is a string)', () => {
      const result = SessionResult.fromObject({ checks: { age: 'nope' } });
      expect(result.checks.age).toEqual({ performed: false, passed: false, gate: null });
    });
  });

  describe('isVerified()', () => {
    it('should return true for success status', () => {
      const result = SessionResult.fromObject({ status: 'success' });
      expect(result.isVerified()).toBe(true);
    });

    // The deprecated alias must resolve to the CURRENT value: existing
    // consumer code comparing against it has to keep being correct, not just
    // keep compiling.
    it('should still match the deprecated Completed alias', () => {
      const result = SessionResult.fromObject({ status: 'success' });
      expect(SessionStatus.Completed).toBe(SessionStatus.Success);
      expect(result.status).toBe(SessionStatus.Completed);
    });

    it('should return false for other statuses', () => {
      for (const status of ['pending', 'in_progress', 'failed', 'canceled', 'claimed']) {
        const result = SessionResult.fromObject({ status });
        expect(result.isVerified()).toBe(false);
      }
    });

    it('is status-based, not the wire `verified` boolean', () => {
      // isVerified() must not be swayed by a self-contradictory payload —
      // status is the single source of truth server-side, `verified` is a
      // convenience mirror of it. A tenant should never be able to see
      // verified:true survive a non-success status.
      const result = SessionResult.fromObject({ status: 'failed', verified: true });
      expect(result.isVerified()).toBe(false);
    });
  });

  describe('isFailed()', () => {
    it('should return true for failed status', () => {
      const result = SessionResult.fromObject({ status: 'failed' });
      expect(result.isFailed()).toBe(true);
    });

    it('should return false for other statuses', () => {
      const result = SessionResult.fromObject({ status: 'success' });
      expect(result.isFailed()).toBe(false);
    });
  });

  describe('isPending()', () => {
    it('should return true for pending status', () => {
      const result = SessionResult.fromObject({ status: 'pending' });
      expect(result.isPending()).toBe(true);
    });

    it('should return true for in_progress status', () => {
      const result = SessionResult.fromObject({ status: 'in_progress' });
      expect(result.isPending()).toBe(true);
    });

    it('should return false for terminal statuses', () => {
      const result = SessionResult.fromObject({ status: 'success' });
      expect(result.isPending()).toBe(false);
    });
  });

  describe('isTerminal()', () => {
    it('should return true for success', () => {
      const result = SessionResult.fromObject({ status: 'success' });
      expect(result.isTerminal()).toBe(true);
    });

    it('should return true for failed', () => {
      const result = SessionResult.fromObject({ status: 'failed' });
      expect(result.isTerminal()).toBe(true);
    });

    it('should return true for canceled', () => {
      const result = SessionResult.fromObject({ status: 'canceled' });
      expect(result.isTerminal()).toBe(true);
    });

    it('should return true for claimed', () => {
      const result = SessionResult.fromObject({ status: 'claimed' });
      expect(result.isTerminal()).toBe(true);
    });

    it('should return false for pending', () => {
      const result = SessionResult.fromObject({ status: 'pending' });
      expect(result.isTerminal()).toBe(false);
    });

    it('should return false for in_progress', () => {
      const result = SessionResult.fromObject({ status: 'in_progress' });
      expect(result.isTerminal()).toBe(false);
    });
  });

  describe('a session started at 19 (the API stores min_age exactly)', () => {
    // Since 2026-11-16 the API stores min_age as sent and reports it as
    // checks.age.gate, whatever completed the session. A gate of 19 proves
    // 19 and nothing above it.
    function gate19(): SessionResult {
      const data = loadGolden();
      data['checks'] = {
        ...(data['checks'] as Record<string, unknown>),
        age: { performed: true, passed: true, gate: 19 },
      };
      return SessionResult.fromObject(data);
    }

    it('proves 19 and every age below it', () => {
      for (const age of [12, 18, 19]) expect(gate19().provesAge(age)).toBe(true);
    });

    it('does not prove 20 or 21', () => {
      expect(gate19().provesAge(20)).toBe(false);
      expect(gate19().provesAge(21)).toBe(false);
    });

    it('reports 19 as the minimum age proven', () => {
      expect(gate19().ageBracket()).toBe(19);
    });
  });

  describe('ageBracket()', () => {
    it('should return the gate when the age check passed', () => {
      const result = SessionResult.fromObject({
        checks: { age: { performed: true, passed: true, gate: 18 } },
      });
      expect(result.ageBracket()).toBe(18);
    });

    it('should return null when the age check was performed but did not pass', () => {
      const result = SessionResult.fromObject({
        checks: { age: { performed: true, passed: false, gate: 18 } },
      });
      expect(result.ageBracket()).toBeNull();
    });

    it('should return null when the age check was never performed', () => {
      const result = SessionResult.fromObject({});
      expect(result.ageBracket()).toBeNull();
    });

    it('should return null when checks.age is missing the gate', () => {
      const result = SessionResult.fromObject({
        checks: { age: { performed: true, passed: true } },
      });
      expect(result.ageBracket()).toBeNull();
    });
  });

  describe('method()', () => {
    it('should return the verification mode', () => {
      const result = SessionResult.fromObject({ verification_type: 'full' });
      expect(result.method()).toBe('full');
    });

    it('should return null when verification_type is absent', () => {
      const result = SessionResult.fromObject({});
      expect(result.method()).toBeNull();
    });
  });
});
