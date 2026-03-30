import { describe, it, expect, vi } from 'vitest';
import { HttpClient } from '../src/http-client.js';
import { XidentConfig } from '../src/config.js';
import {
  AuthenticationError,
  ValidationError,
  NotFoundError,
  RateLimitError,
  ServerError,
  NetworkError,
} from '../src/errors/index.js';
import { MockTransport } from './helpers/mock-transport.js';

function createClient(
  mock: MockTransport,
  options: { maxRetries?: number } = {},
): HttpClient {
  const config = new XidentConfig('sk_test_abc123', {
    baseUrl: 'https://api.xident.io',
    ...options,
  });
  return new HttpClient(config, mock.fetch);
}

describe('HttpClient', () => {
  describe('request headers', () => {
    it('should send X-API-Key header', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('/test');

      expect(mock.lastRequest?.headers['X-API-Key']).toBe('sk_test_abc123');
    });

    it('should send User-Agent header', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('/test');

      expect(mock.lastRequest?.headers['User-Agent']).toMatch(/^Xident-Node\//);
    });

    it('should send Accept: application/json', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('/test');

      expect(mock.lastRequest?.headers['Accept']).toBe('application/json');
    });

    it('should send Content-Type for POST requests', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.post('/test', { key: 'value' });

      expect(mock.lastRequest?.headers['Content-Type']).toBe('application/json');
    });

    it('should not send Content-Type for GET requests', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('/test');

      expect(mock.lastRequest?.headers['Content-Type']).toBeUndefined();
    });
  });

  describe('URL building', () => {
    it('should build URL with API version prefix', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('/init');

      expect(mock.lastRequest?.url).toBe('https://api.xident.io/verify/v1/init');
    });

    it('should handle path without leading slash', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('init');

      expect(mock.lastRequest?.url).toBe('https://api.xident.io/verify/v1/init');
    });

    it('should add query parameters to GET requests', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.get('/test', { page: 1, limit: '50' });

      const url = mock.lastRequest?.url ?? '';
      expect(url).toContain('page=1');
      expect(url).toContain('limit=50');
    });
  });

  describe('HTTP methods', () => {
    it('should send GET request', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ id: '123' });
      const client = createClient(mock);

      const result = await client.get('/test');

      expect(mock.lastRequest?.method).toBe('GET');
      expect(result.data).toEqual({ id: '123' });
    });

    it('should send POST request with body', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ created: true });
      const client = createClient(mock);

      await client.post('/test', { name: 'value' });

      expect(mock.lastRequest?.method).toBe('POST');
      expect(JSON.parse(mock.lastRequest?.body ?? '{}')).toEqual({ name: 'value' });
    });

    it('should send PATCH request with body', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ updated: true });
      const client = createClient(mock);

      await client.patch('/test', { name: 'new' });

      expect(mock.lastRequest?.method).toBe('PATCH');
    });

    it('should send DELETE request', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = createClient(mock);

      await client.delete('/test');

      expect(mock.lastRequest?.method).toBe('DELETE');
    });
  });

  describe('error mapping', () => {
    it('should throw AuthenticationError on 401', async () => {
      const mock = new MockTransport();
      mock.queueError(401, 'UNAUTHORIZED', 'Invalid API key');
      const client = createClient(mock, { maxRetries: 0 });

      await expect(client.get('/test')).rejects.toThrow(AuthenticationError);
    });

    it('should throw AuthenticationError on 403', async () => {
      const mock = new MockTransport();
      mock.queueError(403, 'FORBIDDEN', 'Access denied');
      const client = createClient(mock, { maxRetries: 0 });

      await expect(client.get('/test')).rejects.toThrow(AuthenticationError);
    });

    it('should throw ValidationError on 400', async () => {
      const mock = new MockTransport();
      mock.queueError(400, 'INVALID_REQUEST', 'Missing field');
      const client = createClient(mock, { maxRetries: 0 });

      await expect(client.get('/test')).rejects.toThrow(ValidationError);
    });

    it('should throw NotFoundError on 404', async () => {
      const mock = new MockTransport();
      mock.queueError(404, 'NOT_FOUND', 'Resource not found');
      const client = createClient(mock, { maxRetries: 0 });

      await expect(client.get('/test')).rejects.toThrow(NotFoundError);
    });

    it('should throw RateLimitError on 429', async () => {
      const mock = new MockTransport();
      mock.queueResponse(429, {
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        meta: { request_id: 'req_123' },
      }, { 'retry-after': '30' });
      const client = createClient(mock, { maxRetries: 0 });

      try {
        await client.get('/test');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(RateLimitError);
        const err = e as RateLimitError;
        expect(err.retryAfter).toBe(30);
        expect(err.httpStatus).toBe(429);
      }
    });

    it('should throw ServerError on 500', async () => {
      const mock = new MockTransport();
      mock.queueError(500, 'INTERNAL_ERROR', 'Something went wrong');
      const client = createClient(mock, { maxRetries: 0 });

      await expect(client.get('/test')).rejects.toThrow(ServerError);
    });

    it('should include error details in thrown errors', async () => {
      const mock = new MockTransport();
      mock.queueError(400, 'MISSING_FIELD', 'callback_url is required');
      const client = createClient(mock, { maxRetries: 0 });

      try {
        await client.post('/test');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(ValidationError);
        const err = e as ValidationError;
        expect(err.message).toBe('callback_url is required');
        expect(err.errorCode).toBe('MISSING_FIELD');
        expect(err.requestId).toMatch(/^req_test_/);
        expect(err.httpStatus).toBe(400);
      }
    });

    it('should handle non-JSON response body', async () => {
      const mock = new MockTransport();
      mock.queueResponse(502, 'Bad Gateway');
      const client = createClient(mock, { maxRetries: 0 });

      try {
        await client.get('/test');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(ServerError);
        const err = e as ServerError;
        expect(err.errorCode).toBe('PARSE_ERROR');
      }
    });
  });

  describe('retry logic', () => {
    it('should retry on 5xx errors', async () => {
      const mock = new MockTransport();
      mock.queueError(500, 'INTERNAL_ERROR', 'fail');
      mock.queueSuccess({ ok: true });
      const client = createClient(mock, { maxRetries: 1 });

      // Override sleep to be instant
      vi.spyOn(global, 'setTimeout').mockImplementation((fn: Function) => {
        fn();
        return 0 as unknown as NodeJS.Timeout;
      });

      const result = await client.get('/test');

      expect(result.data).toEqual({ ok: true });
      expect(mock.requestCount).toBe(2);

      vi.restoreAllMocks();
    });

    it('should not retry on 4xx errors', async () => {
      const mock = new MockTransport();
      mock.queueError(400, 'BAD_REQUEST', 'Invalid');
      const client = createClient(mock, { maxRetries: 3 });

      await expect(client.get('/test')).rejects.toThrow(ValidationError);
      expect(mock.requestCount).toBe(1);
    });

    it('should retry on network errors', async () => {
      let callCount = 0;
      const transport = async (_url: string, _init: RequestInit): Promise<Response> => {
        callCount++;
        if (callCount === 1) {
          throw new TypeError('fetch failed');
        }
        return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
      };

      const config = new XidentConfig('sk_test_abc', { maxRetries: 1 });
      const client = new HttpClient(config, transport);

      vi.spyOn(global, 'setTimeout').mockImplementation((fn: Function) => {
        fn();
        return 0 as unknown as NodeJS.Timeout;
      });

      const result = await client.get('/test');
      expect(result.success).toBe(true);
      expect(callCount).toBe(2);

      vi.restoreAllMocks();
    });

    it('should throw NetworkError after all retries exhausted', async () => {
      const transport = async (): Promise<Response> => {
        throw new TypeError('fetch failed');
      };

      const config = new XidentConfig('sk_test_abc', { maxRetries: 1 });
      const client = new HttpClient(config, transport);

      vi.spyOn(global, 'setTimeout').mockImplementation((fn: Function) => {
        fn();
        return 0 as unknown as NodeJS.Timeout;
      });

      await expect(client.get('/test')).rejects.toThrow(NetworkError);

      vi.restoreAllMocks();
    });

    it('should throw ServerError after all retries on 5xx', async () => {
      const mock = new MockTransport();
      mock.queueError(500, 'INTERNAL_ERROR', 'fail 1');
      mock.queueError(500, 'INTERNAL_ERROR', 'fail 2');
      const client = createClient(mock, { maxRetries: 1 });

      vi.spyOn(global, 'setTimeout').mockImplementation((fn: Function) => {
        fn();
        return 0 as unknown as NodeJS.Timeout;
      });

      await expect(client.get('/test')).rejects.toThrow(ServerError);
      expect(mock.requestCount).toBe(2);

      vi.restoreAllMocks();
    });

    it('should not retry when maxRetries is 0', async () => {
      const mock = new MockTransport();
      mock.queueError(500, 'ERR', 'fail');
      const client = createClient(mock, { maxRetries: 0 });

      await expect(client.get('/test')).rejects.toThrow(ServerError);
      expect(mock.requestCount).toBe(1);
    });
  });

  describe('custom headers', () => {
    it('should include custom config headers', async () => {
      const config = new XidentConfig('sk_test_abc', {
        headers: { 'X-Custom': 'my-value' },
      });
      const mock = new MockTransport();
      mock.queueSuccess({});
      const client = new HttpClient(config, mock.fetch);

      await client.get('/test');

      expect(mock.lastRequest?.headers['X-Custom']).toBe('my-value');
    });
  });
});
