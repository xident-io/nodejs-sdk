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
   * and `user_id` (if you supplied one) as query parameters. Read `token`
   * from the query string and pass it to {@link Verification.getResult} —
   * never reuse the `xit_` init token for the result lookup.
   */
  callback_url: string;
  /**
   * Minimum age to verify. Range 1–99. When `purpose` is `"id_verification"`
   * a value of 0 is also allowed (no age threshold — identity only).
   */
  min_age?: number;
  /** URL to redirect the user to on success. */
  success_url?: string;
  /** URL to redirect the user to on failure. */
  failed_url?: string;
  /** Your internal user ID for correlation (echoed back on the callback). */
  user_id?: string;
  /** Widget theme: `"light"`, `"dark"` or `"system"` (default). */
  theme?: Theme;
  /** Widget locale (e.g. "en", "de", "fr"). */
  locale?: string;
  /** Arbitrary opaque metadata string (max 500 chars). */
  metadata?: string;
  /** What to prove: `"age_verification"` (default) or `"id_verification"`. */
  purpose?: VerificationPurpose;

  /**
   * Overrides the rule engine's choice of methods for this session:
   * `'auto'` (default), `'document'` to force document + face match, or
   * `'facial'` to force on-device age estimation.
   *
   * Composes with `min_age` rather than replacing it — `'document'` with
   * `min_age: 21` still enforces 21, it just insists the proof be a document.
   */
  verification_mode?: 'auto' | 'document' | 'facial';
  /** Override the number of liveness actions: `"easy"`, `"medium"` or `"hard"`. */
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

/**
 * Verification resource — create init tokens and retrieve session results.
 */
export class Verification {
  constructor(private readonly http: HttpClient) {}

  /**
   * Create an init token for starting a verification session.
   *
   * Returns a token and the full URL to redirect the user to.
   * The token is valid for 10 minutes.
   */
  async init(params: InitParams): Promise<InitResult> {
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
