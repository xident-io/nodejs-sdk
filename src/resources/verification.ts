import { ValidationError } from '../errors/index.js';
import { HttpClient } from '../http-client.js';
import { InitResult } from '../responses/init-result.js';
import { SessionResult } from '../responses/session-result.js';

/** What the verification session proves. Defaults to `"age_verification"`. */
export type VerificationPurpose = 'age_verification' | 'id_verification';

/** Widget colour theme. Defaults to `"system"` (follows the device setting). */
export type Theme = 'light' | 'dark' | 'system';

/** How many liveness actions the widget requires. */
export type LivenessDifficulty = 'easy' | 'medium' | 'hard';

/** Parameters for creating a verification init token. */
export interface InitParams {
  /**
   * URL the widget redirects the browser back to when it finishes.
   *
   * Must be HTTPS (or `http://localhost` for local development). This is a
   * browser GET redirect, NOT a webhook: the widget appends `status`
   * (`success` | `failed` | `canceled`), `token` (the `xtk_` result token)
   * and `user_id` as query parameters. Read `token`
   * from the query string and pass it to {@link Verification.getResult} —
   * never reuse the `xit_` init token for the result lookup.
   */
  callback_url: string;
  /**
   * Required. Your own identifier for the person being verified. It comes
   * back on the callback and in the result (`externalUserId`). It is sent
   * exactly as given. A missing, empty or spaces-only value is refused with
   * `MISSING_USER_ID` before any request is sent.
   */
  user_id: string;
  /**
   * For `age_verification`: a whole number from 12 to 25, unless the website
   * uses Auto Mode (a content category). Xident stores it exactly: an ID
   * document is checked at that age, and the camera check starts from the
   * next of 12, 15, 18, 21 or 25 at or above it; the strictness setting and
   * country rules can make it use an older model age. So 19 is checked at 19
   * on a document and from 21 on the camera. The SDK sends the value as given.
   *
   * In Auto Mode you may leave it out: the session then uses the highest of
   * three ages: the local rule for the visitor's country (the content
   * category's default where there is none), the website's own saved minimum
   * age, and a `min_age` you send, so a `min_age` you send can only raise it.
   * Without Auto Mode the API refuses a missing `min_age` with
   * `INVALID_MIN_AGE`. A missing `min_age` (or 0) is sent to the API, which
   * knows whether the website is in Auto Mode. Xident recommends Auto Mode
   * without `min_age`.
   *
   * An `id_verification` takes no `min_age`: leave it out, or send 0.
   * Any other value is refused with `INVALID_MIN_AGE` before any request is
   * sent.
   */
  min_age?: number;
  /** URL to redirect the user to on success. */
  success_url?: string;
  /** URL to redirect the user to on failure. */
  failed_url?: string;
  /** Widget theme: `"light"`, `"dark"` or `"system"` (default). */
  theme?: Theme;
  /** Widget locale (e.g. "en", "de", "fr"). */
  locale?: string;
  /** Arbitrary opaque metadata string (max 500 chars). */
  metadata?: string;
  /**
   * What to prove: `"age_verification"` (default) or `"id_verification"`.
   * An ID verification always requires liveness, a document and a face match.
   */
  purpose?: VerificationPurpose;

  /**
   * Overrides the rule engine's choice of methods for this session:
   * `'auto'` (default), `'document'` to force document + face match, or
   * `'facial'` to force on-device age estimation.
   *
   * Composes with `min_age` rather than replacing it — `'document'` with
   * `min_age: 21` still enforces 21, it just insists the proof be a document.
   *
   * `'facial'` cannot be combined with `purpose: 'id_verification'`, which
   * always needs a document. That pair is refused with
   * `INVALID_VERIFICATION_MODE` before any request is sent.
   */
  verification_mode?: 'auto' | 'document' | 'facial';
  /**
   * Override the number of liveness actions: `"easy"`, `"medium"` or
   * `"hard"`. The API refuses any other value with `INVALID_LIVENESS_DIFFICULTY`.
   */
  liveness_difficulty?: LivenessDifficulty;

  /**
   * Identity data you already hold about the user, to be checked against the
   * document they present (data match, since 2026-09-05). Any subset of the
   * fields. Needs a document: pair it with `purpose: 'id_verification'` or
   * `verification_mode: 'document'`. The values never reach the browser; the
   * result carries only verdicts, per field, in `checks.dataMatch`.
   */
  expected?: ExpectedIdentity;
  /**
   * What a mismatch does. `'report'` (default): reported in the result, the
   * outcome is unchanged. `'review'`: any mismatch sends the session to your
   * review queue with reason `data_mismatch`. Only meaningful with `expected`.
   */
  mismatch_policy?: MismatchPolicy;
}

/** What you already know about the user, for the data match. All optional. */
export interface ExpectedIdentity {
  first_name?: string;
  last_name?: string;
  /** YYYY-MM-DD. */
  date_of_birth?: string;
  document_number?: string;
  /** ISO 3166-1 alpha-2, e.g. `"DE"`. */
  nationality?: string;
}

/** See {@link InitParams.mismatch_policy}. */
export type MismatchPolicy = 'report' | 'review';

/** The lowest and highest `min_age` an age verification accepts. */
const MIN_AGE_FLOOR = 12;
const MIN_AGE_CEILING = 25;

// The messages are the API's own (`POST /verify/v1/init`), so a caller sees
// the same code and the same text whether the SDK or the API refused the
// request.
const MISSING_CALLBACK_URL_MESSAGE = 'callback_url is required';
const INVALID_REQUEST_MESSAGE = 'invalid request body';
const INVALID_PURPOSE_MESSAGE = "purpose must be 'age_verification' or 'id_verification'";
const MISSING_USER_ID_MESSAGE =
  'user_id is required: pass your own identifier for the person being verified';
