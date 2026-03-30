import { XidentError } from './xident-error.js';

/** Thrown when the requested resource does not exist (HTTP 404). */
export class NotFoundError extends XidentError {
  override readonly name = 'NotFoundError';
}
