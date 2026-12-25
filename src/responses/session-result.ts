import { SessionStatus, isTerminalStatus, normalizeStatus } from '../enums.js';

/**
 * Pass/fail summary of one verification check. `performed: false` always
 * means "not run" — never "run and failed". No per-check detail (risk
 * scores, forensic evidence) crosses this boundary; the API's internal
 * blobs stay internal.
 */
export interface CheckResult {
  performed: boolean;
  passed: boolean;
}

/**
 * Adds {@link gate}: the session's `min_age` as stored (12 to 25), whatever
 * completed the session, not the subject's actual age. A session started at
 * 19 reports 19, also when the camera checked it with the 21 model, so a
 * backend that requires 21 refuses it. In Auto Mode the gate differs per
 * country (the highest of the local rule for the visitor's country, the
 * content category's default where there is none, the website's saved
 * minimum age and the init `min_age`). `null` for an `id_verification`,
 * which has no gate, and when the API omitted it.
 */
export interface AgeGateCheckResult extends CheckResult {
  gate: number | null;
}

/**
 * Adds the two document-path facts a tenant can act on without ever seeing
 * the document image or the OCR evidence behind the decision.
 */
export interface DocumentCheckResult extends CheckResult {
  documentType: string | null;
  country: string | null;
}

/** The six checks a verification session can run. */
export interface ResultChecks {
  liveness: CheckResult;
  age: AgeGateCheckResult;
  document: DocumentCheckResult;
  faceMatch: CheckResult;
  /**
   * EU Digital Identity Wallet presentation.
   *
   * Sent by the API since 2026-08-06 and silently discarded by this SDK until
   * 3.1.0: the parser only reads keys it names, and the golden fixture was a
   * stale copy that did not contain this one either — so the fixture and the
   * interface agreed with each other while both disagreed with the API.
   */
  euWallet: CheckResult;
  /**
   * Sanctions/PEP screening of the extracted identity. Document path only, and
   * `performed` is false until screening is enabled for the tenant. Also sent
   * since 2026-08-06 and also discarded until 3.1.0.
   */
  aml: CheckResult;
  /**
   * Whether the identity data you supplied at init (`expected`) agrees with
   * the presented document, field by field. Sent since 2026-09-05 and
   * OPTIONAL on the wire: `null` means the check was not performed (no
   * `expected` supplied, no document read, or the reference never reached the
   * session). Gate on `dataMatch?.passed === true`, which fails closed. The
   * values themselves are never returned.
   */
  dataMatch: DataMatchCheckResult | null;
}

/** One field's verdict in a {@link DataMatchCheckResult}. */
export type DataMatchOutcome = 'match' | 'mismatch' | 'not_on_document';

/** One outcome per field you asked about; fields you did not supply are `null`. */
export interface DataMatchFields {
  firstName: DataMatchOutcome | null;
  lastName: DataMatchOutcome | null;
  dateOfBirth: DataMatchOutcome | null;
  documentNumber: DataMatchOutcome | null;
  nationality: DataMatchOutcome | null;
}

/** The data-match verdict. `passed` is true only when every requested field matched. */
export interface DataMatchCheckResult extends CheckResult {
  fields: DataMatchFields;
}

/**
 * The session's risk assessment.
 *
 * An object rather than a bare string, mirroring the wire, so future signals
 * get a home without a breaking change.
 */
export interface Risk {
  /**
   * Coarse risk bucket — `"low"`, `"medium"` or `"high"`. Treat the set as
   * open and handle an unrecognised value.
   */
  band: string;
}

/**
 * `value` narrowed to a plain object, or `{}` for anything else (`null`,
 * `undefined`, a string, a number, an array...). Lets every parse helper
 * below index into its input without a null check at every call site, and
 * without ever throwing on a malformed or absent field.
 */
function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function parseCheck(raw: unknown): CheckResult {
  const obj = asObject(raw);
  return {
    performed: Boolean(obj['performed']),
    passed: Boolean(obj['passed']),
  };
}

function parseAgeCheck(raw: unknown): AgeGateCheckResult {
  const obj = asObject(raw);
  return {
    performed: Boolean(obj['performed']),
    passed: Boolean(obj['passed']),
    gate: obj['gate'] != null ? Number(obj['gate']) : null,
  };
}

