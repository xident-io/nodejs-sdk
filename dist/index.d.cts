/** Options passed to the Xident client constructor. */
interface XidentOptions {
    /** API base URL. Defaults to https://api.xident.io */
    baseUrl?: string;
    /** Request timeout in milliseconds. Defaults to 30000 (30s). */
    timeout?: number;
    /** Maximum number of retries on 5xx and network errors. Defaults to 3. */
    maxRetries?: number;
    /** Extra headers to send with every request. */
    headers?: Record<string, string>;
}
/**
 * Immutable SDK configuration. Created once from constructor options.
 *
 * Mirrors the PHP SDK's Config class — readonly, validated at construction time.
 */
declare class XidentConfig {
    static readonly SDK_VERSION: "1.0.0";
    static readonly API_VERSION: "verify/v1";
    readonly apiKey: string;
    readonly baseUrl: string;
    readonly timeout: number;
    readonly maxRetries: number;
    readonly headers: Readonly<Record<string, string>>;
    constructor(apiKey: string, options?: XidentOptions);
    /** Full API URL (base + version prefix). */
    get apiUrl(): string;
    /** User-Agent header value. */
    get userAgent(): string;
}

/**
 * Injectable transport function signature.
 *
 * Matches the native fetch signature so the real fetch works as a drop-in,
 * but allows test mocks with pre-canned responses.
 */
type Transport = (url: string, init: RequestInit) => Promise<Response>;
/** Parsed API response envelope. */
interface ApiEnvelope {
    success: boolean;
    data?: Record<string, unknown>;
    error?: {
        code: string;
        message: string;
    };
    meta?: {
        request_id?: string;
        timestamp?: string;
    };
}
/**
 * HTTP transport layer using native fetch (Node 18+).
 *
 * Not part of the public API. Use Xident client instead.
 */
declare class HttpClient {
    private readonly config;
    private readonly transport;
    constructor(config: XidentConfig, transport?: Transport);
    get(path: string, queryParams?: Record<string, string | number>): Promise<ApiEnvelope>;
    post(path: string, body?: Record<string, unknown>): Promise<ApiEnvelope>;
    patch(path: string, body?: Record<string, unknown>): Promise<ApiEnvelope>;
    delete(path: string): Promise<ApiEnvelope>;
    private request;
    private buildUrl;
    private buildHeaders;
    private executeWithRetry;
    private parseEnvelope;
    private throwError;
    /** Exponential backoff: 1000ms, 2000ms, 4000ms + jitter */
    private retryDelayMs;
    private sleep;
}

/**
 * Result of creating an init token.
 *
 * Contains the token and the full URL to redirect the user to for verification.
 */
declare class InitResult {
    /** Short-lived init token (xit_ prefixed, 10-minute TTL). */
    readonly token: string;
    /** Full verification URL — redirect the user here. */
    readonly verifyUrl: string;
    private constructor();
    static fromObject(data: Record<string, unknown>): InitResult;
}

/**
 * Verification session states, as returned by
 * `GET /verify/v1/result/{token}` in the `status` field.
 *
 * The API uses ONE vocabulary for the outcome across every surface — the
 * result endpoint, the webhook payload and the browser callback's `?status=`
 * query parameter all use these same words. Earlier versions of this SDK
 * documented a spelling difference between the callback and the result
 * endpoint; that is no longer true.
 *
 * The callback value is still only a hint — it arrives as an unsigned browser
 * redirect, so always call `getResult()` and read the authoritative status.
 */
declare const SessionStatus: {
    readonly Pending: "pending";
    readonly InProgress: "in_progress";
    /**
     * The PASS verdict: the user met the age threshold and every required
     * check passed.
     *
     * This is a verdict, not a lifecycle marker. A session that ran to the end
     * of the flow but did not meet the threshold is `Failed`, not this.
     */
    readonly Success: "success";
    /**
     * @deprecated The API renamed this verdict from `"completed"` to
     * `"success"` in July 2026, because "completed" described a lifecycle and
     * was read by at least one integrator as "the flow finished" regardless of
     * the age result. Use {@link SessionStatus.Success}.
     *
     * This alias deliberately carries the NEW value, so existing
     * `status === SessionStatus.Completed` code keeps returning true for a
     * verified user. Had it kept the old literal it would still typecheck and
     * quietly report every verified user as unverified.
     */
    readonly Completed: "success";
    readonly Failed: "failed";
    readonly Canceled: "canceled";
    readonly Claimed: "claimed";
};
type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];
/** Check if a status is terminal (no more changes possible). */
declare function isTerminalStatus(status: SessionStatus): boolean;

/**
 * Verification session result — the response of `GET /verify/v1/result/{token}`.
 *
 * Every field here maps 1:1 to a field the `/result` DTO actually returns. The
 * lookup key is the `xtk_` result token the widget appended to your
 * `callback_url` (exposed again here as {@link SessionResult.token}), never the
 * `xit_` init token. Use the helper methods to check the verification outcome.
 */
