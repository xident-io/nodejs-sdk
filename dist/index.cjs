"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  AuthenticationError: () => AuthenticationError,
  Blacklist: () => Blacklist,
  BlacklistEntry: () => BlacklistEntry,
  BlacklistList: () => BlacklistList,
  Face2FA: () => Face2FA,
  Face2FAChallenge: () => Face2FAChallenge,
  Face2FAEnrollment: () => Face2FAEnrollment,
  Face2FAStatus: () => Face2FAStatus,
  InitResult: () => InitResult,
  NetworkError: () => NetworkError,
  NotFoundError: () => NotFoundError,
  RateLimitError: () => RateLimitError,
  ServerError: () => ServerError,
  SessionResult: () => SessionResult,
  SessionStatus: () => SessionStatus,
  ValidationError: () => ValidationError,
  Verification: () => Verification,
  Webhooks: () => Webhooks,
  Xident: () => Xident,
  XidentConfig: () => XidentConfig,
  XidentError: () => XidentError,
  isTerminalStatus: () => isTerminalStatus
});
module.exports = __toCommonJS(index_exports);

// src/config.ts
var DEFAULTS = {
  BASE_URL: "https://api.xident.io",
  TIMEOUT: 3e4,
  MAX_RETRIES: 3,
  API_VERSION: "verify/v1",
  SDK_VERSION: "1.0.0"
};
var XidentConfig = class _XidentConfig {
  static SDK_VERSION = DEFAULTS.SDK_VERSION;
  static API_VERSION = DEFAULTS.API_VERSION;
  apiKey;
  baseUrl;
  timeout;
  maxRetries;
  headers;
  constructor(apiKey, options = {}) {
    if (!apiKey) {
      throw new Error("API key cannot be empty");
    }
    if (apiKey.startsWith("pk_")) {
      throw new Error(
        "Public keys (pk_*) cannot be used with the server SDK. Use your secret key (sk_live_* or sk_test_*)."
      );
    }
    if (!apiKey.startsWith("sk_live_") && !apiKey.startsWith("sk_test_")) {
      throw new Error(
        'Invalid API key format. Must start with "sk_live_" or "sk_test_".'
      );
    }
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULTS.BASE_URL).replace(/\/+$/, "");
    this.timeout = Math.max(1, options.timeout ?? DEFAULTS.TIMEOUT);
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULTS.MAX_RETRIES);
    this.headers = Object.freeze({ ...options.headers });
  }
  /** Full API URL (base + version prefix). */
  get apiUrl() {
    return `${this.baseUrl}/${_XidentConfig.API_VERSION}`;
  }
  /** User-Agent header value. */
  get userAgent() {
    return `Xident-Node/${_XidentConfig.SDK_VERSION} Node/${process.version}`;
  }
};

// src/errors/xident-error.ts
var XidentError = class extends Error {
  constructor(message, errorCode = "", requestId = null, httpStatus = 0) {
    super(message);
    this.errorCode = errorCode;
    this.requestId = requestId;
    this.httpStatus = httpStatus;
    Object.setPrototypeOf(this, new.target.prototype);
  }
  name = "XidentError";
};

// src/errors/authentication-error.ts
var AuthenticationError = class extends XidentError {
  name = "AuthenticationError";
};

// src/errors/validation-error.ts
var ValidationError = class extends XidentError {
  name = "ValidationError";
};

// src/errors/not-found-error.ts
var NotFoundError = class extends XidentError {
  name = "NotFoundError";
};

// src/errors/rate-limit-error.ts
var RateLimitError = class extends XidentError {
  constructor(message, errorCode = "", requestId = null, httpStatus = 429, retryAfter = null) {
    super(message, errorCode, requestId, httpStatus);
    this.retryAfter = retryAfter;
    Object.setPrototypeOf(this, new.target.prototype);
  }
  name = "RateLimitError";
};

// src/errors/server-error.ts
var ServerError = class extends XidentError {
  name = "ServerError";
};

