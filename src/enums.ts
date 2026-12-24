/**
 * Verification session states, as returned by
 * `GET /verify/v1/result/{token}` in the `status` field.
 *
 * The API uses ONE vocabulary for the outcome across every surface — the
 * result endpoint, the webhook payload and the browser callback's `?status=`
 * query parameter all use these same words. Earlier versions of this SDK
 * documented a spelling difference between the callback and the result
 * endpoint; that is no longer true.
 *
 * The callback value is still only a hint — it arrives as an unsigned browser
 * redirect, so always call `getResult()` and read the authoritative status.
 */
export const SessionStatus = {
  Pending: 'pending',
  InProgress: 'in_progress',

  /**
   * The PASS verdict: the user met the age threshold and every required
   * check passed.
   *
   * This is a verdict, not a lifecycle marker. A session that ran to the end
   * of the flow but did not meet the threshold is `Failed`, not this.
   */
  Success: 'success',

  /**
   * @deprecated The API renamed this verdict from `"completed"` to
   * `"success"` in July 2026, because "completed" described a lifecycle and
   * was read by at least one integrator as "the flow finished" regardless of
   * the age result. Use {@link SessionStatus.Success}.
   *
   * This alias deliberately carries the NEW value, so existing
   * `status === SessionStatus.Completed` code keeps returning true for a
   * verified user. Had it kept the old literal it would still typecheck and
   * quietly report every verified user as unverified.
   */
  Completed: 'success',

  Failed: 'failed',
  Canceled: 'canceled',
  Claimed: 'claimed',

  /** The session ran out of time before it finished. Terminal. */
  Expired: 'expired',

  /**
   * A document waits for a person's review. Not terminal: the decision turns
   * it into `Success` or `Failed`, or into `AwaitingRetake`. Show the visitor
   * "under review", and do not start a new session.
   */
  PendingTenantReview: 'pending_tenant_review',

  /**
   * The reviewer asked the person to try again. Not terminal: a new session
   * (the retake) is created, and this one becomes `Retaken`.
   */
  AwaitingRetake: 'awaiting_retake',

  /**
   * A retake replaced this session. Terminal: read the result of the new
   * session instead.
   */
  Retaken: 'retaken',
} as const;

export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

/**
 * The value the pass verdict carried before July 2026.
 *
 * Kept only so an SDK pointed at a deployment older than that rename still
 * behaves — an SDK outlives a rollout window, and gets aimed at self-hosted
 * and lagging installs long after our own migration finished.
 */
const LEGACY_SUCCESS = 'completed';

/**
 * Map a raw wire status onto the current vocabulary.
 *
 * Returns `null` for anything unrecognised, so the caller decides what to do
 * with it rather than this function inventing a verdict.
 */
export function normalizeStatus(raw: string): SessionStatus | null {
  const value = raw === LEGACY_SUCCESS ? SessionStatus.Success : raw;
  return (Object.values(SessionStatus) as string[]).includes(value)
    ? (value as SessionStatus)
    : null;
}

/** Terminal states where no further changes are possible. */
const TERMINAL_STATUSES: ReadonlySet<SessionStatus> = new Set([
  SessionStatus.Success,
  SessionStatus.Failed,
  SessionStatus.Canceled,
  SessionStatus.Claimed,
  SessionStatus.Expired,
  SessionStatus.Retaken,
]);

/** Check if a status is terminal (no more changes possible). */
export function isTerminalStatus(status: SessionStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}