declare class SessionResult {
    /** The `xtk_` result token this session is addressed by. */
    readonly token: string;
    readonly status: SessionStatus;
    /**
     * Why a non-success terminal status came out that way. Empty when
     * {@link status} is `success`.
     *
     * Known values: `age_below_threshold`, `dob_unreadable`, `face_mismatch`,
     * `face_not_detected`, `docverify_reject`, `blacklist_match`. Treat the
     * set as open — new reasons may be added, so always handle a default.
     */
    readonly reason: string;
    readonly livenessResult: Record<string, unknown> | null;
    readonly ageResult: Record<string, unknown> | null;
    readonly ocrResult: Record<string, unknown> | null;
    readonly faceMatchResult: Record<string, unknown> | null;
    readonly ocrTaskId: string | null;
    readonly countryCode: string | null;
    readonly regime: string | null;
    readonly requiredMethods: string[] | null;
    readonly remainingAttempts: number | null;
    readonly createdAt: string;
    readonly expiresAt: string | null;
    private constructor();
    /**
     * The user PASSED verification. This is the check to gate on.
     *
     * False for a session that ran all the way through the flow but did not
     * meet the age threshold — that session is `failed` with
     * {@link reason} `age_below_threshold`.
     */
    isVerified(): boolean;
    /** Session failed verification. */
    isFailed(): boolean;
    /** Session is still in progress (pending or in_progress). */
    isPending(): boolean;
    /** Session has reached a terminal state (no more changes possible). */
    isTerminal(): boolean;
    /** The verified age bracket (12, 15, 18, 21, 25) or null if not yet determined. */
    ageBracket(): number | null;
    /** How the age was verified (e.g. "ml_fast", "ocr", "self_declaration"). */
    method(): string | null;
    static fromObject(data: Record<string, unknown>): SessionResult;
}

/** What the verification session proves. Defaults to `"age_verification"`. */
type VerificationPurpose = 'age_verification' | 'id_verification';
/** Widget colour theme. Defaults to `"system"` (follows the device setting). */
type Theme = 'light' | 'dark' | 'system';
/** How many liveness actions the widget requires. */
type LivenessDifficulty = 'easy' | 'medium' | 'hard';
/** Parameters for creating a verification init token. */
interface InitParams {
    /**
     * URL the widget redirects the browser back to when it finishes.
     *
     * Must be HTTPS (or `http://localhost` for local development). This is a
     * browser GET redirect, NOT a webhook: the widget appends `status`
     * (`success` | `failed` | `canceled`), `token` (the `xtk_` result token)
     * and `user_id` (if you supplied one) as query parameters. Read `token`
     * from the query string and pass it to {@link Verification.getResult} —
     * never reuse the `xit_` init token for the result lookup.
     */
    callback_url: string;
    /**
     * Minimum age to verify. Range 1–99. When `purpose` is `"id_verification"`
     * a value of 0 is also allowed (no age threshold — identity only).
     */
    min_age?: number;
    /** URL to redirect the user to on success. */
    success_url?: string;
    /** URL to redirect the user to on failure. */
    failed_url?: string;
    /** Your internal user ID for correlation (echoed back on the callback). */
    user_id?: string;
    /** Widget theme: `"light"`, `"dark"` or `"system"` (default). */
    theme?: Theme;
    /** Widget locale (e.g. "en", "de", "fr"). */
    locale?: string;
    /** Arbitrary opaque metadata string (max 500 chars). */
    metadata?: string;
    /** What to prove: `"age_verification"` (default) or `"id_verification"`. */
    purpose?: VerificationPurpose;
    /**
     * Overrides the rule engine's choice of methods for this session:
     * `'auto'` (default), `'document'` to force document + face match, or
     * `'facial'` to force on-device age estimation.
     *
     * Composes with `min_age` rather than replacing it — `'document'` with
     * `min_age: 21` still enforces 21, it just insists the proof be a document.
     */
    verification_mode?: 'auto' | 'document' | 'facial';
    /** Override the number of liveness actions: `"easy"`, `"medium"` or `"hard"`. */
    liveness_difficulty?: LivenessDifficulty;
}
/**
 * Verification resource — create init tokens and retrieve session results.
 */
declare class Verification {
    private readonly http;
    constructor(http: HttpClient);
    /**
     * Create an init token for starting a verification session.
     *
     * Returns a token and the full URL to redirect the user to.
     * The token is valid for 10 minutes.
     */
    init(params: InitParams): Promise<InitResult>;
    /**
     * Get the verification result for a token.
     *
     * Pass the `xtk_` result token that the widget appended to your
     * `callback_url` as the `token` query parameter — NOT the `xit_` init
     * token from {@link init}. Call this after the user returns from the
     * widget; never trust the callback's `status` parameter alone, always
     * re-verify server-side here.
     */
    getResult(token: string): Promise<SessionResult>;
}

