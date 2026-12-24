/**
 * Verification session states, as returned by
 * `GET /verify/v1/result/{token}` in the `status` field.
 *
 * The result endpoint and the webhooks use these words. The `?status=` of the
 * browser callback has only three of them: `success`, `failed` and `canceled`.
 * It can say `canceled` while the result says `pending_tenant_review`: the
 * visitor left while a person still checks the document.
 *
 * The callback value is only a hint: it arrives as an unsigned browser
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

  /**
   * The API never sends this word: it reports such a session as `success`. It
   * stays here so that older code still compiles.
   */
  Claimed: 'claimed',

  /** The time ran out: the visitor did not finish, or nobody decided the review. Terminal. */
  Expired: 'expired',

  /**
   * A document waits for a person's review. Not terminal. Show the visitor
   * "under review", and do not start a new verification: the decision comes as
   * the webhook `review.approved` or `review.rejected`.
   */
  PendingTenantReview: 'pending_tenant_review',

  /**
   * The reviewer asked for new photos. Not terminal, and not a refusal. Xident
   * starts nothing by itself: a person who still has the page open can take the
   * photos there. If the person has left the page, start a new verification.
   */
  AwaitingRetake: 'awaiting_retake',

  /**
   * The person tried again on the page, and a new session replaced this one.
   * Terminal, and not a refusal. The new token comes with the next callback or
   * webhook: match it by the external user id.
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

/** The states of a session that has ended. */
const TERMINAL_STATUSES: ReadonlySet<SessionStatus> = new Set([
  SessionStatus.Success,
  SessionStatus.Failed,
  SessionStatus.Canceled,
  SessionStatus.Claimed,
  SessionStatus.Expired,
  SessionStatus.Retaken,
]);

/**
 * Whether the session has ended. A `failed` one can still change, for example to
 * `retaken` when the person tries again on the page.
 */
export function isTerminalStatus(status: SessionStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}
