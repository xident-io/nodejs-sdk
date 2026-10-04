import { describe, expect, it } from 'vitest';
import { AuthenticationError, Xident, ValidationError, type InitParams } from '../src/index';
import { SessionResult } from '../src/responses/session-result';
import { MockTransport } from './helpers/mock-transport';

/**
 * From the age-gate release (plan `requirements-check-trusted-params.md`
 * version 4, api PRs #44 and #45), `POST /verify/v1/init` requires `user_id`,
 * accepts `min_age` 12 to 25 for an age verification (rounded up to the band
 * by the API), takes no `min_age` for an ID verification, and refuses
 * `id_verification` with `verification_mode: 'facial'`.
 *
 * The SDK checks the same rules before it sends anything, with the API's
 * codes and messages. Every refusal below asserts that no request left the
 * client: a check that threw only after the request was sent would still
 * pass a test that looked at the error alone.
 */

const CALLBACK = 'https://example.com/cb';

function setup(): { mock: MockTransport; client: Xident } {
  const mock = new MockTransport();
  mock.queueSuccess({ token: 'xit_ok', verify_url: 'https://verify.xident.io?t=xit_ok' });
  return { mock, client: new Xident('sk_test_abc', { transport: mock.fetch }) };
}

// Plain JavaScript callers are not held to the TypeScript type, so the
// refusal cases build their parameters as an untyped object.
function untyped(params: Record<string, unknown>): InitParams {
  return params as unknown as InitParams;
}

async function expectRefused(
  params: InitParams,
  code: string,
): Promise<void> {
  const { mock, client } = setup();
  const err = await client.verification.init(params).then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ValidationError);
  const v = err as ValidationError;
  expect(v.errorCode).toBe(code);
  expect(v.httpStatus).toBe(400);
  expect(v.requestId).toBeNull();
  expect(mock.requestCount).toBe(0);
}

async function sentBody(params: InitParams): Promise<Record<string, unknown>> {
  const { mock, client } = setup();
  await client.verification.init(params);
  expect(mock.requestCount).toBe(1);
  return JSON.parse(String(mock.lastRequest?.body)) as Record<string, unknown>;
}

describe('verification.init: user_id is required', () => {
  it('refuses a missing user_id', async () => {
    await expectRefused(untyped({ callback_url: CALLBACK, min_age: 18 }), 'MISSING_USER_ID');
  });

  it('refuses an empty user_id', async () => {
    await expectRefused({ callback_url: CALLBACK, min_age: 18, user_id: '' }, 'MISSING_USER_ID');
  });

  it('refuses a user_id of spaces only', async () => {
    await expectRefused({ callback_url: CALLBACK, min_age: 18, user_id: '   ' }, 'MISSING_USER_ID');
  });

  it('refuses a user_id that is not a string', async () => {
    await expectRefused(
      untyped({ callback_url: CALLBACK, min_age: 18, user_id: 42 }),
      'MISSING_USER_ID',
    );
  });

  it('uses the API message', async () => {
    const { client } = setup();
    await expect(
      client.verification.init(untyped({ callback_url: CALLBACK, min_age: 18 })),
    ).rejects.toThrow(
      'user_id is required: pass your own identifier for the person being verified',
    );
  });

  it('sends the user_id exactly as given, spaces included', async () => {
    const body = await sentBody({ callback_url: CALLBACK, min_age: 18, user_id: ' u-1 ' });
    expect(body.user_id).toBe(' u-1 ');
  });
});

describe('verification.init: min_age for an age verification', () => {
  it.each([
    ['missing', undefined],
    ['0', 0],
    ['11', 11],
    ['26', 26],
    ['99', 99],
    ['-18', -18],
    ['18.5', 18.5],
    ['the string "18"', '18'],
    ['NaN', Number.NaN],
  ])('refuses min_age %s', async (_label, minAge) => {
    await expectRefused(
      untyped({ callback_url: CALLBACK, user_id: 'u-1', min_age: minAge }),
      'INVALID_MIN_AGE',
    );
  });

  it('refuses an out-of-range age when purpose is age_verification explicitly', async () => {
    await expectRefused(
      { callback_url: CALLBACK, user_id: 'u-1', purpose: 'age_verification', min_age: 26 },
      'INVALID_MIN_AGE',
    );
  });

  it('uses the API message', async () => {
    const { client } = setup();
    await expect(
      client.verification.init({ callback_url: CALLBACK, user_id: 'u-1', min_age: 30 }),
    ).rejects.toThrow(
      'min_age must be between 12 and 25; it is rounded up to the next of 12, 15, 18, 21 or 25 ' +
        '(19 is enforced as 21). An id_verification takes no min_age.',
    );
  });

  it.each([12, 15, 18, 21, 25])('accepts the band %i', async (minAge) => {
    const body = await sentBody({ callback_url: CALLBACK, user_id: 'u-1', min_age: minAge });
    expect(body.min_age).toBe(minAge);
  });

  it('sends 19 as 19: the API rounds it up to 21, the SDK does not round', async () => {
    const body = await sentBody({ callback_url: CALLBACK, user_id: 'u-1', min_age: 19 });
    expect(body.min_age).toBe(19);
  });

  it('keeps facial for an age verification', async () => {
    const body = await sentBody({
      callback_url: CALLBACK,
      user_id: 'u-1',
      min_age: 18,
      verification_mode: 'facial',
    });
    expect(body.verification_mode).toBe('facial');
  });
});