const INVALID_MIN_AGE_MESSAGE =
  'min_age must be a whole number from 12 to 25. An id_verification takes no min_age.';
const FACIAL_ID_MESSAGE =
  'verification_mode facial cannot be combined with purpose id_verification, which always requires a document';

function invalid(message: string, code: string): ValidationError {
  // No request was sent, so there is no request id. The status is 400, the
  // status the API answers the same request with.
  return new ValidationError(message, code, null, 400);
}

/** A value the API's JSON decoder cannot read into a string field. */
function isWrongType(value: unknown): boolean {
  return value !== undefined && value !== null && typeof value !== 'string';
}

/**
 * Checks the init parameters the API would refuse with 400, so the caller
 * gets the error without a network round trip. The API applies the same
 * rules, in the same order (callback_url, user_id, purpose, min_age,
 * verification_mode); this only reports them earlier.
 *
 * One rule is left to the API: an age verification with no `min_age` (or 0)
 * is sent as it is. A website in Auto Mode may leave the age out, and only
 * the API knows whether the website is in Auto Mode. A website that is not
 * gets 400 `INVALID_MIN_AGE` from the API itself.
 */
function validateInitParams(params: InitParams): void {
  // Plain JavaScript callers (or a request body passed straight through) are
  // not held to the TypeScript type, so every value is checked at run time.
  // A value of the wrong JSON type never reaches the API's own rules: its
  // decoder refuses the whole body with INVALID_REQUEST.
  const callbackUrl: unknown = params.callback_url;
  const userId: unknown = params.user_id;
  const purpose: unknown = params.purpose;
  if (isWrongType(callbackUrl) || isWrongType(userId) || isWrongType(purpose)) {
    throw invalid(INVALID_REQUEST_MESSAGE, 'INVALID_REQUEST');
  }
  if (typeof callbackUrl !== 'string' || callbackUrl === '') {
    throw invalid(MISSING_CALLBACK_URL_MESSAGE, 'MISSING_CALLBACK_URL');
  }
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw invalid(MISSING_USER_ID_MESSAGE, 'MISSING_USER_ID');
  }
  // An empty purpose means the default, age_verification, as at the API.
  if (purpose !== undefined && purpose !== null && purpose !== '' &&
      purpose !== 'age_verification' && purpose !== 'id_verification') {
    throw invalid(INVALID_PURPOSE_MESSAGE, 'INVALID_PURPOSE');
  }

  const minAge: unknown = params.min_age;
  if (purpose === 'id_verification') {
    if (minAge !== undefined && minAge !== null && minAge !== 0) {
      throw invalid(INVALID_MIN_AGE_MESSAGE, 'INVALID_MIN_AGE');
    }
    if (params.verification_mode === 'facial') {
      throw invalid(FACIAL_ID_MESSAGE, 'INVALID_VERIFICATION_MODE');
    }
    return;
  }

  // Every other purpose left here is an age verification. A missing age (or
  // 0, which the API reads the same way) goes to the API: see above.
  if (minAge === undefined || minAge === null || minAge === 0) {
    return;
  }
  if (
    typeof minAge !== 'number' ||
    !Number.isInteger(minAge) ||
    minAge < MIN_AGE_FLOOR ||
    minAge > MIN_AGE_CEILING
  ) {
    throw invalid(INVALID_MIN_AGE_MESSAGE, 'INVALID_MIN_AGE');
  }
}

/**
 * Verification resource — create init tokens and retrieve session results.
 */
export class Verification {
  constructor(private readonly http: HttpClient) {}

  /**
   * Create an init token for starting a verification session.
   *
   * Returns a token and the full URL to redirect the user to.
   * The token is valid for 10 minutes. Every setting of the session comes
   * from this call; nothing the browser sends can change it.
   *
   * Needs your secret key: the API answers a public key (`pk_`) with 403
   * `SECRET_KEY_REQUIRED`, and this SDK refuses one in its constructor.
   *
   * @throws {ValidationError} before any request is sent, status 400, with
   *   the API's code: `INVALID_REQUEST` (`callback_url`, `user_id` or
   *   `purpose` not a string), `MISSING_CALLBACK_URL`, `MISSING_USER_ID` (no
   *   `user_id`), `INVALID_PURPOSE` (not `age_verification` or
   *   `id_verification`), `INVALID_MIN_AGE` (an age verification with a
   *   `min_age` that is set but is not a whole number from 12 to 25, or an
   *   ID verification with a `min_age` other than 0) or
   *   `INVALID_VERIFICATION_MODE` (`id_verification` with `facial`). An age
   *   verification with no `min_age` (or 0) is sent: the API answers it with
   *   400 `INVALID_MIN_AGE`, also a {@link ValidationError}, unless the
   *   website uses Auto Mode.
   */
  async init(params: InitParams): Promise<InitResult> {
    validateInitParams(params);
    const response = await this.http.post('/init', params as unknown as Record<string, unknown>);
    return InitResult.fromObject(response.data ?? {});
  }

  /**
   * Get the verification result for a token.
   *
   * Pass the `xtk_` result token that the widget appended to your
   * `callback_url` as the `token` query parameter — NOT the `xit_` init
   * token from {@link init}. Call this after the user returns from the
   * widget; never trust the callback's `status` parameter alone, always
   * re-verify server-side here.
   */
  async getResult(token: string): Promise<SessionResult> {
    if (!token) {
      throw new Error('Token cannot be empty');
    }
    const response = await this.http.get(`/result/${encodeURIComponent(token)}`);
    return SessionResult.fromObject(response.data ?? {});
  }
}