// src/errors/network-error.ts
var NetworkError = class extends XidentError {
  constructor(message, cause) {
    super(message, "NETWORK_ERROR", null, 0);
    this.cause = cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
  name = "NetworkError";
};

// src/http-client.ts
var HttpClient = class {
  constructor(config, transport) {
    this.config = config;
    this.transport = transport ?? globalThis.fetch.bind(globalThis);
  }
  transport;
  async get(path, queryParams) {
    return this.request("GET", path, void 0, queryParams);
  }
  async post(path, body) {
    return this.request("POST", path, body);
  }
  async patch(path, body) {
    return this.request("PATCH", path, body);
  }
  async delete(path) {
    return this.request("DELETE", path);
  }
  async request(method, path, body, queryParams) {
    const url = this.buildUrl(path, queryParams);
    const headers = this.buildHeaders(body);
    const init = {
      method,
      headers,
      signal: AbortSignal.timeout(this.config.timeout)
    };
    if (body !== void 0) {
      init.body = JSON.stringify(body);
    }
    const response = await this.executeWithRetry(url, init);
    const text = await response.text();
    const envelope = this.parseEnvelope(text);
    if (!envelope.success) {
      this.throwError(envelope, response.status, response.headers);
    }
    return envelope;
  }
  buildUrl(path, queryParams) {
    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    let url = `${this.config.apiUrl}/${cleanPath}`;
    if (queryParams && Object.keys(queryParams).length > 0) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(queryParams)) {
        params.set(key, String(value));
      }
      url += `?${params.toString()}`;
    }
    return url;
  }
  buildHeaders(body) {
    const headers = {
      "X-API-Key": this.config.apiKey,
      "User-Agent": this.config.userAgent,
      Accept: "application/json"
    };
    if (body !== void 0) {
      headers["Content-Type"] = "application/json";
    }
    for (const [key, value] of Object.entries(this.config.headers)) {
      headers[key] = value;
    }
    return headers;
  }
  async executeWithRetry(url, init) {
    let lastError = null;
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      if (attempt > 0) {
        await this.sleep(this.retryDelayMs(attempt));
      }
      try {
        const response = await this.transport(url, init);
        if (response.status >= 500 && attempt < this.config.maxRetries) {
          lastError = new ServerError(
            `Server error (${response.status})`,
            "",
            null,
            response.status
          );
          continue;
        }
        return response;
      } catch (error) {
        if (error instanceof XidentError) {
          throw error;
        }
        const message = error instanceof Error ? error.message : "Unknown network error";
        lastError = new NetworkError(message, error);
        if (attempt >= this.config.maxRetries) {
          throw lastError;
        }
      }
    }
    throw lastError ?? new NetworkError("Request failed after retries");
  }
  parseEnvelope(text) {
    try {
      const parsed = JSON.parse(text);
      return {
        success: Boolean(parsed["success"]),
        data: parsed["data"] ?? void 0,
        error: parsed["error"] ?? void 0,
        meta: parsed["meta"] ?? void 0
      };
    } catch {
      return {
        success: false,
        error: { code: "PARSE_ERROR", message: "Failed to parse API response" },
        meta: void 0,
        data: void 0
      };
    }
  }
  throwError(envelope, status, headers) {
    const message = envelope.error?.message ?? "Unknown error";
    const errorCode = envelope.error?.code ?? "";
    const requestId = envelope.meta?.request_id ?? null;
    switch (true) {
      case (status === 401 || status === 403):
        throw new AuthenticationError(message, errorCode, requestId, status);
      case status === 404:
        throw new NotFoundError(message, errorCode, requestId, status);
      case status === 429: {
        const retryAfterHeader = headers.get("retry-after");
        const retryAfter = retryAfterHeader ? parseInt(retryAfterHeader, 10) : null;
        throw new RateLimitError(
          message,
          errorCode,
          requestId,
          status,
          Number.isNaN(retryAfter) ? null : retryAfter
        );
      }
      case status >= 500:
        throw new ServerError(message, errorCode, requestId, status);
      default:
        throw new ValidationError(message, errorCode, requestId, status);
    }
  }
  /** Exponential backoff: 1000ms, 2000ms, 4000ms + jitter */
  retryDelayMs(attempt) {
    const base = 1e3 * Math.pow(2, attempt - 1);
    const jitter = Math.random() * 200;
    return base + jitter;
  }
  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
};

