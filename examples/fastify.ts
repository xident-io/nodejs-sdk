/**
 * Fastify integration example
 *
 * This example needs version 3.5.0 or later of this package.
 *
 * Install: npm install fastify @xident/node
 * Run: npx tsx examples/fastify.ts
 *
 * Primary flow:
 *   1. POST /api/verify      -> create session, return verifyUrl
 *   2. (browser completes the widget)
 *   3. GET  /verify/callback -> widget redirects the browser here with
 *                               ?status&token&user_id; we verify server-side
 *
 * The webhook route (bottom) is an OPTIONAL, separate server-to-server channel.
 */
import Fastify, { type FastifyRequest } from 'fastify';
import {
  Xident,
  SessionResult,
  RateLimitError,
  SessionStatus,
  ValidationError,
} from '@xident/node';

const fastify = Fastify({ logger: true });
const xident = new Xident(process.env['XIDENT_SECRET_KEY'] ?? 'sk_test_xxx');

const APP_URL = process.env['APP_URL'] ?? 'https://your-site.com';

// The age YOUR site requires: 12 to 25. Checked exactly on a document (19 stays 19); the camera
// check starts from the next of 12, 15, 18, 21 or 25 at or above it.
// It is a server setting: never take it from the
// request, or the visitor could send 12.
const REQUIRED_MIN_AGE = 18;

/**
 * The signed-in user, from YOUR login session. This example expects your auth
 * plugin (@fastify/passport, @fastify/jwt, a session plugin, ...) to set
 * `request.user`. Never take the user id from the body or the query string.
 */
function currentUserId(request: FastifyRequest): string | null {
  const user = (request as FastifyRequest & { user?: { id?: string } }).user;
  return user?.id ?? null;
}

// 1. Create a verification session.
//    callback_url points to a GET route we own (NOT the webhook endpoint).
fastify.post('/api/verify', async (request, reply) => {
  const userId = currentUserId(request);
  if (!userId) {
    return reply.status(401).send({ error: 'Sign in first' });
  }

  try {
    const init = await xident.verification.init({
      callback_url: `${APP_URL}/verify/callback`,
      min_age: REQUIRED_MIN_AGE, // the server's setting, not the request's
      user_id: userId,           // the signed-in user, not the request's
    });

    // init.token is the xit_ init token (only used to build verifyUrl).
    return { token: init.token, verifyUrl: init.verifyUrl };
  } catch (err) {
    if (err instanceof RateLimitError) {
      return reply.status(429).send({ error: 'Rate limited', retryAfter: err.retryAfter });
    }
    if (err instanceof ValidationError) {
      return reply.status(400).send({ error: err.message });
    }
    throw err;
  }
});

// 3. Callback route — the widget redirects the BROWSER here (a GET, not a
//    webhook) with ?status=success|failed|canceled&token=xtk_...&user_id=...
//    (and xident_review=pending while a person still checks the document).
//    Read the xtk_ result token and re-verify it server-side. The status and
//    user_id in the URL are hints only: anyone can edit a URL.
fastify.get<{
  Querystring: { status?: string; token?: string };
}>('/verify/callback', async (request, reply) => {
  const userId = currentUserId(request);
  if (!userId) {
    return reply.redirect('/login');
  }
  const { status, token } = request.query;

  if (!token) {
    return reply.redirect('/verify/canceled'); // no check was started
  }

  let result: SessionResult;
  try {
    result = await xident.verification.getResult(token); // xtk_ result token
  } catch (err) {
    // Nobody knows yet how it ended, so say neither "failed" nor "under review".
    request.log.error(err, 'could not read the Xident result');
    return reply.status(503).send({
      error: 'We cannot read your result right now. Please open this page again in a few minutes.',
    });
  }

  // Ask first whose result it is: a token copied from somebody else's callback
  // can be a real success, or a real review, for somebody else.
  if (result.externalUserId !== userId) {
    return reply.status(403).send({ error: 'This result belongs to somebody else.' });
  }
  // Grant access only when it proves the age this site requires (false for an
  // ID-only result, and for a weaker 18+ result when you require 21).
  if (result.provesAge(REQUIRED_MIN_AGE)) {
    // e.g. mark `userId` age-verified in your database
    request.log.info({ userId, bracket: result.ageBracket() }, 'user verified');
    return reply.redirect('/verified');
  }
  // A person still checks the document. Do not start a new verification: the
  // decision comes as the webhook review.approved or review.rejected.
  if (result.status === SessionStatus.PendingTenantReview) {
    return reply.redirect('/verify/under-review');
  }
  // The reviewer asked for new photos. That is not a refusal: let the person
  // start a new verification.
  if (result.status === SessionStatus.AwaitingRetake) {
    return reply.redirect('/verify/again');
  }
  // The status only picks the page. The result is read on "canceled" too: a
  // reviewer may have passed the document after the person left.
  return reply.redirect(status === 'canceled' ? '/verify/canceled' : '/failed');
});

// ---------------------------------------------------------------------------
// OPTIONAL: Webhook — a separate server-to-server notification channel.
// This is NOT the browser callback above. The signature covers the exact bytes
// that Xident sent, so this route must get the body as text:
// JSON.stringify(request.body) can differ from it, for example at an "&".
// register() keeps the parser to this route. The others still get parsed JSON.
// ---------------------------------------------------------------------------
fastify.register(async (webhooks) => {
  webhooks.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    done(null, body);
  });

  webhooks.post('/webhooks/xident', async (request, reply) => {
    const signature = request.headers['x-xident-signature'] as string;
    const secret = process.env['XIDENT_WEBHOOK_SECRET'] ?? '';

    try {
      const event = xident.webhooks.constructEvent(request.body as string, signature, secret);

      fastify.log.info({ type: event.type, data: event.data }, 'Webhook received');

      switch (event.type) {
        case 'session.success':
        case 'review.approved': { // a reviewer's pass: no session.success follows
          // Signed by Xident, so its data can be trusted. Check the age anyway:
          // a success for an ID verification proves no age.
          const result = SessionResult.fromObject(event.data);
          if (result.externalUserId && result.provesAge(REQUIRED_MIN_AGE)) {
            // mark result.externalUserId as age-verified
          }
          break;
        }
        case 'session.failed':
          // Handle failure
          break;
        case 'review.rejected':
          if (event.data['status'] === 'awaiting_retake') {
            // New photos needed, not a refusal: let the person verify again
          } else {
            // Refused by the reviewer: handle it like session.failed
          }
          break;
      }

      return { received: true };
    } catch {
      return reply.status(400).send({ error: 'Invalid webhook' });
    }
  });
});

fastify.listen({ port: 3000, host: '0.0.0.0' }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  console.log('Fastify server running on http://localhost:3000');
});
