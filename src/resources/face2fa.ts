import { HttpClient } from '../http-client.js';
import { Face2FAChallenge } from '../responses/face-2fa-challenge.js';
import { Face2FAEnrollment } from '../responses/face-2fa-enrollment.js';
import { Face2FAStatus } from '../responses/face-2fa-status.js';

/** Parameters shared by {@link Face2FA.register} and {@link Face2FA.verify}. */
export interface Face2FASubmitParams {
  /**
   * YOUR identifier for the user (max 255 chars). Opaque to Xident — it only
   * needs to be stable so a later `verify` finds the `register`ed face.
   */
  user_id: string;
  /**
   * Base64-encoded face image (max ~10 MB of base64, ≈7.5 MB decoded — the
   * same ceiling as the document upload path).
   */
  image: string;
}

/** Result of {@link Face2FA.deleteUser}. */
export interface Face2FADeleteResult {
  /** Always `true` — the delete is idempotent. */
  deleted: boolean;
}

/**
 * Face 2FA resource — standalone face-based second factor for your users.
 *
 * Both mutating calls are async on the server (embedding extraction runs in
 * a worker): they return a challenge in `processing` status, and you poll
 * {@link getStatus} for the pass/fail verdict. The API returns pass/fail
 * only — never confidence scores or biometric data.
 */
export class Face2FA {
  constructor(private readonly http: HttpClient) {}

  /**
   * Register (enroll) a face for one of your users.
   *
   * Stores — or replaces — the face embedding for `user_id`. Async: poll
   * {@link getStatus} with the returned challenge ID. Registration is free
   * of charge.
   */
  async register(params: Face2FASubmitParams): Promise<Face2FAChallenge> {
    this.validateSubmitParams(params);
    const response = await this.http.post(
      '/2fa/register',
      params as unknown as Record<string, unknown>,
    );
    return Face2FAChallenge.fromObject(response.data ?? {});
  }

  /**
   * Verify a face against the user's enrolled embedding.
   *
   * 1:1 comparison, server-side. Async: poll {@link getStatus} with the
   * returned challenge ID for the pass/fail verdict.
   */
  async verify(params: Face2FASubmitParams): Promise<Face2FAChallenge> {
    this.validateSubmitParams(params);
    const response = await this.http.post(
      '/2fa/verify',
      params as unknown as Record<string, unknown>,
    );
    return Face2FAChallenge.fromObject(response.data ?? {});
  }

  /**
   * Poll the result of a {@link register} or {@link verify} call.
   *
   * Keep polling while `isProcessing()`; gate on `hasPassed()` once
   * `isTerminal()`. Challenges expire if no result lands before
   * `expiresAt` — an expired challenge is terminal with `passed: false`
   * and `failureReason: "expired"`.
   */
  async getStatus(challengeId: string): Promise<Face2FAStatus> {
    if (!challengeId) {
      throw new Error('Challenge ID cannot be empty');
    }
    const response = await this.http.get(
      `/2fa/status/${encodeURIComponent(challengeId)}`,
    );
    return Face2FAStatus.fromObject(response.data ?? {});
  }

  /**
   * Check whether a user has a 2FA face enrolled.
   *
   * Queries your own opaque user namespace only (scoped to the website of
   * your secret key) — use it to
   * decide whether to offer face 2FA at login.
   */
  async getUser(userId: string): Promise<Face2FAEnrollment> {
    if (!userId) {
      throw new Error('User ID cannot be empty');
    }
    const response = await this.http.get(
      `/2fa/users/${encodeURIComponent(userId)}`,
    );
    return Face2FAEnrollment.fromObject(response.data ?? {});
  }

  /**
   * Delete a user's 2FA face enrollment (GDPR hard delete).
   *
   * Idempotent — succeeds whether or not an enrollment existed.
   */
  async deleteUser(userId: string): Promise<Face2FADeleteResult> {
    if (!userId) {
      throw new Error('User ID cannot be empty');
    }
    const response = await this.http.delete(
      `/2fa/users/${encodeURIComponent(userId)}`,
    );
    return { deleted: Boolean(response.data?.['deleted']) };
  }

  private validateSubmitParams(params: Face2FASubmitParams): void {
    if (!params.user_id) {
      throw new Error('user_id cannot be empty');
    }
    if (!params.image) {
      throw new Error('image cannot be empty');
    }
  }
}