// src/responses/blacklist-list.ts
var BlacklistEntry = class _BlacklistEntry {
  /** Entry ID — pass to {@link Blacklist.remove} to deactivate it. */
  id;
  /** The reason you supplied when adding the entry. */
  reason;
  /** How the entry was created (e.g. `"session"`, `"image"`). */
  source;
  /** Internal ID of the verification session the face came from, if any. */
  sessionId;
  /** When the entry was created (RFC 3339). */
  createdAt;
  constructor(data) {
    this.id = data.id;
    this.reason = data.reason;
    this.source = data.source;
    this.sessionId = data.sessionId;
    this.createdAt = data.createdAt;
  }
  static fromObject(data) {
    return new _BlacklistEntry({
      id: Number(data["id"] ?? 0),
      reason: String(data["reason"] ?? ""),
      source: String(data["source"] ?? ""),
      sessionId: data["session_id"] != null ? Number(data["session_id"]) : null,
      createdAt: String(data["created_at"] ?? "")
    });
  }
};
var BlacklistList = class _BlacklistList {
  /** The entries on this page. */
  entries;
  /** Pagination metadata. */
  pagination;
  constructor(entries, pagination) {
    this.entries = entries;
    this.pagination = pagination;
  }
  static fromEnvelope(data, pagination) {
    const rows = Array.isArray(data) ? data : [];
    return new _BlacklistList(
      rows.map((row) => BlacklistEntry.fromObject(row)),
      {
        page: Number(pagination?.page ?? 1),
        perPage: Number(pagination?.per_page ?? rows.length),
        total: Number(pagination?.total ?? rows.length),
        totalPages: Number(pagination?.total_pages ?? 1)
      }
    );
  }
};

// src/resources/blacklist.ts
var Blacklist = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * List your active blacklist entries, newest first, paginated.
   *
   * Additions are asynchronous — a just-added face appears here once its
   * embedding has been processed.
   */
  async list(params = {}) {
    const query = {};
    if (params.page !== void 0) {
      query["page"] = params.page;
    }
    if (params.per_page !== void 0) {
      query["per_page"] = params.per_page;
    }
    const response = await this.http.get("/blacklist", query);
    return BlacklistList.fromEnvelope(
      response.data,
      response.meta?.pagination
    );
  }
  /**
   * Blacklist the person from one of your verification sessions.
   *
   * The server lifts the session's selfie and blacklists that face — you
   * never handle the image. The session must be terminal (a still-running
   * session is rejected with a 409 `ValidationError`), and it must have
   * captured a selfie within the 24h retention window. Async — the entry
   * appears in {@link list} once processed.
   */
  async addBySession(params) {
    if (!params.session_token) {
      throw new Error("session_token cannot be empty");
    }
    if (!params.reason) {
      throw new Error("reason cannot be empty");
    }
    const response = await this.http.post(
      "/blacklist/session",
      params
    );
    return { status: String(response.data?.["status"] ?? "") };
  }
  /**
   * Blacklist the face in an image you supply.
   *
   * The face embedding is extracted server-side. Async — the entry appears
   * in {@link list} once processed.
   */
  async addByImage(params) {
    if (!params.image) {
      throw new Error("image cannot be empty");
    }
    if (!params.reason) {
      throw new Error("reason cannot be empty");
    }
    const response = await this.http.post(
      "/blacklist/image",
      params
    );
    return { status: String(response.data?.["status"] ?? "") };
  }
  /**
   * Remove (deactivate) a blacklist entry — an un-ban.
   *
   * The audit record survives server-side; retention hard-deletes the
   * deactivated biometric data later.
   */
  async remove(id) {
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error("Blacklist entry ID must be a positive integer");
    }
    const response = await this.http.delete(`/blacklist/${id}`);
    return { message: String(response.data?.["message"] ?? "") };
  }
};

