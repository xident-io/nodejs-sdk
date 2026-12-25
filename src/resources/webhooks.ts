import { createHmac, timingSafeEqual } from 'node:crypto';
import { ValidationError } from '../errors/index.js';

/** Parsed webhook event. */
export interface WebhookEvent {
  /**
   * Event type (e.g. "session.success", "session.failed", "session.canceled").
   * A reviewer's decision sends only "review.approved" or "review.rejected".
   */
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
export class Webhooks {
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
  constructEvent(
    payload: string,
    signature: string,
    secret: string,
    tolerance = 300,
  ): WebhookEvent {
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
  verifySignature(
    payload: string,
    signature: string,
    secret: string,
    tolerance = 300,
  ): boolean {
    if (!signature) {
      throw new ValidationError(
        'Missing webhook signature',
        'MISSING_SIGNATURE',
        null,
        400,
      );
    }
    if (!secret) {
      throw new ValidationError(
        'Missing webhook secret',
        'MISSING_SECRET',
        null,
        400,
      );
    }

    // Parse "t=TIMESTAMP,v1=HMAC_HEX"
    const parts: Record<string, string> = {};
    for (const pair of signature.split(',')) {
      const eqIndex = pair.indexOf('=');
      if (eqIndex > 0) {
        const key = pair.slice(0, eqIndex);
        const value = pair.slice(eqIndex + 1);
        parts[key] = value;
      }
    }

    const timestampStr = parts['t'];
    const expectedSig = parts['v1'];

    if (!timestampStr || !expectedSig) {
      throw new ValidationError(
        'Invalid signature format \u2014 expected t=TIMESTAMP,v1=HMAC',
        'INVALID_SIGNATURE_FORMAT',
        null,
        400,
      );
    }

    const timestamp = parseInt(timestampStr, 10);

    // Replay protection
    if (tolerance > 0) {
      const now = Math.floor(Date.now() / 1000);
      const age = now - timestamp;
      if (age > tolerance) {
        throw new ValidationError(
          `Webhook timestamp too old (${age} seconds, tolerance ${tolerance})`,
          'SIGNATURE_EXPIRED',
          null,
          400,
        );
      }
    }

    // Compute expected HMAC — matches Go: timestamp + "." + payload
    const signedPayload = `${timestamp}.${payload}`;
    const computed = createHmac('sha256', secret)
      .update(signedPayload)
      .digest('hex');

    // Constant-time comparison to prevent timing attacks
    const computedBuf = Buffer.from(computed, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (
      computedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(computedBuf, expectedBuf)
    ) {
      throw new ValidationError(
        'Webhook signature verification failed',
        'INVALID_SIGNATURE',
        null,
        400,
      );
    }

    return true;
  }

  /**
   * Parse a webhook event body.
   *
   * @param payload Raw JSON body string
   */
  parseEvent(payload: string): WebhookEvent {
    let decoded: Record<string, unknown>;
    try {
      decoded = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      throw new ValidationError(
        'Invalid webhook payload \u2014 not valid JSON',
        'INVALID_PAYLOAD',
        null,
        400,
      );
    }

    return {
      type: String(decoded['type'] ?? decoded['event_type'] ?? ''),
      data: (decoded['data'] as Record<string, unknown>) ?? decoded,
      id: (decoded['id'] as string) ?? (decoded['event_id'] as string) ?? null,
      created: decoded['created'] != null ? Number(decoded['created']) : null,
    };
  }
}
