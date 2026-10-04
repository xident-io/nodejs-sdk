/** Options passed to the Xident client constructor. */
export interface XidentOptions {
  /** API base URL. Defaults to https://api.xident.io */
  baseUrl?: string;
  /** Request timeout in milliseconds. Defaults to 30000 (30s). */
  timeout?: number;
  /** Maximum number of retries on 5xx and network errors. Defaults to 3. */
  maxRetries?: number;
  /** Extra headers to send with every request. */
  headers?: Record<string, string>;
  /**
   * Override the dated API version sent as X-API-Version.
   *
   * Defaults to PINNED_API_VERSION, the version this SDK release was built
   * against — the right choice for almost everyone, because it guarantees the
   * response types match the payload. Override it to trial a NEWER version
   * before changing your project's dashboard pin.
   */
  apiVersion?: string;
}

/**
 * Replaced at build time with the `version` field of package.json.
 *
 * Both tsup.config.ts (published bundles) and vitest.config.ts (tests) read
 * that field and pass it through the bundler's `define` option, so this
 * identifier never exists at runtime and cannot drift from the manifest.
 */
declare const __XIDENT_SDK_VERSION__: string;

/** Default configuration values. */
const DEFAULTS = {
  BASE_URL: 'https://api.xident.io',
  TIMEOUT: 30_000,
  MAX_RETRIES: 3,
  /** The API version path PREFIX — not the dated response contract. */
  API_VERSION: 'verify/v1',
  /**
   * The dated API version this SDK release was built against, sent as
   * X-API-Version on every request.
   *
   * Pinned in the SDK rather than relying on the project's dashboard setting so
   * this release's response types always match the payload the server sends: a
   * customer pinned to an older version still receives the shape this SDK
   * parses. Sending nothing would let a newer SDK read an older shape and
   * silently leave fields empty.
   *
   * Upgrading the MAJOR version of this SDK is therefore an explicit opt-in to a
   * new API version. Pass `apiVersion` in the client options to override.
   *
   * Deliberately NOT derived from the SDK version: they move on different
   * clocks, and an SDK patch release must never change which shape a customer
   * receives.
   */
  PINNED_API_VERSION: '2026-08-13',
  SDK_VERSION: __XIDENT_SDK_VERSION__,
} as const;

/**
 * Immutable SDK configuration. Created once from constructor options.
 *
 * Mirrors the PHP SDK's Config class — readonly, validated at construction time.
 */
/** The key prefixes the server SDK accepts: secret keys and agent keys. */
const SERVER_KEY_PREFIXES = ['sk_live_', 'sk_test_', 'ak_live_', 'ak_test_'] as const;

export class XidentConfig {
  static readonly SDK_VERSION = DEFAULTS.SDK_VERSION;
  static readonly API_VERSION = DEFAULTS.API_VERSION;
  static readonly PINNED_API_VERSION = DEFAULTS.PINNED_API_VERSION;

  readonly apiKey: string;
  readonly baseUrl: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly headers: Readonly<Record<string, string>>;
  /** The dated API version sent as X-API-Version. */
  readonly apiVersion: string;

  constructor(apiKey: string, options: XidentOptions = {}) {
    if (!apiKey) {
      throw new Error('API key cannot be empty');
    }
    if (apiKey.startsWith('pk_')) {
      throw new Error(
        'Public keys (pk_*) cannot be used with the server SDK. Use your secret key (sk_live_* or sk_test_*) or an agent key (ak_live_* or ak_test_*).'
      );
    }
    // Server keys only: a secret key, or an agent key (ak_), which the API
    // also accepts on POST /verify/v1/init when it carries the needed scope.
    if (!SERVER_KEY_PREFIXES.some((prefix) => apiKey.startsWith(prefix))) {
      throw new Error(
        'Invalid API key format. Must start with "sk_live_", "sk_test_", "ak_live_" or "ak_test_".'
      );
    }

    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULTS.BASE_URL).replace(/\/+$/, '');
    this.timeout = Math.max(1, options.timeout ?? DEFAULTS.TIMEOUT);
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULTS.MAX_RETRIES);
    this.headers = Object.freeze({ ...options.headers });
    // An empty string falls back to the pinned default: the server rejects an
    // empty X-API-Version as invalid, so honouring "" would break every request.
    this.apiVersion = options.apiVersion || DEFAULTS.PINNED_API_VERSION;
  }

  /** Full API URL (base + version prefix). */
  get apiUrl(): string {
    return `${this.baseUrl}/${XidentConfig.API_VERSION}`;
  }

  /** User-Agent header value. */
  get userAgent(): string {
    return `Xident-Node/${XidentConfig.SDK_VERSION} Node/${process.version}`;
  }
}