// src/responses/face-2fa-challenge.ts
var Face2FAChallenge = class _Face2FAChallenge {
  /** Challenge ID — pass to {@link Face2FA.getStatus} to poll the result. */
  challengeId;
  /** Initial status — always `"processing"` on a fresh submission. */
  status;
  constructor(challengeId, status) {
    this.challengeId = challengeId;
    this.status = status;
  }
  static fromObject(data) {
    return new _Face2FAChallenge(
      String(data["challenge_id"] ?? ""),
      data["status"] ?? "processing"
    );
  }
};

// src/responses/face-2fa-enrollment.ts
var Face2FAEnrollment = class _Face2FAEnrollment {
  /** Whether the user has an active face enrollment. */
  enrolled;
  /** When the face was enrolled (RFC 3339), or `null` if not enrolled. */
  enrolledAt;
  constructor(enrolled, enrolledAt) {
    this.enrolled = enrolled;
    this.enrolledAt = enrolledAt;
  }
  static fromObject(data) {
    return new _Face2FAEnrollment(
      Boolean(data["enrolled"]),
      data["enrolled_at"] ?? null
    );
  }
};

// src/responses/face-2fa-status.ts
var TERMINAL_STATUSES = /* @__PURE__ */ new Set([
  "completed",
  "failed",
  "expired"
]);
var Face2FAStatus = class _Face2FAStatus {
  /** The challenge ID this status is addressed by. */
  challengeId;
  /** What the challenge tracks: `"enroll"` or `"verify"`. */
  kind;
  status;
  /**
   * The verdict: `true` on `completed`, `false` on `failed` / `expired`,
   * `null` while the challenge is still processing.
   */
  passed;
  /** Failure reason when {@link passed} is `false`, otherwise `null`. */
  failureReason;
  /** When the challenge expires if no result lands (RFC 3339). */
  expiresAt;
  /** When the challenge reached a terminal state (RFC 3339), or `null`. */
  completedAt;
  constructor(data) {
    this.challengeId = data.challengeId;
    this.kind = data.kind;
    this.status = data.status;
    this.passed = data.passed;
    this.failureReason = data.failureReason;
    this.expiresAt = data.expiresAt;
    this.completedAt = data.completedAt;
  }
  /**
   * The challenge PASSED. This is the check to gate on.
   *
   * `false` both for a failed challenge and one still processing — check
   * {@link isTerminal} first when polling.
   */
  hasPassed() {
    return this.passed === true;
  }
  /** Challenge is still being processed — keep polling. */
  isProcessing() {
    return this.status === "pending" || this.status === "processing";
  }
  /** Challenge has reached a terminal state (no more changes possible). */
  isTerminal() {
    return TERMINAL_STATUSES.has(this.status);
  }
  static fromObject(data) {
    const rawStatus = String(data["status"] ?? "processing");
    const status = ["pending", "processing", "completed", "failed", "expired"].includes(rawStatus) ? rawStatus : "processing";
    return new _Face2FAStatus({
      challengeId: String(data["challenge_id"] ?? ""),
      kind: data["kind"] ?? "verify",
      status,
      passed: typeof data["passed"] === "boolean" ? data["passed"] : null,
      failureReason: data["failure_reason"] ?? null,
      expiresAt: String(data["expires_at"] ?? ""),
      completedAt: data["completed_at"] ?? null
    });
  }
};

