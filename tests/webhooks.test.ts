import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { Webhooks } from '../src/resources/webhooks.js';
import { ValidationError } from '../src/errors/index.js';

const SECRET = 'whsec_test_secret_key';

function createSignature(payload: string, secret: string, timestamp?: number): string {
  const ts = timestamp ?? Math.floor(Date.now() / 1000);
  const signed = `${ts}.${payload}`;
  const hmac = createHmac('sha256', secret).update(signed).digest('hex');
  return `t=${ts},v1=${hmac}`;
}

describe('Webhooks', () => {
  const webhooks = new Webhooks();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('verifySignature()', () => {
    it('should verify a valid signature', () => {
      const payload = JSON.stringify({ type: 'verification.completed', data: {} });
      const signature = createSignature(payload, SECRET);

      expect(webhooks.verifySignature(payload, signature, SECRET)).toBe(true);
    });

    it('should throw on empty signature', () => {
      expect(() => {
        webhooks.verifySignature('{}', '', SECRET);
      }).toThrow(ValidationError);
    });

    it('should throw with MISSING_SIGNATURE error code', () => {
      try {
        webhooks.verifySignature('{}', '', SECRET);
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(ValidationError);
        expect((e as ValidationError).errorCode).toBe('MISSING_SIGNATURE');
      }
    });

    it('should throw on empty secret', () => {
      expect(() => {
        webhooks.verifySignature('{}', 't=123,v1=abc', '');
      }).toThrow(ValidationError);
    });

    it('should throw with MISSING_SECRET error code', () => {
      try {
        webhooks.verifySignature('{}', 't=123,v1=abc', '');
        expect.fail('Should have thrown');
      } catch (e) {
        expect((e as ValidationError).errorCode).toBe('MISSING_SECRET');
      }
    });

    it('should throw on malformed signature (missing t=)', () => {
      expect(() => {
        webhooks.verifySignature('{}', 'v1=abc123', SECRET);
      }).toThrow(ValidationError);
    });

    it('should throw on malformed signature (missing v1=)', () => {
      expect(() => {
        webhooks.verifySignature('{}', 't=12345', SECRET);
      }).toThrow(ValidationError);
    });

    it('should throw with INVALID_SIGNATURE_FORMAT error code', () => {
      try {
        webhooks.verifySignature('{}', 'invalid-format', SECRET);
        expect.fail('Should have thrown');
      } catch (e) {
        expect((e as ValidationError).errorCode).toBe('INVALID_SIGNATURE_FORMAT');
      }
    });

    it('should throw on expired timestamp', () => {
      const payload = '{}';
      const oldTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 minutes ago
      const signature = createSignature(payload, SECRET, oldTimestamp);

      expect(() => {
        webhooks.verifySignature(payload, signature, SECRET, 300);
      }).toThrow(ValidationError);
    });

    it('should throw with SIGNATURE_EXPIRED error code', () => {
      const payload = '{}';
      const oldTimestamp = Math.floor(Date.now() / 1000) - 600;
      const signature = createSignature(payload, SECRET, oldTimestamp);

      try {
        webhooks.verifySignature(payload, signature, SECRET, 300);
        expect.fail('Should have thrown');
      } catch (e) {
        expect((e as ValidationError).errorCode).toBe('SIGNATURE_EXPIRED');
      }
    });

    it('should skip timestamp check when tolerance is 0', () => {
      const payload = '{}';
      const oldTimestamp = 1; // Very old
      const signature = createSignature(payload, SECRET, oldTimestamp);

      expect(
        webhooks.verifySignature(payload, signature, SECRET, 0),
      ).toBe(true);
    });

    it('should throw on invalid HMAC', () => {
      const payload = '{}';
      const ts = Math.floor(Date.now() / 1000);
      const badSignature = `t=${ts},v1=00000000000000000000000000000000000000000000000000000000000000ff`;

      expect(() => {
        webhooks.verifySignature(payload, badSignature, SECRET);
      }).toThrow(ValidationError);
    });

    it('should throw with INVALID_SIGNATURE error code', () => {
      const payload = '{}';
      const ts = Math.floor(Date.now() / 1000);
      const badSignature = `t=${ts},v1=00000000000000000000000000000000000000000000000000000000000000ff`;

      try {
        webhooks.verifySignature(payload, badSignature, SECRET);
        expect.fail('Should have thrown');
      } catch (e) {
        expect((e as ValidationError).errorCode).toBe('INVALID_SIGNATURE');
      }
    });

    it('should reject wrong secret', () => {
      const payload = '{}';
      const signature = createSignature(payload, SECRET);

      expect(() => {
        webhooks.verifySignature(payload, signature, 'wrong_secret');
      }).toThrow(ValidationError);
    });

    it('should reject tampered payload', () => {
      const payload = '{"type":"verification.completed"}';
      const signature = createSignature(payload, SECRET);

      expect(() => {
        webhooks.verifySignature('{"type":"tampered"}', signature, SECRET);
      }).toThrow(ValidationError);
    });
  });

  describe('constructEvent()', () => {
    it('should verify and parse a valid event', () => {
      const payload = JSON.stringify({
        type: 'verification.completed',
        data: { session_id: 'sess_123', status: 'success' },
        id: 'evt_abc',
        created: 1710345600,
      });
      const signature = createSignature(payload, SECRET);

      const event = webhooks.constructEvent(payload, signature, SECRET);

      expect(event.type).toBe('verification.completed');
      expect(event.data).toEqual({ session_id: 'sess_123', status: 'success' });
      expect(event.id).toBe('evt_abc');
      expect(event.created).toBe(1710345600);
    });

    it('should throw on invalid signature', () => {
      const payload = '{"type":"test"}';
      const ts = Math.floor(Date.now() / 1000);

      expect(() => {
        webhooks.constructEvent(
          payload,
          `t=${ts},v1=invalid`,
          SECRET,
        );
      }).toThrow(ValidationError);
    });
  });

  describe('parseEvent()', () => {
    it('should parse a standard event', () => {
      const event = webhooks.parseEvent(
        JSON.stringify({
          type: 'verification.completed',
          data: { session_id: 'sess_123' },
          id: 'evt_1',
          created: 1234567890,
        }),
      );

      expect(event.type).toBe('verification.completed');
      expect(event.data.session_id).toBe('sess_123');
      expect(event.id).toBe('evt_1');
      expect(event.created).toBe(1234567890);
    });

    it('should handle event_type and event_id aliases', () => {
      const event = webhooks.parseEvent(
        JSON.stringify({
          event_type: 'session.failed',
          event_id: 'ev_2',
        }),
      );

      expect(event.type).toBe('session.failed');
      expect(event.id).toBe('ev_2');
    });

    it('should use full body as data when data field is missing', () => {
      const event = webhooks.parseEvent(
        JSON.stringify({ type: 'test', session_id: 'sess_1' }),
      );

      expect(event.data.session_id).toBe('sess_1');
    });

    it('should throw on invalid JSON', () => {
      expect(() => {
        webhooks.parseEvent('not json');
      }).toThrow(ValidationError);
    });

    it('should throw with INVALID_PAYLOAD error code on invalid JSON', () => {
      try {
        webhooks.parseEvent('{invalid}');
        expect.fail('Should have thrown');
      } catch (e) {
        expect((e as ValidationError).errorCode).toBe('INVALID_PAYLOAD');
      }
    });

    it('should handle missing optional fields gracefully', () => {
      const event = webhooks.parseEvent(JSON.stringify({ type: 'test' }));

      expect(event.type).toBe('test');
      expect(event.id).toBeNull();
      expect(event.created).toBeNull();
    });

    it('should yield an empty type when neither type nor event_type is present', () => {
      // Consumers switch on `event.type`. An untyped payload must arrive as ''
      // — a value no case matches — rather than the string "undefined", which
      // would be a plausible-looking event name.
      const event = webhooks.parseEvent(JSON.stringify({ data: { a: 1 } }));

      expect(event.type).toBe('');
      expect(event.data).toEqual({ a: 1 });
      expect(event.id).toBeNull();
      expect(event.created).toBeNull();
    });
  });
});
