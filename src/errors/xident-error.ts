/**
 * Base error for all Xident SDK errors.
 *
 * Every error carries the API error code and request ID for debugging.
 * Subclasses map to specific HTTP status codes.
 */
export class XidentError extends Error {
  override readonly name: string = 'XidentError';

  constructor(
    message: string,
    /** API error code (e.g. "INVALID_REQUEST", "UNAUTHORIZED"). */
    public readonly errorCode: string = '',
    /** Request ID from the API response — include in support tickets. */
    public readonly requestId: string | null = null,
    /** HTTP status code (0 for network errors). */
    public readonly httpStatus: number = 0,
  ) {
    super(message);
    // Proper prototype chain for instanceof checks
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
