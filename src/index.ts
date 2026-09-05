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
  type ExpectedIdentity,
  type MismatchPolicy,
} from './resources/verification.js';
export { Webhooks, type WebhookEvent } from './resources/webhooks.js';
export {
  Face2FA,
  type Face2FASubmitParams,
  type Face2FADeleteResult,
} from './resources/face2fa.js';
export {
  Blacklist,
  type BlacklistListParams,
  type BlacklistAddBySessionParams,
  type BlacklistAddByImageParams,
  type BlacklistAddResult,
  type BlacklistRemoveResult,
} from './resources/blacklist.js';

// Responses
export { InitResult } from './responses/init-result.js';
export {
  SessionResult,
  type CheckResult,
  type AgeGateCheckResult,
  type DocumentCheckResult,
  type ResultChecks,
  type Risk,
} from './responses/session-result.js';
export { Face2FAChallenge } from './responses/face-2fa-challenge.js';
export {
  Face2FAStatus,
  type Face2FAKind,
  type Face2FAChallengeStatus,
  type Face2FAFailureReason,
} from './responses/face-2fa-status.js';
export { Face2FAEnrollment } from './responses/face-2fa-enrollment.js';
export {
  BlacklistEntry,
  BlacklistList,
  type PaginationMeta,
} from './responses/blacklist-list.js';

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
