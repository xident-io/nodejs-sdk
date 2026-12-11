/**
 * Face 2FA enrollment state — the response of
 * `GET /verify/v1/2fa/users/{user_id}`.
 *
 * Reports whether one of YOUR users (your own opaque user namespace,
 * scoped to the website of your secret key) has an active face enrollment.
 */
export class Face2FAEnrollment {
  /** Whether the user has an active face enrollment. */
  readonly enrolled: boolean;
  /** When the face was enrolled (RFC 3339), or `null` if not enrolled. */
  readonly enrolledAt: string | null;

  private constructor(enrolled: boolean, enrolledAt: string | null) {
    this.enrolled = enrolled;
    this.enrolledAt = enrolledAt;
  }

  static fromObject(data: Record<string, unknown>): Face2FAEnrollment {
    return new Face2FAEnrollment(
      Boolean(data['enrolled']),
      (data['enrolled_at'] as string) ?? null,
    );
  }
}
