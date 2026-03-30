import { XidentConfig, type XidentOptions } from './config.js';
import { HttpClient, type Transport } from './http-client.js';
import { Verification } from './resources/verification.js';
import { Webhooks } from './resources/webhooks.js';

/** Extended options including the test-only transport override. */
export interface XidentClientOptions extends XidentOptions {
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
export class Xident {
  static readonly VERSION = XidentConfig.SDK_VERSION;

  private readonly _config: XidentConfig;
  private readonly _http: HttpClient;
  private _verification?: Verification;
  private _webhooks?: Webhooks;

  /**
   * @param apiKey  Your Xident secret API key (sk_live_xxx or sk_test_xxx)
   * @param options Configuration options
   */
  constructor(apiKey: string, options: XidentClientOptions = {}) {
    this._config = new XidentConfig(apiKey, options);
    this._http = new HttpClient(this._config, options.transport);
  }

  /** Verification resource — init tokens and session results. */
  get verification(): Verification {
    return (this._verification ??= new Verification(this._http));
  }

  /** Webhooks resource — verify signatures and parse events. */
  get webhooks(): Webhooks {
    return (this._webhooks ??= new Webhooks());
  }

  /** Get the current configuration (read-only). */
  get config(): XidentConfig {
    return this._config;
  }
}
