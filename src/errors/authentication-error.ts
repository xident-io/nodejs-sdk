import { XidentError } from './xident-error.js';

/** Thrown when the API key is invalid or missing (HTTP 401/403). */
export class AuthenticationError extends XidentError {
  override readonly name = 'AuthenticationError';
}
