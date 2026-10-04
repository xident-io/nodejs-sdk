import { describe, it, expect } from 'vitest';
import { Xident } from '../src/client.js';
import { InitResult } from '../src/responses/init-result.js';
import { SessionResult } from '../src/responses/session-result.js';
import { MockTransport } from './helpers/mock-transport.js';

function createClient(mock: MockTransport): Xident {
  return new Xident('sk_test_abc', { transport: mock.fetch });
}

describe('Verification', () => {
  describe('init()', () => {
    it('should POST to /init and return InitResult', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        token: 'xit_abc123',
        verify_url: 'https://verify.xident.io/xit_abc123',
      });

      const client = createClient(mock);
      const result = await client.verification.init({
        callback_url: 'https://example.com/callback',
        user_id: 'user_1',
        min_age: 18,
      });

      expect(result).toBeInstanceOf(InitResult);
      expect(result.token).toBe('xit_abc123');
      expect(result.verifyUrl).toBe('https://verify.xident.io/xit_abc123');
    });

    it('should send all init parameters in the body', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ token: 'xit_test', verify_url: 'https://verify.xident.io/xit_test' });

      const client = createClient(mock);
      await client.verification.init({
        callback_url: 'https://example.com/cb',
        min_age: 18,
        success_url: 'https://example.com/ok',
        failed_url: 'https://example.com/fail',
        user_id: 'user_123',
        theme: 'dark',
        locale: 'de',
        metadata: 'my-data',
      });

      const body = JSON.parse(mock.lastRequest?.body ?? '{}');
      expect(body.callback_url).toBe('https://example.com/cb');
      expect(body.min_age).toBe(18);
      expect(body.success_url).toBe('https://example.com/ok');
      expect(body.failed_url).toBe('https://example.com/fail');
      expect(body.user_id).toBe('user_123');
      expect(body.theme).toBe('dark');
      expect(body.locale).toBe('de');
      expect(body.metadata).toBe('my-data');
    });

    it('should POST to the correct URL', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ token: 'xit_test', verify_url: 'url' });

      const client = createClient(mock);
      await client.verification.init({
        callback_url: 'https://example.com/cb',
        user_id: 'user_1',
        min_age: 18,
      });

      expect(mock.lastRequest?.url).toContain('/verify/v1/init');
      expect(mock.lastRequest?.method).toBe('POST');
    });

    it('should return empty fields when a success envelope carries no data', async () => {
      // `{"success": true}` with no `data` key is a malformed but plausible
      // response (a gateway rewriting the body, an API bug). It must produce an
      // InitResult with empty strings rather than throw on undefined.
      const mock = new MockTransport();
      mock.queueResponse(200, { success: true });

      const client = createClient(mock);
      const result = await client.verification.init({
        callback_url: 'https://example.com/cb',
        user_id: 'user_1',
        min_age: 18,
      });

      expect(result).toBeInstanceOf(InitResult);
      expect(result.token).toBe('');
      expect(result.verifyUrl).toBe('');
    });
  });

  describe('getResult()', () => {
    it('should GET status and return SessionResult', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({
        token: 'xtk_abc',
        status: 'success',
        verification_type: 'full',
        checks: { age: { performed: true, passed: true, gate: 18 } },
        created_at: '2026-01-01T00:00:00Z',
      });

      const client = createClient(mock);
      // The xtk_ result token comes from the callback query string, not init.token.
      const result = await client.verification.getResult('xtk_abc');

      expect(result).toBeInstanceOf(SessionResult);
      expect(result.token).toBe('xtk_abc');
      expect(result.isVerified()).toBe(true);
      expect(result.ageBracket()).toBe(18);
      expect(result.method()).toBe('full');
    });

    it('should URL-encode the token', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ id: 'sess_1', status: 'pending', created_at: '' });

      const client = createClient(mock);
      await client.verification.getResult('tok/with+special&chars');

      expect(mock.lastRequest?.url).toContain(
        '/verify/v1/result/tok%2Fwith%2Bspecial%26chars',
      );
    });

    it('should throw on empty token', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(client.verification.getResult('')).rejects.toThrow(
        'Token cannot be empty',
      );
      expect(mock.requestCount).toBe(0);
    });

    it('should GET from the correct URL', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ id: 'sess_1', status: 'pending', created_at: '' });

      const client = createClient(mock);
      await client.verification.getResult('tok_abc');

      expect(mock.lastRequest?.url).toContain('/verify/v1/result/tok_abc');
      expect(mock.lastRequest?.method).toBe('GET');
    });

    it('should not report a pass when a success envelope carries no data', async () => {
      // Fail closed: a data-less envelope must never look like a verified user.
      const mock = new MockTransport();
      mock.queueResponse(200, { success: true });

      const client = createClient(mock);
      const result = await client.verification.getResult('xtk_abc');

      expect(result).toBeInstanceOf(SessionResult);
      expect(result.isVerified()).toBe(false);
    });
  });
});