// src/resources/face2fa.ts
var Face2FA = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Register (enroll) a face for one of your users.
   *
   * Stores — or replaces — the face embedding for `user_id`. Async: poll
   * {@link getStatus} with the returned challenge ID. Registration is free
   * of charge.
   */
  async register(params) {
    this.validateSubmitParams(params);
    const response = await this.http.post(
      "/2fa/register",
      params
    );
    return Face2FAChallenge.fromObject(response.data ?? {});
  }
  /**
   * Verify a face against the user's enrolled embedding.
   *
   * 1:1 comparison, server-side. Async: poll {@link getStatus} with the
   * returned challenge ID for the pass/fail verdict.
   */
  async verify(params) {
    this.validateSubmitParams(params);
    const response = await this.http.post(
      "/2fa/verify",
      params
    );
    return Face2FAChallenge.fromObject(response.data ?? {});
  }
  /**
   * Poll the result of a {@link register} or {@link verify} call.
   *
   * Keep polling while `isProcessing()`; gate on `hasPassed()` once
   * `isTerminal()`. Challenges expire if no result lands before
   * `expiresAt` — an expired challenge is terminal with `passed: false`
   * and `failureReason: "expired"`.
   */
  async getStatus(challengeId) {
    if (!challengeId) {
      throw new Error("Challenge ID cannot be empty");
    }
    const response = await this.http.get(
      `/2fa/status/${encodeURIComponent(challengeId)}`
    );
    return Face2FAStatus.fromObject(response.data ?? {});
  }
  /**
   * Check whether a user has a 2FA face enrolled.
   *
   * Queries your own opaque user namespace only (tenant-scoped) — use it to
   * decide whether to offer face 2FA at login.
   */
  async getUser(userId) {
    if (!userId) {
      throw new Error("User ID cannot be empty");
    }
    const response = await this.http.get(
      `/2fa/users/${encodeURIComponent(userId)}`
    );
    return Face2FAEnrollment.fromObject(response.data ?? {});
  }
  /**
   * Delete a user's 2FA face enrollment (GDPR hard delete).
   *
   * Idempotent — succeeds whether or not an enrollment existed.
   */
  async deleteUser(userId) {
    if (!userId) {
      throw new Error("User ID cannot be empty");
    }
    const response = await this.http.delete(
      `/2fa/users/${encodeURIComponent(userId)}`
    );
    return { deleted: Boolean(response.data?.["deleted"]) };
  }
  validateSubmitParams(params) {
    if (!params.user_id) {
      throw new Error("user_id cannot be empty");
    }
    if (!params.image) {
      throw new Error("image cannot be empty");
    }
  }
};

// src/responses/init-result.ts
var InitResult = class _InitResult {
  /** Short-lived init token (xit_ prefixed, 10-minute TTL). */
  token;
  /** Full verification URL — redirect the user here. */
  verifyUrl;
  constructor(token, verifyUrl) {
    this.token = token;
    this.verifyUrl = verifyUrl;
  }
  static fromObject(data) {
    return new _InitResult(
      String(data["token"] ?? ""),
      String(data["verify_url"] ?? "")
    );
  }
};

// src/enums.ts
var SessionStatus = {
  Pending: "pending",
  InProgress: "in_progress",
  /**
   * The PASS verdict: the user met the age threshold and every required
   * check passed.
   *
   * This is a verdict, not a lifecycle marker. A session that ran to the end
   * of the flow but did not meet the threshold is `Failed`, not this.
   */
  Success: "success",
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
  Completed: "success",
  Failed: "failed",
  Canceled: "canceled",
  Claimed: "claimed"
};
var LEGACY_SUCCESS = "completed";
function normalizeStatus(raw) {
  const value = raw === LEGACY_SUCCESS ? SessionStatus.Success : raw;
  return Object.values(SessionStatus).includes(value) ? value : null;
}
var TERMINAL_STATUSES2 = /* @__PURE__ */ new Set([
  SessionStatus.Success,
  SessionStatus.Failed,
  SessionStatus.Canceled,
  SessionStatus.Claimed
]);
function isTerminalStatus(status) {
  return TERMINAL_STATUSES2.has(status);
}

