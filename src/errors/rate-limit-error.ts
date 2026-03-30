import { XidentError } from './xident-error.js';

/** Thrown when the API rate limit is exceeded (HTTP 429). */
export class RateLimitError extends XidentError {
  override readonly name = 'RateLimitError';

  constructor(
    message: string,
    errorCode: string = '',
    requestId: string | null = null,
    httpStatus: number = 429,
    /** Seconds to wait before retrying (from Retry-After header), or null if not provided. */
    public readonly retryAfter: number | null = null,
  ) {
    super(message, errorCode, requestId, httpStatus);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
