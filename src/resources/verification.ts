import { HttpClient } from '../http-client.js';
import { InitResult } from '../responses/init-result.js';
import { SessionResult } from '../responses/session-result.js';

/** Parameters for creating a verification init token. */
export interface InitParams {
  /** URL to receive the verification result callback. */
  callback_url: string;
  /** Minimum age to verify (e.g. 18, 21). */
  min_age?: number;
  /** URL to redirect the user to on success. */
  success_url?: string;
  /** URL to redirect the user to on failure. */
  failed_url?: string;
  /** Your internal user ID for correlation. */
  user_id?: string;
  /** Widget theme ("light" or "dark"). */
  theme?: string;
  /** Widget locale (e.g. "en", "de", "fr"). */
  locale?: string;
  /** Arbitrary metadata string (max 500 chars). */
  metadata?: string;
  /** Liveness challenge difficulty ("easy", "medium", "hard"). */
  liveness_difficulty?: string;
  /** Verification purpose for display to the user. */
  purpose?: string;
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
   * The token is valid for 10 minutes.
   */
  async init(params: InitParams): Promise<InitResult> {
    const response = await this.http.post('/init', params as unknown as Record<string, unknown>);
    return InitResult.fromObject(response.data ?? {});
  }

  /**
   * Get the verification result for a token.
   *
   * Call this after the user returns from the verification widget.
   * NEVER trust URL parameters alone — always re-verify server-side.
   */
  async getResult(token: string): Promise<SessionResult> {
    if (!token) {
      throw new Error('Token cannot be empty');
    }
    const response = await this.http.get(`/status/${encodeURIComponent(token)}`);
    return SessionResult.fromObject(response.data ?? {});
  }
}
