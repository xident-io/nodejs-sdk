import { describe, it, expect } from 'vitest';
import { Xident } from '../src/client.js';
import {
  BlacklistEntry,
  BlacklistList,
} from '../src/responses/blacklist-list.js';
import { NotFoundError, ValidationError } from '../src/errors/index.js';
import { MockTransport } from './helpers/mock-transport.js';

function createClient(mock: MockTransport): Xident {
  return new Xident('sk_test_abc', { transport: mock.fetch });
}

const IMAGE = Buffer.from('fake-image-bytes').toString('base64');

describe('Blacklist', () => {
  describe('list()', () => {
    it('should GET /blacklist and return entries with pagination', async () => {
      const mock = new MockTransport();
      mock.queueResponse(200, {
        success: true,
        data: [
          {
            id: 42,
            reason: 'chargeback fraud',
            source: 'session',
            session_id: 7,
            created_at: '2026-07-01T10:00:00Z',
          },
          {
            id: 43,
            reason: 'fake document',
            source: 'image',
            created_at: '2026-07-02T10:00:00Z',
          },
        ],
        meta: {
          request_id: 'req_1',
          timestamp: '2026-08-02T00:00:00Z',
          pagination: { page: 1, per_page: 20, total: 2, total_pages: 1 },
        },
      });

      const client = createClient(mock);
      const result = await client.blacklist.list();

      expect(result).toBeInstanceOf(BlacklistList);
      expect(result.entries).toHaveLength(2);
      expect(result.entries[0]).toBeInstanceOf(BlacklistEntry);
      expect(result.entries[0]?.id).toBe(42);
      expect(result.entries[0]?.reason).toBe('chargeback fraud');
      expect(result.entries[0]?.source).toBe('session');
      expect(result.entries[0]?.sessionId).toBe(7);
      expect(result.entries[0]?.createdAt).toBe('2026-07-01T10:00:00Z');
      expect(result.entries[1]?.sessionId).toBeNull();
      expect(result.pagination).toEqual({
        page: 1,
        perPage: 20,
        total: 2,
        totalPages: 1,
      });
      expect(mock.lastRequest?.url).toContain('/verify/v1/blacklist');
      expect(mock.lastRequest?.url).not.toContain('?');
      expect(mock.lastRequest?.method).toBe('GET');
    });

    it('should send page and per_page as query parameters', async () => {
      const mock = new MockTransport();
      mock.queueResponse(200, {
        success: true,
        data: [],
        meta: {
          pagination: { page: 3, per_page: 50, total: 120, total_pages: 3 },
        },
      });

      const client = createClient(mock);
      const result = await client.blacklist.list({ page: 3, per_page: 50 });

      expect(mock.lastRequest?.url).toContain('page=3');
      expect(mock.lastRequest?.url).toContain('per_page=50');
      expect(result.entries).toHaveLength(0);
      expect(result.pagination.page).toBe(3);
      expect(result.pagination.perPage).toBe(50);
      expect(result.pagination.total).toBe(120);
      expect(result.pagination.totalPages).toBe(3);
    });

    it('should tolerate a missing pagination block', async () => {
      const mock = new MockTransport();
      mock.queueResponse(200, {
        success: true,
        data: [
          { id: 1, reason: 'r', source: 'image', created_at: '' },
        ],
      });

      const client = createClient(mock);
      const result = await client.blacklist.list();

      expect(result.entries).toHaveLength(1);
      expect(result.pagination.page).toBe(1);
      expect(result.pagination.total).toBe(1);
    });
  });

  describe('addBySession()', () => {
    it('should POST to /blacklist/session and return processing status', async () => {
      const mock = new MockTransport();
      mock.queueResponse(201, {
        success: true,
        data: { status: 'processing' },
      });

      const client = createClient(mock);
      const result = await client.blacklist.addBySession({
        session_token: 'xvs_abc123',
        reason: 'chargeback fraud',
      });

      expect(result.status).toBe('processing');
      expect(mock.lastRequest?.url).toContain('/verify/v1/blacklist/session');
      expect(mock.lastRequest?.method).toBe('POST');

      const body = JSON.parse(mock.lastRequest?.body ?? '{}');
      expect(body.session_token).toBe('xvs_abc123');
      expect(body.reason).toBe('chargeback fraud');
    });

    it('should throw on empty session_token or reason without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(
        client.blacklist.addBySession({ session_token: '', reason: 'r' }),
      ).rejects.toThrow('session_token cannot be empty');
      await expect(
        client.blacklist.addBySession({ session_token: 't', reason: '' }),
      ).rejects.toThrow('reason cannot be empty');
      expect(mock.requestCount).toBe(0);
    });

    it('should surface a 404 for a foreign or unknown session', async () => {
      const mock = new MockTransport();
      mock.queueError(404, 'NOT_FOUND', 'session not found');

      const client = createClient(mock);
      await expect(
        client.blacklist.addBySession({
          session_token: 'xvs_foreign',
          reason: 'r',
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('should surface a 409 for a non-terminal session as ValidationError', async () => {
      const mock = new MockTransport();
      mock.queueError(
        409,
        'CONFLICT',
        'session is still in progress — blacklist after it completes',
      );

      const client = createClient(mock);
      await expect(
        client.blacklist.addBySession({
          session_token: 'xvs_running',
          reason: 'r',
        }),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('addByImage()', () => {
    it('should POST to /blacklist/image and return processing status', async () => {
      const mock = new MockTransport();
      mock.queueResponse(201, {
        success: true,
        data: { status: 'processing' },
      });

      const client = createClient(mock);
      const result = await client.blacklist.addByImage({
        image: IMAGE,
        reason: 'known fraudster',
      });

      expect(result.status).toBe('processing');
      expect(mock.lastRequest?.url).toContain('/verify/v1/blacklist/image');
      expect(mock.lastRequest?.method).toBe('POST');

      const body = JSON.parse(mock.lastRequest?.body ?? '{}');
      expect(body.image).toBe(IMAGE);
      expect(body.reason).toBe('known fraudster');
    });

    it('should throw on empty image or reason without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(
        client.blacklist.addByImage({ image: '', reason: 'r' }),
      ).rejects.toThrow('image cannot be empty');
      await expect(
        client.blacklist.addByImage({ image: IMAGE, reason: '' }),
      ).rejects.toThrow('reason cannot be empty');
      expect(mock.requestCount).toBe(0);
    });
  });

  describe('remove()', () => {
    it('should DELETE /blacklist/{id} and return the message', async () => {
      const mock = new MockTransport();
      mock.queueSuccess({ message: 'blacklist entry removed' });

      const client = createClient(mock);
      const result = await client.blacklist.remove(42);

      expect(result.message).toBe('blacklist entry removed');
      expect(mock.lastRequest?.url).toContain('/verify/v1/blacklist/42');
      expect(mock.lastRequest?.method).toBe('DELETE');
      expect(mock.lastRequest?.body).toBeNull();
    });

    it('should reject invalid ids without a request', async () => {
      const mock = new MockTransport();
      const client = createClient(mock);

      await expect(client.blacklist.remove(0)).rejects.toThrow(
        'Blacklist entry ID must be a positive integer',
      );
      await expect(client.blacklist.remove(-5)).rejects.toThrow(
        'Blacklist entry ID must be a positive integer',
      );
      await expect(client.blacklist.remove(1.5)).rejects.toThrow(
        'Blacklist entry ID must be a positive integer',
      );
      expect(mock.requestCount).toBe(0);
    });

    it('should surface a 404 as NotFoundError', async () => {
      const mock = new MockTransport();
      mock.queueError(404, 'NOT_FOUND', 'blacklist entry not found');

      const client = createClient(mock);
      await expect(client.blacklist.remove(999)).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('defensive parsing', () => {
    it('should tolerate an envelope with no data on every method', async () => {
      const mock = new MockTransport();
      mock
        .queueResponse(200, { success: true })
        .queueResponse(201, { success: true })
        .queueResponse(201, { success: true })
        .queueResponse(200, { success: true });

      const client = createClient(mock);

      const page = await client.blacklist.list();
      expect(page.entries).toHaveLength(0);
      expect(page.pagination).toEqual({
        page: 1,
        perPage: 0,
        total: 0,
        totalPages: 1,
      });

      const bySession = await client.blacklist.addBySession({
        session_token: 't',
        reason: 'r',
      });
      expect(bySession.status).toBe('');

      const byImage = await client.blacklist.addByImage({
        image: IMAGE,
        reason: 'r',
      });
      expect(byImage.status).toBe('');

      const removed = await client.blacklist.remove(1);
      expect(removed.message).toBe('');
    });

    it('should tolerate entries with missing fields', async () => {
      const mock = new MockTransport();
      mock.queueResponse(200, {
        success: true,
        data: [{}],
        meta: { pagination: { page: 1, per_page: 20, total: 1, total_pages: 1 } },
      });

      const client = createClient(mock);
      const page = await client.blacklist.list();

      expect(page.entries[0]?.id).toBe(0);
      expect(page.entries[0]?.reason).toBe('');
      expect(page.entries[0]?.source).toBe('');
      expect(page.entries[0]?.sessionId).toBeNull();
      expect(page.entries[0]?.createdAt).toBe('');
    });
  });
});
