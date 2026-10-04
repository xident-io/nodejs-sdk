/**
 * Fastify integration example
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
import Fastify from 'fastify';
import {
  Xident,
  XidentError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from '@xident/node';

const fastify = Fastify({ logger: true });
const xident = new Xident(process.env['XIDENT_SECRET_KEY'] ?? 'sk_test_xxx');

const APP_URL = process.env['APP_URL'] ?? 'https://your-site.com';

// 1. Create a verification session.
//    callback_url points to a GET route we own (NOT the webhook endpoint).
fastify.post('/api/verify', async (request, reply) => {
  const body = request.body as { min_age?: number; user_id: string };

  try {
    const init = await xident.verification.init({
      callback_url: `${APP_URL}/verify/callback`,
      // 12 to 25; Xident rounds it up to 12, 15, 18, 21 or 25 (19 is enforced as 21).
      min_age: body.min_age ?? 18,
      // Required: your own identifier for this person. In a real app, take it
      // from your login session, not from the request body.
      user_id: body.user_id,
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
//    Read the xtk_ result token and re-verify it server-side.
fastify.get<{
  Querystring: { status?: string; token?: string; user_id?: string };
}>('/verify/callback', async (request, reply) => {
  const { status, token, user_id } = request.query;

  if (status === 'canceled') {
    return reply.redirect('/verify/canceled');
  }

  try {
    const result = await xident.verification.getResult(token ?? ''); // xtk_ result token

    if (result.isVerified()) {
      // e.g. mark `user_id` verified in your database
      request.log.info({ user_id, bracket: result.ageBracket() }, 'user verified');
      return reply.redirect('/verified');
    }
    return reply.redirect('/failed');
  } catch (err) {
    if (err instanceof NotFoundError) {
      return reply.status(404).send({ error: 'Result token not found' });
    }
    if (err instanceof XidentError) {
      return reply.status(err.httpStatus || 500).send({ error: err.message });
    }
    throw err;
  }
});

// ---------------------------------------------------------------------------
// OPTIONAL: Webhook — a separate server-to-server notification channel.
// This is NOT the browser callback above. Use raw body for signature checks.
// ---------------------------------------------------------------------------
fastify.post('/webhooks/xident', {
  config: { rawBody: true },
}, async (request, reply) => {
  const signature = request.headers['x-xident-signature'] as string;
  const secret = process.env['XIDENT_WEBHOOK_SECRET'] ?? '';
  const rawBody = typeof request.body === 'string'
    ? request.body
    : JSON.stringify(request.body);

  try {
    const event = xident.webhooks.constructEvent(rawBody, signature, secret);

    fastify.log.info({ type: event.type, data: event.data }, 'Webhook received');

    switch (event.type) {
      case 'session.success':
        // Update user record
        break;
      case 'session.failed':
        // Handle failure
        break;
    }

    return { received: true };
  } catch {
    return reply.status(400).send({ error: 'Invalid webhook' });
  }
});

fastify.listen({ port: 3000, host: '0.0.0.0' }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  console.log('Fastify server running on http://localhost:3000');
});
