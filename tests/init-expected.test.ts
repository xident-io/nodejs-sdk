import { describe, expect, it } from 'vitest';
import { Xident } from '../src/index';
import { MockTransport } from './helpers/mock-transport';

/**
 * Data match (2026-09-05): `expected` goes on the wire as a nested object,
 * `mismatch_policy` as a sibling string, and neither is sent when unset, so
 * an integration that never heard of them sends exactly the body it sent
 * before.
 */
describe('verification.init with expected', () => {
  it('sends expected nested and mismatch_policy beside it', async () => {
    const mock = new MockTransport();
    mock.queueSuccess({ token: 'xit_dm', verify_url: 'https://verify.xident.io?t=xit_dm' });
    const client = new Xident('sk_test_abc', { transport: mock.fetch });

    await client.verification.init({
      callback_url: 'https://example.com/cb',
      user_id: 'user_1',
      purpose: 'id_verification',
      expected: { first_name: 'Jane', last_name: 'Smith', date_of_birth: '1990-05-14', nationality: 'GB' },
      mismatch_policy: 'review',
    });

    const body = JSON.parse(String(mock.lastRequest?.body)) as Record<string, unknown>;
    expect(body.expected).toEqual({
      first_name: 'Jane',
      last_name: 'Smith',
      date_of_birth: '1990-05-14',
      nationality: 'GB',
    });
    expect(body.mismatch_policy).toBe('review');
  });

  it('sends neither key when they are not set', async () => {
    const mock = new MockTransport();
    mock.queueSuccess({ token: 'xit_plain', verify_url: 'https://verify.xident.io?t=xit_plain' });
    const client = new Xident('sk_test_abc', { transport: mock.fetch });

    await client.verification.init({ callback_url: 'https://example.com/cb', user_id: 'user_1', min_age: 18 });

    const body = JSON.parse(String(mock.lastRequest?.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('expected');
    expect(body).not.toHaveProperty('mismatch_policy');
  });
});
