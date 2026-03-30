import { XidentError } from './xident-error.js';

/** Thrown when the request is invalid (HTTP 400, 422, or other 4xx not covered by specific errors). */
export class ValidationError extends XidentError {
  override readonly name = 'ValidationError';
}
