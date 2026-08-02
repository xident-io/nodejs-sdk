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
  API_VERSION: 'verify/v1',
  SDK_VERSION: __XIDENT_SDK_VERSION__,
} as const;

/**
 * Immutable SDK configuration. Created once from constructor options.
 *
 * Mirrors the PHP SDK's Config class — readonly, validated at construction time.
 */
export class XidentConfig {
  static readonly SDK_VERSION = DEFAULTS.SDK_VERSION;
  static readonly API_VERSION = DEFAULTS.API_VERSION;

  readonly apiKey: string;
  readonly baseUrl: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly headers: Readonly<Record<string, string>>;

  constructor(apiKey: string, options: XidentOptions = {}) {
    if (!apiKey) {
      throw new Error('API key cannot be empty');
    }
    if (apiKey.startsWith('pk_')) {
      throw new Error(
        'Public keys (pk_*) cannot be used with the server SDK. Use your secret key (sk_live_* or sk_test_*).'
      );
    }
    if (!apiKey.startsWith('sk_live_') && !apiKey.startsWith('sk_test_')) {
      throw new Error(
        'Invalid API key format. Must start with "sk_live_" or "sk_test_".'
      );
    }

    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? DEFAULTS.BASE_URL).replace(/\/+$/, '');
    this.timeout = Math.max(1, options.timeout ?? DEFAULTS.TIMEOUT);
    this.maxRetries = Math.max(0, options.maxRetries ?? DEFAULTS.MAX_RETRIES);
    this.headers = Object.freeze({ ...options.headers });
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