// src/responses/session-result.ts
var SessionResult = class _SessionResult {
  /** The `xtk_` result token this session is addressed by. */
  token;
  status;
  /**
   * Why a non-success terminal status came out that way. Empty when
   * {@link status} is `success`.
   *
   * Known values: `age_below_threshold`, `dob_unreadable`, `face_mismatch`,
   * `face_not_detected`, `docverify_reject`, `blacklist_match`. Treat the
   * set as open — new reasons may be added, so always handle a default.
   */
  reason;
  livenessResult;
  ageResult;
  ocrResult;
  faceMatchResult;
  ocrTaskId;
  countryCode;
  regime;
  requiredMethods;
  remainingAttempts;
  createdAt;
  expiresAt;
  constructor(data) {
    this.token = data.token;
    this.status = data.status;
    this.reason = data.reason;
    this.livenessResult = data.livenessResult;
    this.ageResult = data.ageResult;
    this.ocrResult = data.ocrResult;
    this.faceMatchResult = data.faceMatchResult;
    this.ocrTaskId = data.ocrTaskId;
    this.countryCode = data.countryCode;
    this.regime = data.regime;
    this.requiredMethods = data.requiredMethods;
    this.remainingAttempts = data.remainingAttempts;
    this.createdAt = data.createdAt;
    this.expiresAt = data.expiresAt;
  }
  /**
   * The user PASSED verification. This is the check to gate on.
   *
   * False for a session that ran all the way through the flow but did not
   * meet the age threshold — that session is `failed` with
   * {@link reason} `age_below_threshold`.
   */
  isVerified() {
    return this.status === SessionStatus.Success;
  }
  /** Session failed verification. */
  isFailed() {
    return this.status === SessionStatus.Failed;
  }
  /** Session is still in progress (pending or in_progress). */
  isPending() {
    return this.status === SessionStatus.Pending || this.status === SessionStatus.InProgress;
  }
  /** Session has reached a terminal state (no more changes possible). */
  isTerminal() {
    return isTerminalStatus(this.status);
  }
  /** The verified age bracket (12, 15, 18, 21, 25) or null if not yet determined. */
  ageBracket() {
    if (!this.ageResult) return null;
    const bracket = this.ageResult["verified_bracket"];
    if (bracket != null) return Number(bracket);
    const estimated = this.ageResult["estimated_age"];
    if (estimated != null) return Number(estimated);
    return null;
  }
  /** How the age was verified (e.g. "ml_fast", "ocr", "self_declaration"). */
  method() {
    if (!this.ageResult) return null;
    return this.ageResult["method"] ?? null;
  }
  static fromObject(data) {
    const status = normalizeStatus(String(data["status"] ?? "pending")) ?? SessionStatus.Pending;
    return new _SessionResult({
      token: String(data["token"] ?? ""),
      status,
      reason: String(data["reason"] ?? ""),
      livenessResult: data["liveness_result"] ?? null,
      ageResult: data["age_result"] ?? null,
      ocrResult: data["ocr_result"] ?? null,
      faceMatchResult: data["face_match_result"] ?? null,
      ocrTaskId: data["ocr_task_id"] ?? null,
      countryCode: data["country_code"] ?? null,
      regime: data["regime"] ?? null,
      requiredMethods: data["required_methods"] ?? null,
      remainingAttempts: data["remaining_attempts"] != null ? Number(data["remaining_attempts"]) : null,
      createdAt: String(data["created_at"] ?? ""),
      expiresAt: data["expires_at"] ?? null
    });
  }
};

// src/resources/verification.ts
var Verification = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Create an init token for starting a verification session.
   *
   * Returns a token and the full URL to redirect the user to.
   * The token is valid for 10 minutes.
   */
  async init(params) {
    const response = await this.http.post("/init", params);
    return InitResult.fromObject(response.data ?? {});
  }
  /**
   * Get the verification result for a token.
   *
   * Pass the `xtk_` result token that the widget appended to your
   * `callback_url` as the `token` query parameter — NOT the `xit_` init
   * token from {@link init}. Call this after the user returns from the
   * widget; never trust the callback's `status` parameter alone, always
   * re-verify server-side here.
   */
  async getResult(token) {
    if (!token) {
      throw new Error("Token cannot be empty");
    }
    const response = await this.http.get(`/result/${encodeURIComponent(token)}`);
    return SessionResult.fromObject(response.data ?? {});
  }
};

