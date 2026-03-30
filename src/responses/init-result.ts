/**
 * Result of creating an init token.
 *
 * Contains the token and the full URL to redirect the user to for verification.
 */
export class InitResult {
  /** Short-lived init token (xit_ prefixed, 10-minute TTL). */
  readonly token: string;
  /** Full verification URL — redirect the user here. */
  readonly verifyUrl: string;

  private constructor(token: string, verifyUrl: string) {
    this.token = token;
    this.verifyUrl = verifyUrl;
  }

  static fromObject(data: Record<string, unknown>): InitResult {
    return new InitResult(
      String(data['token'] ?? ''),
      String(data['verify_url'] ?? ''),
    );
  }
}
