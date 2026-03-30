import { XidentError } from './xident-error.js';

/** Thrown when the API returns a server error (HTTP 5xx). */
export class ServerError extends XidentError {
  override readonly name = 'ServerError';
}
