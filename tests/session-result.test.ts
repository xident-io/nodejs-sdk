import { describe, it, expect } from 'vitest';
import { SessionResult } from '../src/responses/session-result.js';
import { SessionStatus } from '../src/enums.js';

describe('SessionResult', () => {
  describe('fromObject()', () => {
    it('should parse a complete session result', () => {
      // Mirrors the fields the GET /verify/v1/result/{token} DTO actually
      // returns — keyed by the xtk_ result token, no id/min_age/*_at.
      const result = SessionResult.fromObject({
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
      });

      expect(result.token).toBe('xtk_abc');
      expect(result.status).toBe(SessionStatus.Success);
      expect(result.livenessResult).toEqual({ passed: true });
      expect(result.ageResult).toEqual({ verified_bracket: 18, method: 'ml_fast' });
      expect(result.ocrResult).toEqual({ document_type: 'passport' });
      expect(result.faceMatchResult).toEqual({ match: true, distance: 0.15 });
      expect(result.ocrTaskId).toBe('task_123');
      expect(result.countryCode).toBe('DE');
      expect(result.regime).toBe('18');
      expect(result.requiredMethods).toEqual(['liveness', 'age']);
      expect(result.remainingAttempts).toBe(2);
      expect(result.createdAt).toBe('2026-01-01T00:00:00Z');
      expect(result.expiresAt).toBe('2026-01-01T00:10:00Z');
    });

    it('should handle minimal data with defaults', () => {
      const result = SessionResult.fromObject({});

      expect(result.token).toBe('');
      expect(result.status).toBe(SessionStatus.Pending);
      expect(result.livenessResult).toBeNull();
      expect(result.ageResult).toBeNull();
      expect(result.ocrResult).toBeNull();
      expect(result.faceMatchResult).toBeNull();
      expect(result.ocrTaskId).toBeNull();
      expect(result.countryCode).toBeNull();
      expect(result.remainingAttempts).toBeNull();
      expect(result.createdAt).toBe('');
    });

    it('should default to Pending for unknown status', () => {
      const result = SessionResult.fromObject({
        status: 'unknown_status',
      });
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

  describe('ageBracket()', () => {
    it('should return verified_bracket when present', () => {
      const result = SessionResult.fromObject({
        age_result: { verified_bracket: 18 },
      });
      expect(result.ageBracket()).toBe(18);
    });

    it('should fall back to estimated_age', () => {
      const result = SessionResult.fromObject({
        age_result: { estimated_age: 21 },
      });
      expect(result.ageBracket()).toBe(21);
    });

    it('should prefer verified_bracket over estimated_age', () => {
      const result = SessionResult.fromObject({
        age_result: { verified_bracket: 18, estimated_age: 25 },
      });
      expect(result.ageBracket()).toBe(18);
    });

    it('should return null when no age result', () => {
      const result = SessionResult.fromObject({});
      expect(result.ageBracket()).toBeNull();
    });

    it('should return null when age result has no bracket', () => {
      const result = SessionResult.fromObject({
        age_result: { method: 'ml_fast' },
      });
      expect(result.ageBracket()).toBeNull();
    });
  });

  describe('method()', () => {
    it('should return the method from age result', () => {
      const result = SessionResult.fromObject({
        age_result: { method: 'ml_fast' },
      });
      expect(result.method()).toBe('ml_fast');
    });

    it('should return null when no age result', () => {
      const result = SessionResult.fromObject({});
      expect(result.method()).toBeNull();
    });

    it('should return null when method is not in age result', () => {
      const result = SessionResult.fromObject({
        age_result: { verified_bracket: 18 },
      });
      expect(result.method()).toBeNull();
    });
  });
});
