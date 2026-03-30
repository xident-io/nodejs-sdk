/**
 * Fastify integration example
 *
 * Install: npm install fastify @xident/node
 * Run: npx tsx examples/fastify.ts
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

// Create a verification session
fastify.post('/api/verify', async (request, reply) => {
  const body = request.body as { min_age?: number; user_id?: string };

  try {
    const init = await xident.verification.init({
      callback_url: 'https://your-site.com/webhooks/xident',
      min_age: body.min_age ?? 18,
      success_url: 'https://your-site.com/verified',
      failed_url: 'https://your-site.com/failed',
      user_id: body.user_id,
    });

    return { token: init.token, verifyUrl: init.verifyUrl };
  } catch (err) {
    if (err instanceof RateLimitError) {
      return reply.status(429).send({
        error: 'Rate limited',
        retryAfter: err.retryAfter,
      });
    }
    if (err instanceof ValidationError) {
      return reply.status(400).send({ error: err.message });
    }
    throw err;
  }
});

// Check verification result
fastify.get<{ Params: { token: string } }>('/api/verify/:token', async (request, reply) => {
  try {
    const result = await xident.verification.getResult(request.params.token);

    return {
      verified: result.isVerified(),
      status: result.status,
      ageBracket: result.ageBracket(),
      method: result.method(),
    };
  } catch (err) {
    if (err instanceof NotFoundError) {
      return reply.status(404).send({ error: 'Token not found' });
    }
    if (err instanceof XidentError) {
      return reply.status(err.httpStatus || 500).send({ error: err.message });
    }
    throw err;
  }
});

// Webhook endpoint — use raw body for signature verification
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
      case 'verification.completed':
        // Update user record
        break;
      case 'verification.failed':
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