// src/resources/webhooks.ts
var import_node_crypto = require("crypto");
var Webhooks = class {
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
  constructEvent(payload, signature, secret, tolerance = 300) {
    this.verifySignature(payload, signature, secret, tolerance);
    return this.parseEvent(payload);
  }
  /**
   * Verify a webhook signature using HMAC-SHA256.
   *
   * @param payload   Raw JSON body string
   * @param signature Value of X-Xident-Signature header
   * @param secret    Webhook signing secret
   * @param tolerance Maximum age in seconds (0 = no replay protection)
   */
  verifySignature(payload, signature, secret, tolerance = 300) {
    if (!signature) {
      throw new ValidationError(
        "Missing webhook signature",
        "MISSING_SIGNATURE",
        null,
        400
      );
    }
    if (!secret) {
      throw new ValidationError(
        "Missing webhook secret",
        "MISSING_SECRET",
        null,
        400
      );
    }
    const parts = {};
    for (const pair of signature.split(",")) {
      const eqIndex = pair.indexOf("=");
      if (eqIndex > 0) {
        const key = pair.slice(0, eqIndex);
        const value = pair.slice(eqIndex + 1);
        parts[key] = value;
      }
    }
    const timestampStr = parts["t"];
    const expectedSig = parts["v1"];
    if (!timestampStr || !expectedSig) {
      throw new ValidationError(
        "Invalid signature format \u2014 expected t=TIMESTAMP,v1=HMAC",
        "INVALID_SIGNATURE_FORMAT",
        null,
        400
      );
    }
    const timestamp = parseInt(timestampStr, 10);
    if (tolerance > 0) {
      const now = Math.floor(Date.now() / 1e3);
      const age = now - timestamp;
      if (age > tolerance) {
        throw new ValidationError(
          `Webhook timestamp too old (${age} seconds, tolerance ${tolerance})`,
          "SIGNATURE_EXPIRED",
          null,
          400
        );
      }
    }
    const signedPayload = `${timestamp}.${payload}`;
    const computed = (0, import_node_crypto.createHmac)("sha256", secret).update(signedPayload).digest("hex");
    const computedBuf = Buffer.from(computed, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (computedBuf.length !== expectedBuf.length || !(0, import_node_crypto.timingSafeEqual)(computedBuf, expectedBuf)) {
      throw new ValidationError(
        "Webhook signature verification failed",
        "INVALID_SIGNATURE",
        null,
        400
      );
    }
    return true;
  }
  /**
   * Parse a webhook event body.
   *
   * @param payload Raw JSON body string
   */
  parseEvent(payload) {
    let decoded;
    try {
      decoded = JSON.parse(payload);
    } catch {
      throw new ValidationError(
        "Invalid webhook payload \u2014 not valid JSON",
        "INVALID_PAYLOAD",
        null,
        400
      );
    }
    return {
      type: String(decoded["type"] ?? decoded["event_type"] ?? ""),
      data: decoded["data"] ?? decoded,
      id: decoded["id"] ?? decoded["event_id"] ?? null,
      created: decoded["created"] != null ? Number(decoded["created"]) : null
    };
  }
};

// src/client.ts
var Xident = class {
  static VERSION = XidentConfig.SDK_VERSION;
  _config;
  _http;
  _verification;
  _webhooks;
  _face2fa;
  _blacklist;
  /**
   * @param apiKey  Your Xident secret API key (sk_live_xxx or sk_test_xxx)
   * @param options Configuration options
   */
  constructor(apiKey, options = {}) {
    this._config = new XidentConfig(apiKey, options);
    this._http = new HttpClient(this._config, options.transport);
  }
  /** Verification resource — init tokens and session results. */
  get verification() {
    return this._verification ??= new Verification(this._http);
  }
  /** Webhooks resource — verify signatures and parse events. */
  get webhooks() {
    return this._webhooks ??= new Webhooks();
  }
  /** Face 2FA resource — enroll and verify faces as a second factor. */
  get face2fa() {
    return this._face2fa ??= new Face2FA(this._http);
  }
  /** Blacklist resource — manage your tenant's face deny list. */
  get blacklist() {
    return this._blacklist ??= new Blacklist(this._http);
  }
  /** Get the current configuration (read-only). */
  get config() {
    return this._config;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AuthenticationError,
  Blacklist,
  BlacklistEntry,
  BlacklistList,
  Face2FA,
  Face2FAChallenge,
  Face2FAEnrollment,
  Face2FAStatus,
  InitResult,
  NetworkError,
  NotFoundError,
  RateLimitError,
  ServerError,
  SessionResult,
  SessionStatus,
  ValidationError,
  Verification,
  Webhooks,
  Xident,
  XidentConfig,
  XidentError,
  isTerminalStatus
});
//# sourceMappingURL=index.cjs.map