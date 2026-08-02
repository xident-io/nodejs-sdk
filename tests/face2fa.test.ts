import { describe, it, expect } from 'vitest';
import { Xident } from '../src/client.js';
import { Face2FAChallenge } from '../src/responses/face-2fa-challenge.js';
import { Face2FAEnrollment } from '../src/responses/face-2fa-enrollment.js';
import { Face2FAStatus } from '../src/responses/face-2fa-status.js';
import { NotFoundError } from '../src/errors/index.js';
import { MockTransport } from './helpers/mock-transport.js';

function createClient(mock: MockTransport): Xident {
  return new Xident('sk_test_abc', { transport: mock.fetch });
}

const IMAGE = Buffer.from('fake-image-bytes').toString('base64');

describe('Face2FA', () => {
  describe('register()', () => {
    it('should POST to /2fa/register and return Face2FAChallenge', async () => {
      const mock = new MockTransport();
      mock.queueResponse(201, {
        success: true,
        data: { challenge_id: 'ch_abc123', status: 'processing' },
      });

      const client = createClient(mock);
      const challenge = await client.face2fa.register({
        user_id: 'user_123',
        image: IMAGE,
      });

      expect(challenge).toBeInstanceOf(Face2FAChallenge);
      expect(challenge.challengeId).toBe('ch_abc123');
      expect(challenge.status).toBe('processing');
      expect(mock.lastRequest?.url).toContain('/verify/v1/2fa/register');
      expect(mock.lastRequest?.method).toBe('POST');
    });

    it('should send user_id and image in the body', async () => {
      const mock = new MockTransport();
      mock.queueResponse(201, {
        success: true,
        data: { challenge_id: 'ch_1', status: 'processing' },
      });

      const client = createClient(mock);
      await client.face2fa.register({ user_id: 'user_9', image: IMAGE });

      const body = JSON.parse(mock.lastRequest?.body ?? '{}');
      expect(body.user_id).toBe('user_9');
      expect(body.image).toBe(IMAGE);
    });

    it('should throw on empty user_id without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(
        client.face2fa.register({ user_id: '', image: IMAGE }),
      ).rejects.toThrow('user_id cannot be empty');
      expect(mock.requestCount).toBe(0);
    });

    it('should throw on empty image without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(
        client.face2fa.register({ user_id: 'user_1', image: '' }),
      ).rejects.toThrow('image cannot be empty');
      expect(mock.requestCount).toBe(0);
    });
  });

  describe('verify()', () => {
    it('should POST to /2fa/verify and return Face2FAChallenge', async () => {
      const mock = new MockTransport();
      mock.queueResponse(201, {
        success: true,
        data: { challenge_id: 'ch_v1', status: 'processing' },
      });

      const client = createClient(mock);
      const challenge = await client.face2fa.verify({
        user_id: 'user_123',
        image: IMAGE,
      });

      expect(challenge).toBeInstanceOf(Face2FAChallenge);
      expect(challenge.challengeId).toBe('ch_v1');
      expect(challenge.status).toBe('processing');
      expect(mock.lastRequest?.url).toContain('/verify/v1/2fa/verify');
      expect(mock.lastRequest?.method).toBe('POST');

      const body = JSON.parse(mock.lastRequest?.body ?? '{}');
      expect(body.user_id).toBe('user_123');
      expect(body.image).toBe(IMAGE);
    });

    it('should throw on empty params without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(
        client.face2fa.verify({ user_id: '', image: IMAGE }),
      ).rejects.toThrow('user_id cannot be empty');
      await expect(
        client.face2fa.verify({ user_id: 'u', image: '' }),
      ).rejects.toThrow('image cannot be empty');
      expect(mock.requestCount).toBe(0);
    });
  });

  describe('getStatus()', () => {
    it('should GET /2fa/status/{id} and parse a processing challenge', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'ch_abc',
        kind: 'verify',
        status: 'processing',
        passed: null,
        expires_at: '2026-08-02T12:00:00Z',
      });

      const client = createClient(mock);
      const status = await client.face2fa.getStatus('ch_abc');

      expect(status).toBeInstanceOf(Face2FAStatus);
      expect(status.challengeId).toBe('ch_abc');
      expect(status.kind).toBe('verify');
      expect(status.status).toBe('processing');
      expect(status.passed).toBeNull();
      expect(status.failureReason).toBeNull();
      expect(status.expiresAt).toBe('2026-08-02T12:00:00Z');
      expect(status.completedAt).toBeNull();
      expect(status.isProcessing()).toBe(true);
      expect(status.isTerminal()).toBe(false);
      expect(status.hasPassed()).toBe(false);
      expect(mock.lastRequest?.url).toContain('/verify/v1/2fa/status/ch_abc');
      expect(mock.lastRequest?.method).toBe('GET');
    });

    it('should parse a completed (passed) challenge', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'ch_ok',
        kind: 'enroll',
        status: 'completed',
        passed: true,
        expires_at: '2026-08-02T12:00:00Z',
        completed_at: '2026-08-02T11:59:00Z',
      });

      const client = createClient(mock);
      const status = await client.face2fa.getStatus('ch_ok');

      expect(status.kind).toBe('enroll');
      expect(status.status).toBe('completed');
      expect(status.passed).toBe(true);
      expect(status.hasPassed()).toBe(true);
      expect(status.isTerminal()).toBe(true);
      expect(status.isProcessing()).toBe(false);
      expect(status.completedAt).toBe('2026-08-02T11:59:00Z');
    });

    it('should parse a failed challenge with its failure reason', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'ch_bad',
        kind: 'verify',
        status: 'failed',
        passed: false,
        failure_reason: 'face_mismatch',
        expires_at: '2026-08-02T12:00:00Z',
        completed_at: '2026-08-02T11:58:00Z',
      });

      const client = createClient(mock);
      const status = await client.face2fa.getStatus('ch_bad');

      expect(status.status).toBe('failed');
      expect(status.passed).toBe(false);
      expect(status.hasPassed()).toBe(false);
      expect(status.isTerminal()).toBe(true);
      expect(status.failureReason).toBe('face_mismatch');
    });

    it('should parse an expired challenge as failed with reason expired', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'ch_old',
        kind: 'verify',
        status: 'expired',
        passed: false,
        failure_reason: 'expired',
        expires_at: '2026-08-01T12:00:00Z',
      });

      const client = createClient(mock);
      const status = await client.face2fa.getStatus('ch_old');

      expect(status.status).toBe('expired');
      expect(status.passed).toBe(false);
      expect(status.isTerminal()).toBe(true);
      expect(status.failureReason).toBe('expired');
    });

    it('should fall back to processing on an unrecognised status', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'ch_new',
        kind: 'verify',
        status: 'something_from_the_future',
        passed: null,
        expires_at: '2026-08-02T12:00:00Z',
      });

      const client = createClient(mock);
      const status = await client.face2fa.getStatus('ch_new');

      // Not terminal, not passed — a poller keeps polling instead of
      // treating an unknown value as a verdict.
      expect(status.status).toBe('processing');
      expect(status.isTerminal()).toBe(false);
      expect(status.hasPassed()).toBe(false);
    });

    it('should URL-encode the challenge id', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'x',
        kind: 'verify',
        status: 'processing',
        passed: null,
        expires_at: '',
      });

      const client = createClient(mock);
      await client.face2fa.getStatus('ch/with+special&chars');

      expect(mock.lastRequest?.url).toContain(
        '/verify/v1/2fa/status/ch%2Fwith%2Bspecial%26chars',
      );
    });

    it('should throw on empty challenge id without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(client.face2fa.getStatus('')).rejects.toThrow(
        'Challenge ID cannot be empty',
      );
      expect(mock.requestCount).toBe(0);
    });

    it('should surface a 404 as NotFoundError', async () => {
      const mock = new MockTransport();
      mock.queueError(404, 'NOT_FOUND', 'challenge not found');

      const client = createClient(mock);
      await expect(client.face2fa.getStatus('ch_missing')).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('getUser()', () => {
    it('should GET /2fa/users/{user_id} and return enrollment info', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        enrolled: true,
        enrolled_at: '2026-07-01T10:00:00Z',
      });

      const client = createClient(mock);
      const info = await client.face2fa.getUser('user_123');

      expect(info).toBeInstanceOf(Face2FAEnrollment);
      expect(info.enrolled).toBe(true);
      expect(info.enrolledAt).toBe('2026-07-01T10:00:00Z');
      expect(mock.lastRequest?.url).toContain('/verify/v1/2fa/users/user_123');
      expect(mock.lastRequest?.method).toBe('GET');
    });

    it('should report a user with no enrollment', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ enrolled: false });

      const client = createClient(mock);
      const info = await client.face2fa.getUser('user_none');

      expect(info.enrolled).toBe(false);
      expect(info.enrolledAt).toBeNull();
    });

    it('should URL-encode the user id', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ enrolled: false });

      const client = createClient(mock);
      await client.face2fa.getUser('user/with+special&chars');

      expect(mock.lastRequest?.url).toContain(
        '/verify/v1/2fa/users/user%2Fwith%2Bspecial%26chars',
      );
    });

    it('should throw on empty user id without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(client.face2fa.getUser('')).rejects.toThrow(
        'User ID cannot be empty',
      );
      expect(mock.requestCount).toBe(0);
    });
  });

  describe('deleteUser()', () => {
    it('should DELETE /2fa/users/{user_id} and return the deleted flag', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ deleted: true });

      const client = createClient(mock);
      const result = await client.face2fa.deleteUser('user_123');

      expect(result.deleted).toBe(true);
      expect(mock.lastRequest?.url).toContain('/verify/v1/2fa/users/user_123');
      expect(mock.lastRequest?.method).toBe('DELETE');
      expect(mock.lastRequest?.body).toBeNull();
    });

    it('should URL-encode the user id', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ deleted: true });

      const client = createClient(mock);
      await client.face2fa.deleteUser('user/with+special&chars');

      expect(mock.lastRequest?.url).toContain(
        '/verify/v1/2fa/users/user%2Fwith%2Bspecial%26chars',
      );
    });

    it('should throw on empty user id without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(client.face2fa.deleteUser('')).rejects.toThrow(
        'User ID cannot be empty',
      );
      expect(mock.requestCount).toBe(0);
    });
  });

  describe('defensive parsing', () => {
    it('should tolerate an envelope with no data on every method', async () => {
      const mock = new MockTransport();
      mock
        .queueResponse(201, { success: true })
        .queueResponse(201, { success: true })
        .queueResponse(200, { success: true })
        .queueResponse(200, { success: true })
        .queueResponse(200, { success: true });

      const client = createClient(mock);

      const registered = await client.face2fa.register({
        user_id: 'u',
        image: IMAGE,
      });
      expect(registered.challengeId).toBe('');
      expect(registered.status).toBe('processing');

      const verified = await client.face2fa.verify({
        user_id: 'u',
        image: IMAGE,
      });
      expect(verified.challengeId).toBe('');

      const status = await client.face2fa.getStatus('ch_1');
      expect(status.challengeId).toBe('');
      expect(status.kind).toBe('verify');
      expect(status.status).toBe('processing');
      expect(status.passed).toBeNull();
      expect(status.expiresAt).toBe('');

      const info = await client.face2fa.getUser('u');
      expect(info.enrolled).toBe(false);
      expect(info.enrolledAt).toBeNull();

      const deleted = await client.face2fa.deleteUser('u');
      expect(deleted.deleted).toBe(false);
    });

    it('should preserve the wire status on a submit response', async () => {
      const mock = new MockTransport();
      mock.queueResponse(201, {
        success: true,
        data: { challenge_id: 'ch_x', status: 'pending' },
      });

      const client = createClient(mock);
      const challenge = await client.face2fa.register({
        user_id: 'u',
        image: IMAGE,
      });
      expect(challenge.status).toBe('pending');
    });

    it('should treat a non-boolean passed value as null', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        challenge_id: 'ch_1',
        kind: 'verify',
        status: 'processing',
        passed: 'yes', // never sent by the API, but must not become true
        expires_at: '2026-08-02T12:00:00Z',
      });

      const client = createClient(mock);
      const status = await client.face2fa.getStatus('ch_1');
      expect(status.passed).toBeNull();
      expect(status.hasPassed()).toBe(false);
    });
  });
});
