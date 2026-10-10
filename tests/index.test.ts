import { describe, it, expect } from 'vitest';
import * as sdk from '../src/index.js';
import { Xident } from '../src/client.js';
import { XidentConfig } from '../src/config.js';
import { SessionStatus } from '../src/enums.js';
import { MockTransport } from './helpers/mock-transport.js';

/**
 * src/index.ts is the whole public surface of `@xident/node`: a barrel of
 * re-exports. Nothing else in the suite imports through it, so a renamed file,
 * a dropped export, or a typo'd path would leave every other test green while
 * `import { Xident } from '@xident/node'` failed for consumers.
 */

describe('public entry point', () => {
  it('exports every documented value', () => {
    for (const name of [
      'Xident',
      'XidentConfig',
      'Verification',
      'Webhooks',
      'Face2FA',
      'Blacklist',
      'InitResult',
      'SessionResult',
      'Face2FAChallenge',
      'Face2FAStatus',
      'Face2FAEnrollment',
      'BlacklistEntry',
      'BlacklistList',
      'XidentError',
      'AuthenticationError',
      'ValidationError',
      'NotFoundError',
      'RateLimitError',
      'ServerError',
      'NetworkError',
    ] as const) {
      expect(typeof sdk[name], `${name} should be exported as a class`).toBe('function');
    }

    expect(typeof sdk.isTerminalStatus).toBe('function');
    expect(sdk.SessionStatus).toBe(SessionStatus);
  });

  it('exports the same bindings the internal modules define', () => {
    // Guards against the barrel accidentally re-declaring rather than
    // re-exporting — the two must be one identity, not two copies.
    expect(sdk.Xident).toBe(Xident);
    expect(sdk.XidentConfig).toBe(XidentConfig);
  });

  it('keeps every error catchable as XidentError', () => {
    for (const name of [
      'AuthenticationError',
      'ValidationError',
      'NotFoundError',
      'RateLimitError',
      'ServerError',
      'NetworkError',
    ] as const) {
      const instance = new sdk[name]('boom');
      expect(instance, `${name} should extend XidentError`).toBeInstanceOf(sdk.XidentError);
    }
  });

  it('drives a full verification round trip through the public exports only', async () => {
    const mock = new MockTransport();
    mock.queueSuccess({
      token: 'xit_abc',
      verify_url: 'https://verify.xident.io/xit_abc',
    });
    mock.queueSuccess({
      token: 'xtk_abc',
      status: 'success',
      checks: { age: { performed: true, passed: true, gate: 18 } },
      created_at: '2026-01-01T00:00:00Z',
    });

    const client = new sdk.Xident('sk_test_abc', { transport: mock.fetch });

    const init = await client.verification.init({
      callback_url: 'https://example.com/cb',
      user_id: 'user_1',
      min_age: 18,
    });
    expect(init).toBeInstanceOf(sdk.InitResult);
    expect(init.token).toBe('xit_abc');

    const result = await client.verification.getResult('xtk_abc');
    expect(result).toBeInstanceOf(sdk.SessionResult);
    expect(result.isVerified()).toBe(true);
    expect(sdk.isTerminalStatus(sdk.SessionStatus.Success)).toBe(true);
    expect(sdk.isTerminalStatus(sdk.SessionStatus.Pending)).toBe(false);
  });

  it('exposes the version off the exported client', () => {
    expect(sdk.Xident.VERSION).toBe(sdk.XidentConfig.SDK_VERSION);
  });
});