function parseDocumentCheck(raw: unknown): DocumentCheckResult {
  const obj = asObject(raw);
  return {
    performed: Boolean(obj['performed']),
    passed: Boolean(obj['passed']),
    documentType: (obj['document_type'] as string) ?? null,
    country: (obj['country'] as string) ?? null,
  };
}

/**
 * Parses the `checks` object of the v1 result contract. A pre-v1 (OLD
 * verbose) payload carries no `checks` key at all — that, a `null` value, or
 * any other non-object all fall back to {@link asObject}'s `{}`, which each
 * sub-parser below in turn falls back on to produce an all-false/all-null
 * zero-value check, rather than throwing. That keeps an SDK talking to an
 * older/self-hosted deployment working.
 */
function parseChecks(raw: unknown): ResultChecks {
  const obj = asObject(raw);
  return {
    liveness: parseCheck(obj['liveness']),
    age: parseAgeCheck(obj['age']),
    document: parseDocumentCheck(obj['document']),
    faceMatch: parseCheck(obj['face_match']),
    euWallet: parseCheck(obj['eu_wallet']),
    aml: parseCheck(obj['aml']),
    dataMatch: parseDataMatchCheck(obj['data_match']),
  };
}

/**
 * Parses the optional `data_match` check. Absent (or not an object) is `null`:
 * the check was not performed, which is a weaker claim than a failed one.
 */
function parseDataMatchCheck(raw: unknown): DataMatchCheckResult | null {
  if (raw === null || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const fields = asObject(obj['fields']);
  const outcome = (v: unknown): DataMatchOutcome | null =>
    v === 'match' || v === 'mismatch' || v === 'not_on_document' ? v : null;
  return {
    performed: Boolean(obj['performed']),
    passed: Boolean(obj['passed']),
    fields: {
      firstName: outcome(fields['first_name']),
      lastName: outcome(fields['last_name']),
      dateOfBirth: outcome(fields['date_of_birth']),
      documentNumber: outcome(fields['document_number']),
      nationality: outcome(fields['nationality']),
    },
  };
}

/**
 * Parses the optional `risk` object.
 *
 * Returns null for an absent OR empty object: `risk` is omitempty on the wire,
 * so absent means "no risk signals", which is materially different from a band
 * of `""`. Callers branch on `risk === null`, so collapsing the two would
 * silently change their control flow.
 */
function parseRisk(raw: unknown): Risk | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (Object.keys(obj).length === 0) return null;
  return { band: typeof obj['band'] === 'string' ? obj['band'] : '' };
}

/**
 * Verification session result — the `data` of `GET /verify/v1/result/{token}`
 * (the site owner's secret-key view), also mirrored verbatim into every
 * webhook's `data` field. This is the FROZEN v1 contract: additive-only going
 * forward — see `api/internal/domain/services/session_result_view.go` and
 * memory `v1-result-contract-frozen`.
 *
 * The lookup key is the `xtk_` result token the widget appended to your
 * `callback_url` (exposed again here as {@link SessionResult.token}), never
 * the `xit_` init token. Use the helper methods to check the verification
 * outcome.
 */
