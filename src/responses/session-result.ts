import { SessionStatus, isTerminalStatus } from '../enums.js';

/**
 * Verification session result — the response of `GET /verify/v1/result/{token}`.
 *
 * Every field here maps 1:1 to a field the `/result` DTO actually returns. The
 * lookup key is the `xtk_` result token the widget appended to your
 * `callback_url` (exposed again here as {@link SessionResult.token}), never the
 * `xit_` init token. Use the helper methods to check the verification outcome.
 */
export class SessionResult {
  /** The `xtk_` result token this session is addressed by. */
  readonly token: string;
  readonly status: SessionStatus;
  readonly livenessResult: Record<string, unknown> | null;
  readonly ageResult: Record<string, unknown> | null;
  readonly ocrResult: Record<string, unknown> | null;
  readonly faceMatchResult: Record<string, unknown> | null;
  readonly ocrTaskId: string | null;
  readonly countryCode: string | null;
  readonly regime: string | null;
  readonly requiredMethods: string[] | null;
  readonly remainingAttempts: number | null;
  readonly createdAt: string;
  readonly expiresAt: string | null;

  private constructor(data: {
    token: string;
    status: SessionStatus;
    livenessResult: Record<string, unknown> | null;
    ageResult: Record<string, unknown> | null;
    ocrResult: Record<string, unknown> | null;
    faceMatchResult: Record<string, unknown> | null;
    ocrTaskId: string | null;
    countryCode: string | null;
    regime: string | null;
    requiredMethods: string[] | null;
    remainingAttempts: number | null;
    createdAt: string;
    expiresAt: string | null;
  }) {
    this.token = data.token;
    this.status = data.status;
    this.livenessResult = data.livenessResult;
    this.ageResult = data.ageResult;
    this.ocrResult = data.ocrResult;
    this.faceMatchResult = data.faceMatchResult;
    this.ocrTaskId = data.ocrTaskId;
    this.countryCode = data.countryCode;
    this.regime = data.regime;
    this.requiredMethods = data.requiredMethods;
    this.remainingAttempts = data.remainingAttempts;
    this.createdAt = data.createdAt;
    this.expiresAt = data.expiresAt;
  }

  /** Session completed successfully (age verification passed). */
  isVerified(): boolean {
    return this.status === SessionStatus.Completed;
  }

  /** Session failed verification. */
  isFailed(): boolean {
    return this.status === SessionStatus.Failed;
  }

  /** Session is still in progress (pending or in_progress). */
  isPending(): boolean {
    return (
      this.status === SessionStatus.Pending ||
      this.status === SessionStatus.InProgress
    );
  }

  /** Session has reached a terminal state (no more changes possible). */
  isTerminal(): boolean {
    return isTerminalStatus(this.status);
  }

  /** The verified age bracket (12, 15, 18, 21, 25) or null if not yet determined. */
  ageBracket(): number | null {
    if (!this.ageResult) return null;
    const bracket = this.ageResult['verified_bracket'];
    if (bracket != null) return Number(bracket);
    const estimated = this.ageResult['estimated_age'];
    if (estimated != null) return Number(estimated);
    return null;
  }

  /** How the age was verified (e.g. "ml_fast", "ocr", "self_declaration"). */
  method(): string | null {
    if (!this.ageResult) return null;
    return (this.ageResult['method'] as string) ?? null;
  }

  static fromObject(data: Record<string, unknown>): SessionResult {
    const statusStr = String(data['status'] ?? 'pending');
    const validStatuses = Object.values(SessionStatus) as string[];
    const status = validStatuses.includes(statusStr)
      ? (statusStr as SessionStatus)
      : SessionStatus.Pending;

    return new SessionResult({
      token: String(data['token'] ?? ''),
      status,
      livenessResult: (data['liveness_result'] as Record<string, unknown>) ?? null,
      ageResult: (data['age_result'] as Record<string, unknown>) ?? null,
      ocrResult: (data['ocr_result'] as Record<string, unknown>) ?? null,
      faceMatchResult: (data['face_match_result'] as Record<string, unknown>) ?? null,
      ocrTaskId: (data['ocr_task_id'] as string) ?? null,
      countryCode: (data['country_code'] as string) ?? null,
      regime: (data['regime'] as string) ?? null,
      requiredMethods: (data['required_methods'] as string[]) ?? null,
      remainingAttempts:
        data['remaining_attempts'] != null
          ? Number(data['remaining_attempts'])
          : null,
      createdAt: String(data['created_at'] ?? ''),
      expiresAt: (data['expires_at'] as string) ?? null,
    });
  }
}
