/**
 * Express.js integration example
 *
 * Install: npm install express @xident/node
 * Run: npx tsx examples/express.ts
 */
import express from 'express';
import {
  Xident,
  XidentError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from '@xident/node';

const app = express();
const xident = new Xident(process.env['XIDENT_SECRET_KEY'] ?? 'sk_test_xxx');

// IMPORTANT: Use raw body for webhook signature verification
app.post('/webhooks/xident', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.headers['x-xident-signature'] as string;
  const secret = process.env['XIDENT_WEBHOOK_SECRET'] ?? '';

  try {
    const event = xident.webhooks.constructEvent(
      req.body.toString(),
      signature,
      secret,
    );

    console.log('Webhook event:', event.type);
    console.log('Event data:', event.data);

    switch (event.type) {
      case 'verification.completed':
        // User passed age verification
        console.log('User verified! Session:', event.data['session_id']);
        break;
      case 'verification.failed':
        // User failed verification
        console.log('Verification failed:', event.data['session_id']);
        break;
      case 'verification.expired':
        // Session expired without completion
        console.log('Session expired:', event.data['session_id']);
        break;
    }

    res.json({ received: true });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(400).json({ error: 'Invalid webhook' });
  }
});

app.use(express.json());

// Create a verification session
app.post('/api/verify', async (req, res) => {
  try {
    const init = await xident.verification.init({
      callback_url: 'https://your-site.com/webhooks/xident',
      min_age: req.body.min_age ?? 18,
      success_url: `https://your-site.com/verified?user=${req.body.user_id}`,
      failed_url: 'https://your-site.com/failed',
      user_id: req.body.user_id,
    });

    res.json({
      token: init.token,
      verifyUrl: init.verifyUrl,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      res.status(429).json({
        error: 'Rate limited',
        retryAfter: err.retryAfter,
      });
    } else if (err instanceof AuthenticationError) {
      res.status(500).json({ error: 'API key configuration error' });
    } else if (err instanceof ValidationError) {
      res.status(400).json({ error: err.message });
    } else {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

// Check verification result (server-side)
app.get('/api/verify/:token', async (req, res) => {
  try {
    const result = await xident.verification.getResult(req.params['token'] ?? '');

    res.json({
      verified: result.isVerified(),
      status: result.status,
      ageBracket: result.ageBracket(),
      method: result.method(),
    });
  } catch (err) {
    if (err instanceof NotFoundError) {
      res.status(404).json({ error: 'Token not found' });
    } else if (err instanceof XidentError) {
      res.status(err.httpStatus || 500).json({ error: err.message });
    } else {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});
