# @xident/node

Official Node.js SDK for [Xident](https://xident.io) age and identity verification. Try it live at [demo.xident.io](https://demo.xident.io).

**Zero runtime dependencies. TypeScript strict. Native fetch (Node 18+). Dual ESM+CJS.**

## Installation

```bash
npm install @xident/node
```

This README needs version 3.5.0 or later of this package: `PendingTenantReview`,
`AwaitingRetake`, `Expired` and `Retaken` are new there.

## v2.0.0 — Breaking Changes

`SessionResult` (the return value of `verification.getResult()`, and the
shape of every webhook's `data` field) moved to the API's frozen v1 result
contract. The old blob-style fields are gone, replaced by a typed `checks`
object:

| Removed | Replaced by |
|---|---|
| `result.livenessResult` (raw object) | `result.checks.liveness.performed` / `.passed` |
| `result.ageResult` (raw object) | `result.checks.age.performed` / `.passed` / `.gate` |
| `result.ocrResult` (raw object) | `result.checks.document.performed` / `.passed` / `.documentType` / `.country` |
| `result.faceMatchResult` (raw object) | `result.checks.faceMatch.performed` / `.passed` |
| `result.ocrTaskId` | *(removed — was never part of the frozen contract)* |
| `result.countryCode` | `result.checks.document.country` |
| `result.regime` | *(removed — was never part of the frozen contract)* |
| `result.requiredMethods` | *(removed — was never part of the frozen contract)* |
| `result.remainingAttempts` | *(removed — was never part of the frozen contract)* |

New fields: `result.verified` (server-derived mirror of `status === "success"`
— prefer `isVerified()`), `result.verificationType`, `result.externalUserId`,
`result.completedAt`.

`ageBracket()` and `method()` keep their signatures but now read from
`checks` — `ageBracket()` returns `checks.age.gate` **only when
`checks.age.passed` is true**, `null` otherwise; `method()` returns
`verificationType`. `isVerified()` is unchanged: still `status === "success"`.

Webhook event names were already `session.success` / `session.failed` /
`session.canceled` server-side; this release just fixes the SDK's own
docs/examples, which still showed the retired `verification.completed` /
`verification.failed` names from before that rename.

This SDK still tolerates payloads from a deployment predating this change —
`fromObject()` never throws on a missing `checks` object, it falls back to an
all-`performed: false` zero value.

## Four more words in `result.status`

From 3.5.0, `result.status` can be `pending_tenant_review`, `awaiting_retake`,
`expired` or `retaken`. The API already sent these words; up to 3.4.0 this SDK
turned each of them into `pending`.

| Word | What it means | `isPending()` | `isTerminal()` |
|---|---|---|---|
| `pending_tenant_review` | a person checks the document | `true`, as before | `false` |
| `awaiting_retake` | the reviewer asked for new photos. Not a refusal: if the person has left the page, start a new verification | `true`, as before | `false` |
| `expired` | the session ran out of time | **`false`**, was `true` | **`true`**, was `false` |
| `retaken` | the person tried again, and a new session replaced this one. Not a refusal: the new token comes with the next callback or webhook, matched by `external_user_id` | **`false`**, was `true` | **`true`**, was `false` |

- Code that waits while `isPending()` is true now stops for a session that is
  over. Before, it waited for ever.
- Code that compares `result.status === 'pending'` no longer matches these four.
  Use `isPending()`.
- A TypeScript `switch` that must name every word asks for the four new ones.
- A word that this SDK does not know still reads as `pending`. (The Go package
  differs: it passes such a word on, and there both helpers are false.)

## The age-gate release of the API

From this API release, `POST /verify/v1/init` is stricter, and this SDK
checks the same rules before it sends anything:

- **`user_id` is required.** Your own identifier for the person being
  verified. It comes back on the callback and in the result.
- **`min_age` is a whole number from 12 to 25** for an age verification,
  unless the website uses Auto Mode (a content category). Xident stores it
  exactly: an ID document is checked at that age, and the camera check starts
  from the next of 12, 15, 18, 21 or 25 at or above it; the strictness
  setting and country rules can make it use an older model age. So 19 is
  checked at 19 on a document and from 21 on the camera. In Auto Mode you may
  leave it out: the session then uses the highest of three ages: the local
  rule for the visitor's country (the content category's default where there
  is none), the website's own saved minimum age, and a `min_age` you send, so
  a `min_age` you send can only raise it. Without Auto Mode the API refuses a
  missing `min_age` with `INVALID_MIN_AGE`. Xident recommends Auto Mode
  without `min_age`. Values that used to work, such as 30 or 99, are now
  refused.
- **An `id_verification` takes no `min_age`** (leave it out, or send 0), and
  cannot use `verification_mode: 'facial'`: an ID verification always needs a
  document, and it always checks liveness and the face match.
- **`init` needs a server key:** your secret key (`sk_live_`, `sk_test_`) or
  an agent key (`ak_live_`, `ak_test_`). The API answers a public key (`pk_`)
  with 403 `SECRET_KEY_REQUIRED`; this SDK already refuses one in its
  constructor. Never put a server key in a browser or a mobile app.
- **Decide the settings on your server.** The minimum age and the user id
  come from your own code and your own login session, never from the request
  the browser sends. A page that posts `min_age` to your backend lets the
  visitor pick 12.

A refused call throws `ValidationError` with the API's code and status 400:
`INVALID_REQUEST`, `MISSING_CALLBACK_URL`, `MISSING_USER_ID`, `INVALID_PURPOSE`,
`INVALID_MIN_AGE` or `INVALID_VERIFICATION_MODE`, checked in the API's order. When the SDK refuses it, no
request is sent and `requestId` is `null`. An age verification with no
`min_age` (or 0) is sent to the API, which knows whether the website is in
Auto Mode. See [Error Handling](#error-handling) for every new code.

## Quick Start

```typescript
import { Xident } from '@xident/node';

const xident = new Xident('sk_live_your_key_here');

// Your own setting, on your server. Never take it from the browser.
const REQUIRED_MIN_AGE = 18; // 12 to 25. Checked exactly on a document (19 stays 19); the camera check starts from the next of 12, 15, 18, 21 or 25 at or above it.
const OUR_PUBLIC_KEY = 'pk_live_your_public_key'; // YOUR website's public key (pk_live_... or pk_test_...)

// 1. Create a verification session, then redirect the browser to init.verifyUrl
const init = await xident.verification.init({
  callback_url: 'https://your-site.com/verify/callback', // a GET route you own
  min_age: REQUIRED_MIN_AGE,
  user_id: currentUser.id, // required: the signed-in user, from YOUR session
});

console.log('Redirect user to:', init.verifyUrl);
// init.token is the xit_ init token — used only to build verifyUrl. Do NOT
// pass it to getResult().

// 2. The widget redirects the browser BACK to your callback_url with query
//    params: ?status=success|failed|canceled&token=xtk_...&user_id=...
//    (and xident_review=pending while a person still checks the document).
//    In that GET route, read the xtk_ RESULT token and verify it server-side:
const result = await xident.verification.getResult(resultTokenFromQuery); // xtk_...

// Grant access only when the result belongs to the signed-in user AND proves
// your own required age AND, when it names a website, names yours (null is an
// old webhook delivery, never another website). Never use the user_id or
// status from the query string.
const forThisWebsite = result.websitePublicKey === null || result.websitePublicKey === OUR_PUBLIC_KEY;
if (result.externalUserId === currentUser.id && result.provesAge(REQUIRED_MIN_AGE) && forThisWebsite) {
  console.log('User verified! Minimum age proven:', result.ageBracket());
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

Create an init token for starting a verification session. Every setting of
the session comes from this call, made with your server key on your server;
nothing the browser sends can change it. So take `min_age` and `user_id` from
your own code and login session, never from the request body.

```typescript
const init = await xident.verification.init({
  callback_url: 'https://your-site.com/verify/callback', // required, HTTPS (or http://localhost in dev)
  user_id: 'user_123',    // required: your own identifier for the person being verified
  min_age: 18,            // age_verification: 12 to 25, stored exactly; may be left out in Auto Mode
  theme: 'system',        // "light" | "dark" | "system" (default "system")
  locale: 'de',           // widget language
  purpose: 'age_verification', // or "id_verification" (then no min_age)
  verification_mode: 'document', // optional: "auto" (default) | "document" | "facial"
  liveness_difficulty: 'medium', // optional: "easy" | "medium" | "hard"
  expected: { first_name: 'Jane', last_name: 'Smith', date_of_birth: '1990-05-14' }, // data match, see below
  mismatch_policy: 'report',   // or 'review'
});

// init.token     — short-lived xit_ init token (one-time, 10 min); only used to build verifyUrl
// init.verifyUrl — redirect the browser here (verify.xident.io?t=<xit_...>)
```

The rules for these parameters:

| Parameter | Rule |
|---|---|
| `user_id` | Required. Your own identifier for the person being verified. It comes back on the callback and in the result. Sent exactly as given. |
| `min_age` | For `age_verification`: a whole number from 12 to 25, unless the website uses Auto Mode (a content category). Xident stores it exactly: an ID document is checked at that age, and the camera check starts from the next of 12, 15, 18, 21 or 25 at or above it; the strictness setting and country rules can make it use an older model age. So 19 is checked at 19 on a document and from 21 on the camera. In Auto Mode you may leave it out: the session then uses the highest of three ages: the local rule for the visitor's country (the content category's default where there is none), the website's own saved minimum age, and a `min_age` you send, so a `min_age` you send can only raise it. Without Auto Mode the API refuses a missing `min_age` with `INVALID_MIN_AGE`. An `id_verification` takes no `min_age` (leave it out, or send 0). Xident recommends Auto Mode without `min_age`. |
| `purpose` | `age_verification` (default) or `id_verification`. An ID verification always checks liveness, a document and a face match. |
| `verification_mode` | `auto` (default), `document` or `facial`. `facial` cannot be combined with `purpose: 'id_verification'`, which always needs a document. |
| `liveness_difficulty` | `easy` (default), `medium` or `hard`. Any other value is refused by the API. |

To see a failed session while you test, use a test key (`sk_test_`) and a
`user_id` that ends in `+fail`.

### Handling the callback

The widget redirects the browser back to your `callback_url` with **query
parameters** (a plain GET redirect — this is NOT the webhook):

| Param | Value |
|---|---|
| `status` | `success` \| `failed` \| `canceled` |
| `token` | the `xtk_…` **result token** (different from the `xit_` init token) |
| `user_id` | the `user_id` you sent at init |
| `xident_review` | `pending`, only when the visitor left while a person still checks the document (then `status` is `canceled`) |

Ignore a parameter that you do not know: a later release can add one.

Read the `token` and verify it server-side. Treat the `status` and `user_id`
params as hints only: anyone can edit a URL, and `getResult()` is the source
of truth. Grant access only when all of these hold:

- **The result belongs to the signed-in user:** `result.externalUserId` equals
  the user id your server sent at init, taken from your own login session. A
  result token copied from somebody else's callback is a real success, for
  somebody else.
- **It is for your website:** when `result.websitePublicKey` is not null, it
  equals your own public key (`pk_live_...` or `pk_test_...`). It is null on
  a webhook delivery first queued before the API added the field, and on that
  delivery's retries and resends. Null never means another website: then rely
  on the key or webhook secret you used.
  For a session started with an agent OAuth access token (`xat_...`), the
  value is the `akp_...` public key of the key that the token's grant
  created. It never equals a website's `pk_` key, nor the key of another
  grant (a new consent creates a new grant with a new `akp_` key). A result
  read with an `xat_` token finds only sessions of the token's own grant (any
  other session answers 404), so such a result always carries that grant's
  key. To compare it, the agent can read the same key in the `api_key` field
  of `GET /verify/v1/init/{token}` for the init token it received, until that
  token expires 10 minutes after the init.
- **It proves the age you require:** `result.provesAge(REQUIRED_MIN_AGE)`,
  with your own server-side setting. It is true when the result is verified
  and its age gate (`checks.age.gate`) is at least that age. The gate is the
  session's `min_age` as stored, whatever completed the session: a session
  started at 19 reports 19, also when the camera checked it with the 21 model,
  so a backend that requires 21 refuses it. In Auto Mode the gate differs per
  country; pass the lowest age your backend itself accepts, or compare
  `checks.age.gate` with your own rule for the visitor's country. Never pass
  0. It is false for a
  failed session, for an ID verification (no age gate), and for a weaker
  result (an 18+ result when you now require 21). It does not need
  `checks.age.passed`: a returning user who reused their Xident ID passes
  with the gate but without a new age check in that session. It is false for
  a test-key result (`result.test`), which settles with no real check. Only
  code that runs with a test key during development may pass
  `result.provesAge(age, { allowTest: true })`; production code never does.

```typescript
import { SessionStatus } from '@xident/node';

// Express: GET route registered at your callback_url
const REQUIRED_MIN_AGE = 18; // your own setting, the same value you send at init
const OUR_PUBLIC_KEY = 'pk_live_your_public_key'; // your own website's public key

app.get('/verify/callback', async (req, res) => {
  const userId = req.user?.id; // from YOUR login session, never from req.query
  if (!userId) return res.redirect('/login');
  if (!req.query.token) return res.redirect('/verify/canceled'); // no check was started

  let result;
  try {
    result = await xident.verification.getResult(String(req.query.token)); // xtk_...
  } catch (err) {
    // Nobody knows yet how it ended, so say neither "failed" nor "under review".
    console.error('Could not read the Xident result:', err);
    return res.status(503).send('We cannot read your result right now. Please open this page again in a few minutes.');
  }

  // Ask first whose result it is: a review is not for a stranger either.
  if (result.externalUserId !== userId) {
    return res.status(403).send('This result belongs to somebody else.');
  }
  const forThisWebsite = result.websitePublicKey === null || result.websitePublicKey === OUR_PUBLIC_KEY;
  if (result.provesAge(REQUIRED_MIN_AGE) && forThisWebsite) {
    // mark userId as age-verified in your database
    return res.redirect('/verified');
  }
  // A person still checks the document. Do not start a new verification: the
  // decision comes as the webhook review.approved or review.rejected.
  if (result.status === SessionStatus.PendingTenantReview) {
    return res.redirect('/verify/under-review');
  }
  // The reviewer asked for new photos. That is not a refusal: let the person
  // start a new verification.
  if (result.status === SessionStatus.AwaitingRetake) {
    return res.redirect('/verify/again');
  }
  // The status only picks the page. Read the result on "canceled" too: a
  // reviewer may have passed the document after the person left.
  return res.redirect(req.query.status === 'canceled' ? '/verify/canceled' : '/failed');
});
```

### `verification.getResult(token)`

Pass the `xtk_` **result token** from the callback query string (never the
`xit_` init token). Always verify server-side; never trust the `status`
query parameter alone.

```typescript
const result = await xident.verification.getResult(resultToken); // xtk_...

result.token             // the xtk_ result token
result.isVerified()      // true if verification succeeded
result.isFailed()        // true if verification failed
result.isPending()       // true while there is no outcome: also during a review, and while a retake is awaited
result.isTerminal()      // true when the session has ended: also for "expired" and "retaken". A "failed" one can still
                         // change, for example to "retaken" when the person tries again on the page
result.provesAge(18)     // verified AND not a test-key result AND checks.age.gate >= 18 (false for an id_verification, which has no gate)
result.test              // true for a test-key result: it settled with no real check and proves nothing
result.ageBracket()      // the minimum age proven: checks.age.gate of a passed session (for example 19), else null (always null for an id_verification)
result.method()          // "full" | "age_check" | "xident_id" | "eu_wallet" (or null)
result.reason            // e.g. "age_below_threshold" (empty string on success)
result.externalUserId    // the user_id you sent at init (or null)
result.websitePublicKey  // the public key of the website that started the session (pk_live_... / pk_test_..., or akp_... for agent OAuth), or null when absent
result.checks.liveness   // { performed, passed }
result.checks.age        // { performed, passed, gate }: gate is the session's min_age as stored, null for an id_verification
result.checks.document   // { performed, passed, documentType, country }
result.checks.faceMatch  // { performed, passed }
result.checks.dataMatch  // { performed, passed, fields } or null unless you sent `expected`
result.createdAt         // RFC 3339
result.completedAt       // RFC 3339, or null while not yet terminal
result.expiresAt         // RFC 3339, or null
result.status            // "pending" | "in_progress" | "pending_tenant_review" | "awaiting_retake"
                         // | "success" | "failed" | "canceled" | "expired" | "retaken"
                         // ("claimed" is in the type too, but the API reports it as "success")
```

### Data match

Send what you already know about the user and let the document confirm it.
The values travel server to server and never reach the browser; the result
carries only verdicts, one per field you asked about.

```typescript
const init = await xident.verification.init({
  callback_url: 'https://your-site.com/verify/callback',
  user_id: 'user_123',
  purpose: 'id_verification', // a data match needs a document; no min_age
  expected: {
    first_name: 'Jane',
    last_name: 'Smith',
    date_of_birth: '1990-05-14', // YYYY-MM-DD
    nationality: 'GB',           // ISO 3166-1 alpha-2
  },
  mismatch_policy: 'review', // 'report' (default): reported, outcome unchanged
                             // 'review': any mismatch goes to your review queue (reason data_mismatch)
});

// Later, on the result:
const dm = result.checks.dataMatch;
if (dm?.passed) {
  // every field you sent matched the document
}
// dm.fields.dateOfBirth is 'match' | 'mismatch' | 'not_on_document' | null
```

`checks.dataMatch` is `null` when the check was not performed (no `expected`,
no document read). Gate on `dm?.passed === true`; that fails closed.

## Webhooks (optional)

Webhooks are a **separate**, server-to-server channel from the browser
callback above. Use them for out-of-band notifications; the browser callback +
`getResult()` remains the primary flow.

**A reviewer's decision sends `review.approved` or `review.rejected`, and never
also `session.success` or `session.failed`.** Subscribe to both, or a person
whom a reviewer passed never gets in.

- `review.approved`: `event.data` is the same result as for `session.success`.
  Do the same checks on it.
- `review.rejected` comes for a refusal and for new photos. Read
  `event.data.status`: `failed` is a refusal, `awaiting_retake` is not. If the
  person has left the page, start a new verification.
- Find the person with `data.external_user_id`, or the session with `data.token`.
- `session.expired` comes when nobody decides in time, and also when the new
  photos never came.
- A person can have more than one session. A yes for any of them counts, also for
  an older one. An expired or canceled session never takes access away, and a
  fail does so only when it is about the newest session and came after the yes.

Verify webhook signatures using HMAC-SHA256 with constant-time comparison.

```typescript
import { SessionResult } from '@xident/node';

// Express.js example: use the raw body. Never put app.use(express.json()) before
// this route: it reads the body first, and every signature check fails.
app.post('/webhooks/xident', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = xident.webhooks.constructEvent(
      req.body.toString(),
      req.headers['x-xident-signature'] as string,
      process.env.XIDENT_WEBHOOK_SECRET!,
    );

    switch (event.type) {
      case 'session.success':
      case 'review.approved': { // a reviewer's pass: no session.success follows
        // The webhook is signed, so its data can be trusted. Still check the
        // user, the age and the website, as on the callback.
        const result = SessionResult.fromObject(event.data);
        const forThisWebsite = result.websitePublicKey === null || result.websitePublicKey === OUR_PUBLIC_KEY;
        if (result.externalUserId && result.provesAge(REQUIRED_MIN_AGE) && forThisWebsite) {
          // mark result.externalUserId as age-verified
        }
        break;
      }
      case 'session.failed':
        // Handle failure
        break;
      case 'review.rejected':
        if (event.data.status === 'awaiting_retake') {
          // New photos needed, not a refusal: let the person verify again
        } else {
          // Refused by the reviewer: handle it like session.failed
        }
        break;
      case 'session.canceled':
        // Handle cancellation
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

## Face 2FA

Standalone face-based second factor for your users. Both mutating calls are
**async**: they return a challenge in `processing` status and you poll
`getStatus()` for the pass/fail verdict. The API returns pass/fail only —
never confidence scores or biometric data.

Your users are per website: a secret key registers, verifies, reads and
deletes only the users of its own website (project). Agent credentials (`ak_`,
`xat_`) cannot use face 2FA: verify and the user lookup answer
`403 AGENT_KEY_CANNOT_USE_FACE_2FA`, register and delete answer
`403 AGENT_KEY_FORBIDDEN`, and the status of a challenge answers `404` (only
a challenge created before this change, in December 2026, can still be
read, for 30 days).

```typescript
// 1. Enroll a face for one of your users (free of charge)
const enroll = await xident.face2fa.register({
  user_id: 'user_123',          // YOUR identifier, opaque to Xident
  image: base64Selfie,          // base64-encoded face image
});

// 2. Later, at login: verify a fresh selfie against the enrolled face
const challenge = await xident.face2fa.verify({
  user_id: 'user_123',
  image: base64LoginSelfie,
});

// 3. Poll for the verdict
const status = await xident.face2fa.getStatus(challenge.challengeId);

status.isProcessing() // still working — keep polling
status.isTerminal()   // completed | failed | expired
status.hasPassed()    // the check to gate on
status.kind           // "enroll" | "verify"
status.failureReason  // "invalid_image" | "no_face_detected" | "not_enrolled"
                      // | "face_mismatch" | "blacklist_match" | "expired"
                      // | "internal_error" | null
```

### `face2fa.getUser(userId)` / `face2fa.deleteUser(userId)`

```typescript
const info = await xident.face2fa.getUser('user_123');
// info.enrolled    — whether the user has a face enrolled
// info.enrolledAt  — when, or null

await xident.face2fa.deleteUser('user_123'); // GDPR hard delete, idempotent
```

## Blacklist

Your website's face deny list. Each entry belongs to one website (project):
the website of the session it came from, or of the key that added the image.
A blacklisted face fails any future verification on that website with reason
`blacklist_match`. `list()` and `remove()` see only your own website's
entries. An agent credential (`ak_`, `xat_`) gets `403 AGENT_KEY_FORBIDDEN`
on every blacklist call, `list()` included. Entries are added by **session**
or **image** only; embeddings are derived server-side and never leave the
server. Additions are async — the entry appears in `list()` once processed.

```typescript
// Blacklist the person from one of your completed verification sessions.
// It must be terminal, and its face embedding still kept by your data
// retention setting (at most 12 months, a period fixed when the embedding
// is stored). Without a stored embedding (for example with 0 days),
// blacklisting works only while the session's selfie is still stored
// (deleted within 24 hours of upload; about 23 hours by default), and only
// if the session took a selfie.
await xident.blacklist.addBySession({
  session_token: 'xvs_...',
  reason: 'chargeback fraud',
}); // → { status: "processing" }

// Or blacklist the face in an image you supply:
await xident.blacklist.addByImage({
  image: base64Image,
  reason: 'known fraudster',
}); // → { status: "processing" }

// List entries (paginated, newest first):
const page = await xident.blacklist.list({ page: 1, per_page: 20 });
for (const entry of page.entries) {
  console.log(entry.id, entry.reason, entry.source, entry.createdAt);
}
console.log(page.pagination.total, 'entries in', page.pagination.totalPages, 'pages');

// Un-ban (the audit record survives server-side):
await xident.blacklist.remove(entryId); // → { message: "blacklist entry removed" }
```

## Error Handling

All errors extend `XidentError` with `errorCode`, `requestId`, and `httpStatus`.

```typescript
import { Xident, XidentError, AuthenticationError, RateLimitError } from '@xident/node';

try {
  await xident.verification.init({ callback_url: '...', user_id: 'user_123', min_age: 18 });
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

Error codes of `verification.init()`:

| Code | Error Class | When |
|---|---|---|
| `INVALID_REQUEST` | `ValidationError` (400) | `callback_url`, `user_id` or `purpose` is not a string (the API's JSON decoder refuses the body). The SDK refuses it before sending. |
| `MISSING_CALLBACK_URL` | `ValidationError` (400) | No `callback_url`. The SDK refuses it before sending. |
| `MISSING_USER_ID` | `ValidationError` (400) | No `user_id`, or only spaces. The SDK refuses it before sending. |
| `INVALID_PURPOSE` | `ValidationError` (400) | A `purpose` other than `age_verification` or `id_verification`. The SDK refuses it before sending, before it looks at `min_age`. |
| `INVALID_MIN_AGE` | `ValidationError` (400) | An age verification with a `min_age` that is set but is not a whole number from 12 to 25, or an ID verification with a `min_age` other than 0: the SDK refuses it before sending. An age verification with no `min_age` (or 0) on a website that is not in Auto Mode: the API refuses it. |
| `INVALID_VERIFICATION_MODE` | `ValidationError` (400) | `purpose: 'id_verification'` with `verification_mode: 'facial'`. The SDK refuses it before sending. |
| `INVALID_LIVENESS_DIFFICULTY` | `ValidationError` (400) | A `liveness_difficulty` other than `easy`, `medium` or `hard`. |
| `INVALID_USER_ID` | `ValidationError` (400) | A `user_id` that starts like a Xident key or token. |
| `IDEMPOTENCY_KEY_MISMATCH` | `ValidationError` (422) | An `Idempotency-Key` header reused with a different request body. |
| `SECRET_KEY_REQUIRED` | `AuthenticationError` (403) | The request was made with a public key. |

When the SDK refuses a call, no request is sent and `requestId` is `null`.

## Requirements

- Node.js 18+ (uses native `fetch`)
- TypeScript 5.5+ (optional but recommended)

## License

MIT