export class SessionResult {
  /** The `xtk_` result token this session is addressed by. */
  readonly token: string;
  readonly status: SessionStatus;
  /**
   * Server-derived mirror of `status === "success"`. Prefer
   * {@link isVerified} — it is what this class actually gates on, and stays
   * correct even against a payload where the two ever disagreed.
   */
  readonly verified: boolean;
  /**
   * Why a non-success terminal status came out that way. Empty when
   * {@link status} is `success`.
   *
   * Known values: `age_below_threshold`, `dob_unreadable`, `face_mismatch`,
   * `face_not_detected`, `docverify_reject`, `blacklist_match`. Treat the
   * set as open — new reasons may be added, so always handle a default.
   */
  readonly reason: string;
  /**
   * Which PATH produced this verdict:
   *
   * - `"full"` — document path (OCR and/or document-to-selfie face match)
   * - `"age_check"` — browser-only (liveness and/or age bracket, no document)
   * - `"xident_id"` — returning user reused a bracket on their Xident account
   * - `"eu_wallet"` — EU Digital Identity Wallet presentation
   *
   * `null` if the API didn't send one. Treat the set as open. Not the same
   * value space as the `verification_mode` INIT parameter
   * (`'auto' | 'document' | 'facial'`), which selects methods up front.
   */
  readonly verificationType: string | null;
  /**
   * The ISO 3166-1 alpha-2 country the end user connected from, IP-derived.
   * `null` on sessions created before 2026-08-04 or where IP geolocation
   * failed. Distinct from `checks.document.country`, which is the
   * document's issuing country — the two can legitimately differ.
   */
  readonly ipCountry: string | null;
  /** Your internal user ID, if you supplied one to `init()`. */
  readonly externalUserId: string | null;
  /**
   * The public key of the website (project) that started the session:
   * `pk_live_...` or `pk_test_...`, or the `akp_...` key of the grant for a
   * session started with an agent OAuth token. When it is not null, check
   * that it equals your own public key.
   *
   * `null` when the API did not send it: on a webhook delivery first queued
   * before the API added the field, and on that delivery's retries and
   * resends. `null` never means another website: then rely on the key or
   * webhook secret you used.
   */
  readonly websitePublicKey: string | null;
  /** The pass/fail summary of the six checks a session can run. */
  readonly checks: ResultChecks;
  /**
   * The session's risk assessment, or null when the session produced no risk
   * signals. Sent by the API since 2026-08-06 and discarded by this SDK until
   * 3.1.0 — see {@link ResultChecks.euWallet}.
   */
  readonly risk: Risk | null;
  readonly createdAt: string;
  readonly completedAt: string | null;
  readonly expiresAt: string | null;
  /**
   * True when the verdict came from a test-mode session (a test key): it
   * settled at once, with no real liveness, age or document check, and
   * proves nothing about a person. The API sends `test: true` only then and
   * omits it on live sessions. {@link provesAge} refuses such a result
   * unless you opt in.
   */
  readonly test: boolean;

  private constructor(data: {
    token: string;
    status: SessionStatus;
    verified: boolean;
    reason: string;
    verificationType: string | null;
    ipCountry: string | null;
    externalUserId: string | null;
    websitePublicKey: string | null;
    checks: ResultChecks;
    risk: Risk | null;
    createdAt: string;
    completedAt: string | null;
    expiresAt: string | null;
    test: boolean;
  }) {
    this.token = data.token;
    this.status = data.status;
    this.verified = data.verified;
    this.reason = data.reason;
    this.verificationType = data.verificationType;
    this.ipCountry = data.ipCountry;
    this.externalUserId = data.externalUserId;
    this.websitePublicKey = data.websitePublicKey;
    this.checks = data.checks;
    this.risk = data.risk;
    this.createdAt = data.createdAt;
    this.completedAt = data.completedAt;
    this.expiresAt = data.expiresAt;
    this.test = data.test;
  }

  /**
   * The user PASSED verification. This is the check to gate on.
   *
   * Derived from {@link status}, not the wire {@link verified} mirror —
   * status is the single value the server can't contradict itself on.
   *
   * False for a session that ran all the way through the flow but did not
   * meet the age threshold — that session is `failed` with
   * {@link reason} `age_below_threshold`.
   */
  isVerified(): boolean {
    return this.status === SessionStatus.Success;
  }

  /** Session failed verification. */
  isFailed(): boolean {
    return this.status === SessionStatus.Failed;
  }

  /**
   * There is no outcome yet: the visitor is not done (`pending`,
   * `in_progress`), a person reviews the document (`pending_tenant_review`),
   * or the visitor was asked to try again (`awaiting_retake`).
   */
  isPending(): boolean {
    return (
      this.status === SessionStatus.Pending ||
      this.status === SessionStatus.InProgress ||
      this.status === SessionStatus.PendingTenantReview ||
      this.status === SessionStatus.AwaitingRetake
    );
  }

