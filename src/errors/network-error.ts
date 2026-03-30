import { XidentError } from './xident-error.js';

/** Thrown when the request fails at the network level (DNS, timeout, connection refused). */
export class NetworkError extends XidentError {
  override readonly name = 'NetworkError';

  constructor(message: string, public readonly cause?: unknown) {
    super(message, 'NETWORK_ERROR', null, 0);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
