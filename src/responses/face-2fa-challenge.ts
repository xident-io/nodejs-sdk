import type { Face2FAChallengeStatus } from './face-2fa-status.js';

/**
 * Result of submitting a face 2FA register or verify call.
 *
 * Both endpoints are async: they return a challenge in `processing` status.
 * Poll `face2fa.getStatus(challenge.challengeId)` for the pass/fail verdict.
 */
export class Face2FAChallenge {
  /** Challenge ID — pass to {@link Face2FA.getStatus} to poll the result. */
  readonly challengeId: string;
  /** Initial status — always `"processing"` on a fresh submission. */
  readonly status: Face2FAChallengeStatus;

  private constructor(challengeId: string, status: Face2FAChallengeStatus) {
    this.challengeId = challengeId;
    this.status = status;
  }

  static fromObject(data: Record<string, unknown>): Face2FAChallenge {
    return new Face2FAChallenge(
      String(data['challenge_id'] ?? ''),
      (data['status'] as Face2FAChallengeStatus) ?? 'processing',
    );
  }
}
