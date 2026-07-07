// Client
export { Xident, type XidentClientOptions } from './client.js';
export { XidentConfig, type XidentOptions } from './config.js';

// Resources
export {
  Verification,
  type InitParams,
  type VerificationPurpose,
  type Theme,
  type LivenessDifficulty,
} from './resources/verification.js';
export { Webhooks, type WebhookEvent } from './resources/webhooks.js';

// Responses
export { InitResult } from './responses/init-result.js';
export { SessionResult } from './responses/session-result.js';

// Enums
export { SessionStatus, isTerminalStatus } from './enums.js';

// Errors
export {
  XidentError,
  AuthenticationError,
  ValidationError,
  NotFoundError,
  RateLimitError,
  ServerError,
  NetworkError,
} from './errors/index.js';

// HTTP (for advanced usage / testing)
export type { Transport } from './http-client.js';
