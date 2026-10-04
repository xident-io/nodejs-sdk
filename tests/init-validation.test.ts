import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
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

function setup(apiKey = 'sk_test_abc'): { mock: MockTransport; client: Xident } {
  const mock = new MockTransport();
  mock.queueSuccess({ token: 'xit_ok', verify_url: 'https://verify.xident.io?t=xit_ok' });
  return { mock, client: new Xident(apiKey, { transport: mock.fetch }) };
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

/**
 * Send `params` and return the body that went on the wire. Also asserts the
 * request went to POST https://api.xident.io/verify/v1/init: a test that only
 * counted requests would stay green if init posted to the wrong path.
 */
async function sentBody(params: InitParams, apiKey?: string): Promise<Record<string, unknown>> {
  const { mock, client } = setup(apiKey);
  await client.verification.init(params);
  expect(mock.requestCount).toBe(1);
  expect(mock.lastRequest?.method).toBe('POST');
  expect(mock.lastRequest?.url).toBe('https://api.xident.io/verify/v1/init');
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
    expect(body).toEqual({
      callback_url: CALLBACK,
      user_id: 'u-1',
      purpose: 'id_verification',
      min_age: 0,
    });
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
    expect(body).toEqual({
      callback_url: CALLBACK,
      user_id: 'u-1',
      purpose: 'id_verification',
      verification_mode: mode,
    });
  });

  it('still requires user_id', async () => {
    await expectRefused(
      untyped({ callback_url: CALLBACK, purpose: 'id_verification' }),
      'MISSING_USER_ID',
    );
  });
});

describe('verification.init: what goes on the wire', () => {
  it('sends every setting of an age verification unchanged', async () => {
    const body = await sentBody({
      callback_url: CALLBACK,
      user_id: 'u-1',
      min_age: 21,
      purpose: 'age_verification',
      verification_mode: 'document',
      liveness_difficulty: 'hard',
    });
    expect(body).toEqual({
      callback_url: CALLBACK,
      user_id: 'u-1',
      min_age: 21,
      purpose: 'age_verification',
      verification_mode: 'document',
      liveness_difficulty: 'hard',
    });
  });

  it.each(['ak_live_agent', 'ak_test_agent'])('works with an agent key (%s)', async (key) => {
    const { mock, client } = setup(key);
    await client.verification.init({ callback_url: CALLBACK, user_id: 'u-1', min_age: 18 });

    expect(mock.lastRequest?.url).toBe('https://api.xident.io/verify/v1/init');
    expect(mock.lastRequest?.headers['X-API-Key']).toBe(key);
    expect(JSON.parse(String(mock.lastRequest?.body))).toEqual({
      callback_url: CALLBACK,
      user_id: 'u-1',
      min_age: 18,
    });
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
 * Real payloads: `tenant_result_v1.golden.json` is the API's own golden
 * (api `internal/domain/services/testdata/tenant_result_v1.golden.json`,
 * gate 21). `tenant_result_v1_id_no_gate.json` is the same result with
 * `checks.age.gate` removed: from this release an ID verification stores
 * min_age 0, so the API leaves the gate out (`omitempty`), while the age
 * check still reads performed and passed from the document date of birth.
 * `tenant_result_v1_xident_id_reuse.json` is the shape of a Xident ID reuse,
 * built from the API code (see the reuse tests below).
 */
function fixture(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'testdata', name), 'utf8')) as Record<
    string,
    unknown
  >;
}

describe('SessionResult of an ID verification (no checks.age.gate)', () => {
  const id = SessionResult.fromObject(fixture('tenant_result_v1_id_no_gate.json'));

  it('parses the missing gate as no gate, never as an age', () => {
    expect(id.isVerified()).toBe(true);
    expect(id.checks.age).toEqual({ performed: true, passed: true, gate: null });
    expect(id.ageBracket()).toBeNull();
    expect(id.checks.document.passed).toBe(true);
    expect(id.checks.faceMatch.passed).toBe(true);
  });

  it('is not an age verification: provesAge is false for every age', () => {
    for (const age of [12, 15, 18, 21, 25]) {
      expect(id.provesAge(age), String(age)).toBe(false);
    }
  });
});

describe('SessionResult.provesAge', () => {
  const golden = fixture('tenant_result_v1.golden.json'); // gate 21, success

  it('is true up to the gate and false above it', () => {
    const r = SessionResult.fromObject(golden);
    expect(r.provesAge(18)).toBe(true);
    expect(r.provesAge(19)).toBe(true);
    expect(r.provesAge(21)).toBe(true);
    expect(r.provesAge(25)).toBe(false); // an older 21+ result does not prove 25+
  });

  it('is false when the session did not pass, whatever the gate says', () => {
    for (const status of ['failed', 'canceled', 'pending', 'in_progress', 'expired']) {
      const r = SessionResult.fromObject({ ...golden, status, verified: false });
      expect(r.provesAge(18), status).toBe(false);
    }
  });

  it('is false when verified is false, even with status success', () => {
    const r = SessionResult.fromObject({ ...golden, verified: false });
    expect(r.provesAge(18)).toBe(false);
  });

  it('treats a gate of 0 as no gate', () => {
    const checks = golden['checks'] as Record<string, unknown>;
    const r = SessionResult.fromObject({
      ...golden,
      checks: { ...checks, age: { performed: true, passed: true, gate: 0 } },
    });
    expect(r.provesAge(12)).toBe(false);
    expect(r.provesAge(0)).toBe(false); // even a caller asking for no age gets no proof from gate 0
    expect(r.ageBracket()).toBeNull();
  });

  it('is false for a result with no checks at all', () => {
    const r = SessionResult.fromObject({ token: 'xtk_x', status: 'success', verified: true });
    expect(r.provesAge(12)).toBe(false);
  });
});

/**
 * A returning user who reused their Xident ID (`/accounts/reuse`): the
 * session passes with `verification_type` `xident_id` and the gate, but
 * `checks.age.performed` and `passed` are false, because this session
 * captured no new evidence. Built from the API code (api PR #45 at c2d6890:
 * internal/api/handlers/verify/account_reuse.go completes the session with
 * kind xident_id; session_result_view.go buildResultChecks sets the gate from
 * the session's min_age and performed/passed only from an age result or a
 * document date of birth).
 */
describe('SessionResult of a Xident ID reuse (gate, but no age check in this session)', () => {
  const reuse = SessionResult.fromObject(fixture('tenant_result_v1_xident_id_reuse.json'));

  it('parses the reuse shape', () => {
    expect(reuse.isVerified()).toBe(true);
    expect(reuse.verificationType).toBe('xident_id');
    expect(reuse.checks.age).toEqual({ performed: false, passed: false, gate: 21 });
  });

  it('proves its gate: true for 18 and 21, false for 25', () => {
    expect(reuse.provesAge(18)).toBe(true);
    expect(reuse.provesAge(21)).toBe(true);
    expect(reuse.provesAge(25)).toBe(false);
    expect(reuse.ageBracket()).toBe(21);
  });
});