describe('verification.init: an ID verification', () => {
  it('refuses a min_age', async () => {
    await expectRefused(
      { callback_url: CALLBACK, user_id: 'u-1', purpose: 'id_verification', min_age: 18 },
      'INVALID_MIN_AGE',
    );
  });

  it('accepts no min_age, and sends none', async () => {
    const body = await sentBody({ callback_url: CALLBACK, user_id: 'u-1', purpose: 'id_verification' });
    expect(body.purpose).toBe('id_verification');
    expect(body).not.toHaveProperty('min_age');
  });

  it('accepts min_age 0', async () => {
    const body = await sentBody({
      callback_url: CALLBACK,
      user_id: 'u-1',
      purpose: 'id_verification',
      min_age: 0,
    });
    expect(body.min_age).toBe(0);
  });

  it('refuses verification_mode facial', async () => {
    await expectRefused(
      {
        callback_url: CALLBACK,
        user_id: 'u-1',
        purpose: 'id_verification',
        verification_mode: 'facial',
      },
      'INVALID_VERIFICATION_MODE',
    );
  });

  it('uses the API message for facial', async () => {
    const { client } = setup();
    await expect(
      client.verification.init({
        callback_url: CALLBACK,
        user_id: 'u-1',
        purpose: 'id_verification',
        verification_mode: 'facial',
      }),
    ).rejects.toThrow(
      'verification_mode facial cannot be combined with purpose id_verification, which always requires a document',
    );
  });

  it.each(['document', 'auto'] as const)('accepts verification_mode %s', async (mode) => {
    const body = await sentBody({
      callback_url: CALLBACK,
      user_id: 'u-1',
      purpose: 'id_verification',
      verification_mode: mode,
    });
    expect(body.verification_mode).toBe(mode);
  });

  it('still requires user_id', async () => {
    await expectRefused(
      untyped({ callback_url: CALLBACK, purpose: 'id_verification' }),
      'MISSING_USER_ID',
    );
  });
});

describe('verification.init: the API refusals still reach the caller', () => {
  it('maps a 403 SECRET_KEY_REQUIRED from the API to AuthenticationError', async () => {
    const mock = new MockTransport();
    mock.queueError(403, 'SECRET_KEY_REQUIRED', 'a server key is required');
    const client = new Xident('sk_test_abc', { transport: mock.fetch });

    const err = await client.verification
      .init({ callback_url: CALLBACK, user_id: 'u-1', min_age: 18 })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(err).toBeInstanceOf(AuthenticationError);
    expect((err as AuthenticationError).errorCode).toBe('SECRET_KEY_REQUIRED');
    expect((err as AuthenticationError).httpStatus).toBe(403);
    expect(mock.requestCount).toBe(1);
  });
});

/**
 * An ID verification session stores min_age 0 from this release, so the API
 * leaves `checks.age.gate` out of its result (the key is `omitempty`). The
 * parser must read the missing gate as "no gate", never as an age.
 */
describe('SessionResult of an ID verification (no checks.age.gate)', () => {
  it('parses a passed ID verification without a gate', () => {
    const result = SessionResult.fromObject({
      token: 'xtk_id',
      status: 'success',
      verified: true,
      verification_type: 'full',
      checks: {
        liveness: { performed: true, passed: true },
        age: { performed: false, passed: false },
        document: { performed: true, passed: true, document_type: 'passport', country: 'DE' },
        face_match: { performed: true, passed: true },
      },
    });

    expect(result.isVerified()).toBe(true);
    expect(result.checks.age).toEqual({ performed: false, passed: false, gate: null });
    expect(result.ageBracket()).toBeNull();
    expect(result.checks.document.passed).toBe(true);
    expect(result.checks.faceMatch.passed).toBe(true);
  });
});
