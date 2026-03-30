# @xident/node

Official Node.js SDK for [Xident](https://xident.io) age and identity verification.

**Zero runtime dependencies. TypeScript strict. Native fetch (Node 18+). Dual ESM+CJS.**

## Installation

```bash
npm install @xident/node
```

## Quick Start

```typescript
import { Xident } from '@xident/node';

const xident = new Xident('sk_live_your_key_here');

// Create a verification session
const init = await xident.verification.init({
  callback_url: 'https://your-site.com/webhooks/xident',
  min_age: 18,
  success_url: 'https://your-site.com/verified',
  failed_url: 'https://your-site.com/failed',
  user_id: 'user_12345',
});

console.log('Redirect user to:', init.verifyUrl);

// Later, check the result server-side
const result = await xident.verification.getResult(init.token);

if (result.isVerified()) {
  console.log('User verified! Age bracket:', result.ageBracket());
}
```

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
  callback_url: 'https://your-site.com/webhooks/xident', // required
  min_age: 18,             // minimum age to verify
  success_url: '...',      // redirect on success
  failed_url: '...',       // redirect on failure
  user_id: 'user_123',    // your internal user ID
  theme: 'dark',          // "light" or "dark"
  locale: 'de',           // widget language
  metadata: '...',        // arbitrary string (max 500 chars)
  liveness_difficulty: 'medium',  // "easy", "medium", "hard"
  purpose: 'Age verification',    // displayed to user
});

// init.token     — short-lived init token (10 min)
// init.verifyUrl — redirect user here
```

### `verification.getResult(token)`

Get the verification result. Always verify server-side; never trust URL parameters.

```typescript
const result = await xident.verification.getResult(token);

result.isVerified()  // true if completed successfully
result.isFailed()    // true if verification failed
result.isPending()   // true if still in progress
result.isTerminal()  // true if no more changes possible
result.ageBracket()  // 12, 15, 18, 21, or 25 (or null)
result.method()      // "ml_fast", "ocr", etc. (or null)
result.status        // "pending" | "in_progress" | "completed" | "failed" | "canceled" | "claimed"
```

## Webhooks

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