/** Parsed webhook event. */
interface WebhookEvent {
    /** Event type (e.g. "verification.completed"). */
    type: string;
    /** Event payload data. */
    data: Record<string, unknown>;
    /** Event ID, if present. */
    id: string | null;
    /** Event creation timestamp (unix seconds), if present. */
    created: number | null;
}
/**
 * Webhooks resource — verify webhook signatures and parse events.
 *
 * Xident sends webhook events to your configured callback URL when
 * verification sessions are completed, failed, or expire.
 *
 * Signature format (Stripe-style):
 *   X-Xident-Signature: t=1710345600,v1=5257a869abcdef...
 */
declare class Webhooks {
    /**
     * Verify an incoming webhook signature and parse the event.
     *
     * Convenience method that combines verifySignature() + parseEvent().
     *
     * @param payload   Raw JSON body string
     * @param signature Value of X-Xident-Signature header
     * @param secret    Webhook signing secret from dashboard (whsec_xxx)
     * @param tolerance Maximum age in seconds (default 300 = 5 minutes)
     */
    constructEvent(payload: string, signature: string, secret: string, tolerance?: number): WebhookEvent;
    /**
     * Verify a webhook signature using HMAC-SHA256.
     *
     * @param payload   Raw JSON body string
     * @param signature Value of X-Xident-Signature header
     * @param secret    Webhook signing secret
     * @param tolerance Maximum age in seconds (0 = no replay protection)
     */
    verifySignature(payload: string, signature: string, secret: string, tolerance?: number): boolean;
    /**
     * Parse a webhook event body.
     *
     * @param payload Raw JSON body string
     */
    parseEvent(payload: string): WebhookEvent;
}

/** Extended options including the test-only transport override. */
interface XidentClientOptions extends XidentOptions {
    /**
     * Custom fetch-compatible transport function (for testing).
     * Do not use in production.
     */
    transport?: Transport;
}
/**
 * Xident SDK Client — main entry point.
 *
 * @example
 * ```ts
 * const xident = new Xident('sk_live_xxx');
 * const session = await xident.verification.init({ callback_url: '...' });
 * const result = await xident.verification.getResult(token);
 * ```
 */
declare class Xident {
    static readonly VERSION: "1.0.0";
    private readonly _config;
    private readonly _http;
    private _verification?;
    private _webhooks?;
    /**
     * @param apiKey  Your Xident secret API key (sk_live_xxx or sk_test_xxx)
     * @param options Configuration options
     */
    constructor(apiKey: string, options?: XidentClientOptions);
    /** Verification resource — init tokens and session results. */
    get verification(): Verification;
    /** Webhooks resource — verify signatures and parse events. */
    get webhooks(): Webhooks;
    /** Get the current configuration (read-only). */
    get config(): XidentConfig;
}

/**
 * Base error for all Xident SDK errors.
 *
 * Every error carries the API error code and request ID for debugging.
 * Subclasses map to specific HTTP status codes.
 */
declare class XidentError extends Error {
    /** API error code (e.g. "INVALID_REQUEST", "UNAUTHORIZED"). */
    readonly errorCode: string;
    /** Request ID from the API response — include in support tickets. */
    readonly requestId: string | null;
    /** HTTP status code (0 for network errors). */
    readonly httpStatus: number;
    readonly name: string;
    constructor(message: string, 
    /** API error code (e.g. "INVALID_REQUEST", "UNAUTHORIZED"). */
    errorCode?: string, 
    /** Request ID from the API response — include in support tickets. */
    requestId?: string | null, 
    /** HTTP status code (0 for network errors). */
    httpStatus?: number);
}

/** Thrown when the API key is invalid or missing (HTTP 401/403). */
declare class AuthenticationError extends XidentError {
    readonly name = "AuthenticationError";
}

/** Thrown when the request is invalid (HTTP 400, 422, or other 4xx not covered by specific errors). */
declare class ValidationError extends XidentError {
    readonly name = "ValidationError";
}

/** Thrown when the requested resource does not exist (HTTP 404). */
declare class NotFoundError extends XidentError {
    readonly name = "NotFoundError";
}

/** Thrown when the API rate limit is exceeded (HTTP 429). */
declare class RateLimitError extends XidentError {
    /** Seconds to wait before retrying (from Retry-After header), or null if not provided. */
    readonly retryAfter: number | null;
    readonly name = "RateLimitError";
    constructor(message: string, errorCode?: string, requestId?: string | null, httpStatus?: number, 
    /** Seconds to wait before retrying (from Retry-After header), or null if not provided. */
    retryAfter?: number | null);
}

/** Thrown when the API returns a server error (HTTP 5xx). */
declare class ServerError extends XidentError {
    readonly name = "ServerError";
}

/** Thrown when the request fails at the network level (DNS, timeout, connection refused). */
declare class NetworkError extends XidentError {
    readonly cause?: unknown | undefined;
    readonly name = "NetworkError";
    constructor(message: string, cause?: unknown | undefined);
}

export { AuthenticationError, type InitParams, InitResult, type LivenessDifficulty, NetworkError, NotFoundError, RateLimitError, ServerError, SessionResult, SessionStatus, type Theme, type Transport, ValidationError, Verification, type VerificationPurpose, type WebhookEvent, Webhooks, Xident, type XidentClientOptions, XidentConfig, XidentError, type XidentOptions, isTerminalStatus };
