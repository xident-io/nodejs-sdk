# @xident/node

Official Node.js SDK for [Xident](https://xident.io) age and identity verification. Try it live at [demo.xident.io](https://demo.xident.io).

**Zero runtime dependencies. TypeScript strict. Native fetch (Node 18+). Dual ESM+CJS.**

## Installation

```bash
npm install @xident/node
```

## Quick Start

```typescript
import { Xident } from '@xident/node';

const xident = new Xident('sk_live_your_key_here');

// 1. Create a verification session, then redirect the browser to init.verifyUrl
const init = await xident.verification.init({
  callback_url: 'https://your-site.com/verify/callback', // a GET route you own
  min_age: 18,
  success_url: 'https://your-site.com/verified',
  failed_url: 'https://your-site.com/failed',
  user_id: 'user_12345',
});

console.log('Redirect user to:', init.verifyUrl);
// init.token is the xit_ init token — used only to build verifyUrl. Do NOT
// pass it to getResult().

// 2. The widget redirects the browser BACK to your callback_url with query
//    params: ?status=success|failed|cancelled&token=xtk_...&user_id=...
//    In that GET route, read the xtk_ RESULT token and verify it server-side:
const result = await xident.verification.getResult(resultTokenFromQuery); // xtk_...

if (result.isVerified()) {
  console.log('User verified! Age bracket:', result.ageBracket());
}
```

> **Two different tokens.** `init.token` (`xit_…`) is a one-time, 10-minute init
> token that only builds the redirect URL. The result token (`xtk_…`) arrives as
> the `token` query parameter on your `callback_url` — that is the one you pass
> to `getResult()`. Never reuse the init token for the result lookup.

## Configuration

```typescript
const xident = new Xident('sk_live_xxx', {
  baseUrl: 'https://api.xident.io', // default
  timeout: 30_000,                   // 30 seconds (default)
  maxRetries: 3,                     // retries on 5xx errors (default)
  headers: { 'X-Custom': 'value' },  // extra headers
});
```

## Verification

### `verification.init(params)`

Create an init token for starting a verification session.

```typescript
const init = await xident.verification.init({
  callback_url: 'https://your-site.com/verify/callback', // required, HTTPS (or http://localhost in dev)
  min_age: 18,             // 1–99 (0–99 when purpose is "id_verification")
  success_url: '...',      // redirect on success
  failed_url: '...',       // redirect on failure
  user_id: 'user_123',    // your internal user ID (echoed back on the callback)
  theme: 'system',        // "light" | "dark" | "system" (default "system")
  locale: 'de',           // widget language
  metadata: '...',        // arbitrary opaque string (max 500 chars)
  purpose: 'age_verification', // or "id_verification" (allows min_age: 0)
  liveness_difficulty: 'medium', // optional: "easy" | "medium" | "hard"
});

// init.token     — short-lived xit_ init token (one-time, 10 min); only used to build verifyUrl
// init.verifyUrl — redirect the browser here (verify.xident.io?t=<xit_...>)
```

### Handling the callback

The widget redirects the browser back to your `callback_url` with **query
parameters** (a plain GET redirect — this is NOT the webhook):

| Param | Value |
|---|---|
| `status` | `success` \| `failed` \| `cancelled` (British spelling) |
| `token` | the `xtk_…` **result token** (different from the `xit_` init token) |
| `user_id` | echoed back if you supplied one |

Read the `token` and verify it server-side. Treat the `status` param as a hint
only — `getResult()` is the source of truth.

```typescript
// Express: GET route registered at your callback_url
app.get('/verify/callback', async (req, res) => {
  const { status, token, user_id } = req.query;

  if (status === 'cancelled') return res.redirect('/verify/cancelled');

  const result = await xident.verification.getResult(String(token)); // xtk_...
  if (result.isVerified()) {
    // mark user_id as verified in your database
    return res.redirect('/verified');
  }
  return res.redirect('/failed');
});
```

### `verification.getResult(token)`

Pass the `xtk_` **result token** from the callback query string (never the
`xit_` init token). Always verify server-side; never trust the `status`
query parameter alone.

```typescript
const result = await xident.verification.getResult(resultToken); // xtk_...

result.token         // the xtk_ result token
result.isVerified()  // true if completed successfully
result.isFailed()    // true if verification failed
result.isPending()   // true if still in progress
result.isTerminal()  // true if no more changes possible
result.ageBracket()  // 12, 15, 18, 21, or 25 (or null)
result.method()      // "ml_fast", "ocr", etc. (or null)
result.status        // "pending" | "in_progress" | "completed" | "failed" | "canceled" | "claimed"
```

## Webhooks (optional)

Webhooks are a **separate**, server-to-server channel from the browser
callback above. Use them for out-of-band notifications; the browser callback +
`getResult()` remains the primary flow.


Verify webhook signatures using HMAC-SHA256 with constant-time comparison.

```typescript
// Express.js example — use raw body!
app.post('/webhooks/xident', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = xident.webhooks.constructEvent(
      req.body.toString(),
      req.headers['x-xident-signature'] as string,
      process.env.XIDENT_WEBHOOK_SECRET!,
    );

    switch (event.type) {
      case 'verification.completed':
        // Handle success
        break;
      case 'verification.failed':
        // Handle failure
        break;
    }

    res.json({ received: true });
  } catch (err) {
    res.status(400).json({ error: 'Invalid webhook' });
  }
});
```

### `webhooks.constructEvent(payload, signature, secret, tolerance?)`

Verify signature and parse the event in one call.

### `webhooks.verifySignature(payload, signature, secret, tolerance?)`

Verify only the signature (returns `true` or throws `ValidationError`).

## Error Handling

All errors extend `XidentError` with `errorCode`, `requestId`, and `httpStatus`.

```typescript
import { Xident, XidentError, AuthenticationError, RateLimitError } from '@xident/node';

try {
  await xident.verification.init({ callback_url: '...' });
} catch (err) {
  if (err instanceof RateLimitError) {
    console.log('Retry after', err.retryAfter, 'seconds');
  } else if (err instanceof AuthenticationError) {
    console.log('Check your API key');
  } else if (err instanceof XidentError) {
    console.log(err.message, err.errorCode, err.requestId);
  }
}
```

| Error Class | HTTP Status | When |
|---|---|---|
| `AuthenticationError` | 401, 403 | Invalid or missing API key |
| `ValidationError` | 400, 422 | Invalid request parameters |
| `NotFoundError` | 404 | Token or resource not found |
| `RateLimitError` | 429 | Rate limit exceeded |
| `ServerError` | 5xx | Server-side error (retried automatically) |
| `NetworkError` | n/a | DNS, timeout, connection failure |

## Requirements

- Node.js 18+ (uses native `fetch`)
- TypeScript 5.5+ (optional but recommended)

## License

MIT
