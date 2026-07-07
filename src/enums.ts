/**
 * Verification session lifecycle states, as returned by
 * `GET /verify/v1/result/{token}` in the `status` field.
 *
 * Mirrors the Go API's session status values exactly — note the American
 * spelling `"canceled"`.
 *
 * ⚠️ Do not confuse this with the browser callback. When the widget redirects
 * back to your `callback_url` it sends a SEPARATE `status` query parameter that
 * is one of `success` | `failed` | `cancelled` (British spelling, two L's).
 * That callback value is only a hint — always call `getResult()` and read the
 * authoritative status below.
 */
export const SessionStatus = {
  Pending: 'pending',
  InProgress: 'in_progress',
  Completed: 'completed',
  Failed: 'failed',
  /** Result-DTO status (American spelling). The callback param is `cancelled`. */
  Canceled: 'canceled',
  Claimed: 'claimed',
} as const;

export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

/** Terminal states where no further changes are possible. */
const TERMINAL_STATUSES: ReadonlySet<SessionStatus> = new Set([
  SessionStatus.Completed,
  SessionStatus.Failed,
  SessionStatus.Canceled,
  SessionStatus.Claimed,
]);

/** Check if a status is terminal (no more changes possible). */
export function isTerminalStatus(status: SessionStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}
