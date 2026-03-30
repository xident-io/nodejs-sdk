/**
 * Verification session lifecycle states.
 *
 * Mirrors the Go API's session status values exactly.
 */
export const SessionStatus = {
  Pending: 'pending',
  InProgress: 'in_progress',
  Completed: 'completed',
  Failed: 'failed',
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