  /**
   * The session has ended. A `failed` one can still change, for example to
   * `retaken` when the person tries again on the page.
   */
  isTerminal(): boolean {
    return isTerminalStatus(this.status);
  }

  /**
   * The minimum age this result proves: `checks.age.gate` of a passed
   * session, or `null` when none was proven. It is the session's `min_age`
   * as stored, for example 19, so it is not always one of 12, 15, 18, 21 or
   * 25. The name is historical.
   *
   * The gate when the age check passed, or when the session passed with a
   * gate: a returning user who reused their Xident ID (`verification_type`
   * `xident_id`) proves the gate without a new age check in this session, so
   * `checks.age.passed` is false there. `null` for an ID verification (no
   * gate), and `null` for a test-key result ({@link test}), which proves
   * nothing.
   */
  ageBracket(): number | null {
    const { passed, gate } = this.checks.age;
    if (gate === null || gate <= 0 || this.test) return null;
    return passed || this.provesAge(gate) ? gate : null;
  }

  /**
   * The session passed AND proved an age of at least `minAge`.
   *
   * Pass the age YOUR server requires (a constant or server config), never a
   * value from the browser. True exactly when `verified` is true, the result
   * has an age gate (`checks.age.gate`, the session's `min_age` as stored),
   * and that gate is at least `minAge`. Because the gate is the `min_age`
   * you sent, a session started with your own `min_age` satisfies
   * `provesAge(min_age)` when it passes. A session started at 19 has gate
   * 19, so `provesAge(21)` is false for it.
   *
   * In Auto Mode, pass the lowest age your backend itself accepts, or compare
   * `checks.age.gate` with your own rule for the visitor's country. A higher
   * value only refuses visitors the session passed; it never lets one
   * through. Never pass 0.
   *
   * It does not read `checks.age.passed`, which is false on a Xident ID
   * reuse and an EU wallet pass: a returning user who reused their Xident ID
   * (`verification_type` `xident_id`) passes with the gate but with
   * `checks.age.performed` and `passed` false, because that session captured
   * no new evidence. The age was proven when the account was verified.
   *
   * False for an ID verification (`purpose: 'id_verification'`): it has no
   * age gate, so it is not an age verification. False for a passed 18+
   * session when you ask for 21: a result token from an older or weaker
   * session does not prove your current threshold.
   *
   * False for a test-key result ({@link test}): it settled without any real
   * check. Pass `{ allowTest: true }` only in code that runs with a test key
   * during development, never in production code.
   *
   * This does not check WHO was verified: also compare
   * {@link externalUserId} with the user your server started the
   * verification for.
   */
  provesAge(minAge: number, options: { allowTest?: boolean } = {}): boolean {
    if (!this.verified || !this.isVerified()) return false;
    if (this.test && options.allowTest !== true) return false;
    const { gate } = this.checks.age;
    return gate !== null && gate > 0 && gate >= minAge;
  }

  /** How this session was verified — an alias for {@link verificationType}. */
  method(): string | null {
    return this.verificationType;
  }

  static fromObject(data: Record<string, unknown>): SessionResult {
    // normalizeStatus maps a legacy `completed` from a pre-July-2026
    // deployment onto `success`. An unrecognised value falls back to
    // Pending, which is not terminal and not verified — so a caller polling
    // for an outcome keeps polling rather than treating something it does
    // not understand as a finished verification.
    const status =
      normalizeStatus(String(data['status'] ?? 'pending')) ?? SessionStatus.Pending;

    return new SessionResult({
      token: String(data['token'] ?? ''),
      status,
      verified: Boolean(data['verified']),
      reason: String(data['reason'] ?? ''),
      verificationType: (data['verification_type'] as string) ?? null,
      ipCountry: (data['ip_country'] as string) ?? null,
      externalUserId: (data['external_user_id'] as string) ?? null,
      websitePublicKey: (data['website_public_key'] as string) ?? null,
      checks: parseChecks(data['checks']),
      risk: parseRisk(data['risk']),
      createdAt: String(data['created_at'] ?? ''),
      completedAt: (data['completed_at'] as string) ?? null,
      expiresAt: (data['expires_at'] as string) ?? null,
      test: data['test'] === true,
    });
  }
}
