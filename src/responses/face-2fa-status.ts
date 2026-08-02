/** What async operation a face 2FA challenge tracks. */
export type Face2FAKind = 'enroll' | 'verify';

/**
 * Lifecycle states of a face 2FA challenge.
 *
 * New challenges are born `processing` (`pending` exists only on legacy
 * rows). `completed`, `failed` and `expired` are terminal.
 */
export type Face2FAChallengeStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'expired';

/**
 * Why a face 2FA challenge failed.
 *
 * Surfaced verbatim from the API so your backend can branch on it. Treat
 * the set as open — new reasons may be added, so always handle a default.
 */
export type Face2FAFailureReason =
  | 'invalid_image'
  | 'no_face_detected'
  | 'not_enrolled'
  | 'face_mismatch'
  | 'blacklist_match'
  | 'expired'
  | 'internal_error';

/** Statuses where no further changes are possible. */
const TERMINAL_STATUSES: ReadonlySet<Face2FAChallengeStatus> = new Set([
  'completed',
  'failed',
  'expired',
] as Face2FAChallengeStatus[]);

/**
 * Face 2FA challenge status — the response of `GET /verify/v1/2fa/status/{id}`.
 *
 * Deliberately carries pass/fail only — the API never returns confidence
 * scores or biometric measurements (a confidence score leaks information
 * about the stored face).
 */
export class Face2FAStatus {
  /** The challenge ID this status is addressed by. */
  readonly challengeId: string;
  /** What the challenge tracks: `"enroll"` or `"verify"`. */
  readonly kind: Face2FAKind;
  readonly status: Face2FAChallengeStatus;
  /**
   * The verdict: `true` on `completed`, `false` on `failed` / `expired`,
   * `null` while the challenge is still processing.
   */
  readonly passed: boolean | null;
  /** Failure reason when {@link passed} is `false`, otherwise `null`. */
  readonly failureReason: Face2FAFailureReason | null;
  /** When the challenge expires if no result lands (RFC 3339). */
  readonly expiresAt: string;
  /** When the challenge reached a terminal state (RFC 3339), or `null`. */
  readonly completedAt: string | null;

  private constructor(data: {
    challengeId: string;
    kind: Face2FAKind;
    status: Face2FAChallengeStatus;
    passed: boolean | null;
    failureReason: Face2FAFailureReason | null;
    expiresAt: string;
    completedAt: string | null;
  }) {
    this.challengeId = data.challengeId;
    this.kind = data.kind;
    this.status = data.status;
    this.passed = data.passed;
    this.failureReason = data.failureReason;
    this.expiresAt = data.expiresAt;
    this.completedAt = data.completedAt;
  }

  /**
   * The challenge PASSED. This is the check to gate on.
   *
   * `false` both for a failed challenge and one still processing — check
   * {@link isTerminal} first when polling.
   */
  hasPassed(): boolean {
    return this.passed === true;
  }

  /** Challenge is still being processed — keep polling. */
  isProcessing(): boolean {
    return this.status === 'pending' || this.status === 'processing';
  }

  /** Challenge has reached a terminal state (no more changes possible). */
  isTerminal(): boolean {
    return TERMINAL_STATUSES.has(this.status);
  }

  static fromObject(data: Record<string, unknown>): Face2FAStatus {
    // An unrecognised status falls back to `processing`, which is neither
    // terminal nor passed — so a caller polling for an outcome keeps polling
    // rather than treating something it does not understand as a verdict
    // (same reasoning as SessionResult's fallback to `pending`).
    const rawStatus = String(data['status'] ?? 'processing');
    const status: Face2FAChallengeStatus = (
      ['pending', 'processing', 'completed', 'failed', 'expired'] as const
    ).includes(rawStatus as Face2FAChallengeStatus)
      ? (rawStatus as Face2FAChallengeStatus)
      : 'processing';

    return new Face2FAStatus({
      challengeId: String(data['challenge_id'] ?? ''),
      kind: (data['kind'] as Face2FAKind) ?? 'verify',
      status,
      passed: typeof data['passed'] === 'boolean' ? data['passed'] : null,
      failureReason: (data['failure_reason'] as Face2FAFailureReason) ?? null,
      expiresAt: String(data['expires_at'] ?? ''),
      completedAt: (data['completed_at'] as string) ?? null,
    });
  }
}
