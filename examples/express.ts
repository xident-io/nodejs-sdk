/**
 * Express.js integration example
 *
 * This example needs version 3.5.0 or later of this package.
 *
 * Install: npm install express @xident/node
 * Run: npx tsx examples/express.ts
 *
 * Primary flow:
 *   1. POST /api/verify         -> create session, return verifyUrl
 *   2. (browser visits verifyUrl, completes the widget)
 *   3. GET  /verify/callback    -> widget redirects the browser here with
 *                                  ?status&token&user_id; we verify server-side
 *
 * Webhooks (bottom of file) are an OPTIONAL, separate server-to-server channel.
 */
import express from 'express';
import {
  Xident,
  SessionResult,
  AuthenticationError,
  RateLimitError,
  SessionStatus,
  ValidationError,
} from '@xident/node';

const app = express();
const xident = new Xident(process.env['XIDENT_SECRET_KEY'] ?? 'sk_test_xxx');

const APP_URL = process.env['APP_URL'] ?? 'https://your-site.com';

// The age YOUR site requires: 12 to 25. Checked exactly on a document (19 stays 19); the camera
// check starts from the next of 12, 15, 18, 21 or 25 at or above it.
// It is a server setting: never take it from the
// request, or the visitor could send 12.
const REQUIRED_MIN_AGE = 18;

/**
 * The signed-in user, from YOUR login session. This example expects your auth
 * middleware (Passport, express-session, a JWT check, ...) to set `req.user`.
 * Never take the user id from the request body or the query string: the
 * verification would then be recorded for whoever the browser names.
 */
function currentUserId(req: express.Request): string | null {
  const user = (req as express.Request & { user?: { id?: string } }).user;
  return user?.id ?? null;
}

// 1. Create a verification session.
//    callback_url points to a GET route we own (NOT the webhook endpoint).
app.post('/api/verify', async (req, res) => {
  const userId = currentUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Sign in first' });
  }

  try {
    const init = await xident.verification.init({
      callback_url: `${APP_URL}/verify/callback`,
      min_age: REQUIRED_MIN_AGE, // the server's setting, not the request's
      user_id: userId,           // the signed-in user, not the request's
    });

    // Redirect the browser to init.verifyUrl (init.token is the xit_ init
    // token — only used to build this URL; never passed to getResult()).
    res.json({ token: init.token, verifyUrl: init.verifyUrl });
  } catch (err) {
    if (err instanceof RateLimitError) {
      res.status(429).json({ error: 'Rate limited', retryAfter: err.retryAfter });
    } else if (err instanceof AuthenticationError) {
      res.status(500).json({ error: 'API key configuration error' });
    } else if (err instanceof ValidationError) {
      res.status(400).json({ error: err.message });
    } else {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

// 3. Callback route — the widget redirects the BROWSER here (a GET, not a
//    webhook) with ?status=success|failed|canceled&token=xtk_...&user_id=...
//    (and xident_review=pending while a person still checks the document).
//    Read the xtk_ result token and re-verify it server-side. The status and
//    user_id in the URL are hints only: anyone can edit a URL.
app.get('/verify/callback', async (req, res) => {
  const userId = currentUserId(req);
  if (!userId) {
    return res.redirect('/login');
  }
  const status = String(req.query['status'] ?? '');
  const token = String(req.query['token'] ?? ''); // xtk_ result token

  if (!token) {
    return res.redirect('/verify/canceled'); // no check was started
  }

  let result: SessionResult;
  try {
    result = await xident.verification.getResult(token);
  } catch (err) {
    // Nobody knows yet how it ended, so say neither "failed" nor "under review".
    console.error('Could not read the Xident result:', err);
    return res.status(503).send('We cannot read your result right now. Please open this page again in a few minutes.');
  }

  // Ask first whose result it is: a token copied from somebody else's callback
  // can be a real success, or a real review, for somebody else.
  if (result.externalUserId !== userId) {
    return res.status(403).send('This result belongs to somebody else.');
  }
  // Grant access only when it proves the age this site requires (false for an
  // ID-only result, which has no age gate, and for a weaker 18+ result when
  // you require 21).
  if (result.provesAge(REQUIRED_MIN_AGE)) {
    // e.g. mark `userId` age-verified in your database
    console.log('Verified user:', userId, 'bracket:', result.ageBracket());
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
  // The status only picks the page. The result is read on "canceled" too: a
  // reviewer may have passed the document after the person left.
  return res.redirect(status === 'canceled' ? '/verify/canceled' : '/failed');
});

// ---------------------------------------------------------------------------
// OPTIONAL: Webhooks — a separate server-to-server notification channel.
// This is NOT the browser callback above. The signature covers the exact bytes
// that Xident sent, so this route needs the raw body. Never put
// app.use(express.json()) before it: that reads the body first, and every
// signature check fails. Give express.json() to the routes that need it.
// ---------------------------------------------------------------------------
app.post('/webhooks/xident', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.headers['x-xident-signature'] as string;
  const secret = process.env['XIDENT_WEBHOOK_SECRET'] ?? '';

  try {
    const event = xident.webhooks.constructEvent(req.body.toString(), signature, secret);

    switch (event.type) {
      case 'session.success':
      case 'review.approved': { // a reviewer's pass: no session.success follows
        // Signed by Xident, so its data can be trusted. Check the age anyway:
        // a success for an ID verification proves no age.
        const result = SessionResult.fromObject(event.data);
        if (result.externalUserId && result.provesAge(REQUIRED_MIN_AGE)) {
          console.log('User age-verified:', result.externalUserId);
        }
        break;
      }
      case 'session.failed':
        console.log('Verification failed:', event.data['token']);
        break;
      case 'review.rejected':
        if (event.data['status'] === 'awaiting_retake') {
          console.log('New photos needed, not a refusal:', event.data['external_user_id']);
        } else {
          console.log('Refused by a reviewer:', event.data['external_user_id']);
        }
        break;
      case 'session.expired':
        console.log('Session expired:', event.data['token']);
        break;
    }

    res.json({ received: true });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(400).json({ error: 'Invalid webhook' });
  }
});

app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});
