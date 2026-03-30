import { describe, it, expect } from 'vitest';
import { SessionResult } from '../src/responses/session-result.js';
import { SessionStatus } from '../src/enums.js';

describe('SessionResult', () => {
  describe('fromObject()', () => {
    it('should parse a complete session result', () => {
      const result = SessionResult.fromObject({
        id: 'sess_abc',
        status: 'completed',
        liveness_result: { passed: true },
        age_result: { verified_bracket: 18, method: 'ml_fast' },
        ocr_result: { document_type: 'passport' },
        face_match_result: { match: true, distance: 0.15 },
        ocr_task_id: 'task_123',
        country_code: 'DE',
        regime: '18',
        min_age: 18,
        purpose: 'Age verification',
        external_user_id: 'user_456',
        required_methods: ['liveness', 'age'],
        remaining_attempts: 2,
        created_at: '2026-01-01T00:00:00Z',
        started_at: '2026-01-01T00:00:01Z',
        completed_at: '2026-01-01T00:00:10Z',
        expires_at: '2026-01-01T00:10:00Z',
      });

      expect(result.id).toBe('sess_abc');
      expect(result.status).toBe(SessionStatus.Completed);
      expect(result.livenessResult).toEqual({ passed: true });
      expect(result.ageResult).toEqual({ verified_bracket: 18, method: 'ml_fast' });
      expect(result.ocrResult).toEqual({ document_type: 'passport' });
      expect(result.faceMatchResult).toEqual({ match: true, distance: 0.15 });
      expect(result.ocrTaskId).toBe('task_123');
      expect(result.countryCode).toBe('DE');
      expect(result.regime).toBe('18');
      expect(result.minAge).toBe(18);
      expect(result.purpose).toBe('Age verification');
      expect(result.externalUserId).toBe('user_456');
      expect(result.requiredMethods).toEqual(['liveness', 'age']);
      expect(result.remainingAttempts).toBe(2);
      expect(result.createdAt).toBe('2026-01-01T00:00:00Z');
      expect(result.startedAt).toBe('2026-01-01T00:00:01Z');
      expect(result.completedAt).toBe('2026-01-01T00:00:10Z');
      expect(result.expiresAt).toBe('2026-01-01T00:10:00Z');
    });

    it('should handle minimal data with defaults', () => {
      const result = SessionResult.fromObject({});

      expect(result.id).toBe('');
      expect(result.status).toBe(SessionStatus.Pending);
      expect(result.livenessResult).toBeNull();
      expect(result.ageResult).toBeNull();
      expect(result.ocrResult).toBeNull();
      expect(result.faceMatchResult).toBeNull();
      expect(result.ocrTaskId).toBeNull();
      expect(result.countryCode).toBeNull();
      expect(result.minAge).toBeNull();
      expect(result.createdAt).toBe('');
    });

    it('should default to Pending for unknown status', () => {
      const result = SessionResult.fromObject({
        status: 'unknown_status',
      });
      expect(result.status).toBe(SessionStatus.Pending);
    });

    it('should parse all valid status values', () => {
      for (const status of ['pending', 'in_progress', 'completed', 'failed', 'canceled', 'claimed']) {
        const result = SessionResult.fromObject({ status });
        expect(result.status).toBe(status);
      }
    });
  });

  describe('isVerified()', () => {
    it('should return true for completed status', () => {
      const result = SessionResult.fromObject({ status: 'completed' });
      expect(result.isVerified()).toBe(true);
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
      const result = SessionResult.fromObject({ status: 'completed' });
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
      const result = SessionResult.fromObject({ status: 'completed' });
      expect(result.isPending()).toBe(false);
    });
  });

  describe('isTerminal()', () => {
    it('should return true for completed', () => {
      const result = SessionResult.fromObject({ status: 'completed' });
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
