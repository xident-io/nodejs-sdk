import { XidentConfig, type XidentOptions } from './config.js';
import { HttpClient, type Transport } from './http-client.js';
import { Blacklist } from './resources/blacklist.js';
import { Face2FA } from './resources/face2fa.js';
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
  private _face2fa?: Face2FA;
  private _blacklist?: Blacklist;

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

  /** Face 2FA resource — enroll and verify faces as a second factor. */
  get face2fa(): Face2FA {
    return (this._face2fa ??= new Face2FA(this._http));
  }

  /** Blacklist resource — manage your tenant's face deny list. */
  get blacklist(): Blacklist {
    return (this._blacklist ??= new Blacklist(this._http));
  }

  /** Get the current configuration (read-only). */
  get config(): XidentConfig {
    return this._config;
  }
}
