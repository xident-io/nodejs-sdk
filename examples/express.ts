/**
 * Express.js integration example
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
  XidentError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from '@xident/node';

const app = express();
const xident = new Xident(process.env['XIDENT_SECRET_KEY'] ?? 'sk_test_xxx');

const APP_URL = process.env['APP_URL'] ?? 'https://your-site.com';

// 1. Create a verification session.
//    callback_url points to a GET route we own (NOT the webhook endpoint).
app.use(express.json());

app.post('/api/verify', async (req, res) => {
  try {
    const init = await xident.verification.init({
      callback_url: `${APP_URL}/verify/callback`,
      // 12 to 25; Xident rounds it up to 12, 15, 18, 21 or 25 (19 is enforced as 21).
      min_age: req.body.min_age ?? 18,
      // Required: your own identifier for this person. In a real app, take it
      // from your login session, not from the request body.
      user_id: req.body.user_id,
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
//    Read the xtk_ result token and re-verify it server-side.
app.get('/verify/callback', async (req, res) => {
  const status = String(req.query['status'] ?? '');
  const token = String(req.query['token'] ?? ''); // xtk_ result token
  const userId = req.query['user_id'] ? String(req.query['user_id']) : undefined;

  if (status === 'canceled') {
    return res.redirect('/verify/canceled');
  }

  try {
    const result = await xident.verification.getResult(token);

    if (result.isVerified()) {
      // e.g. mark `userId` verified in your database
      console.log('Verified user:', userId, 'bracket:', result.ageBracket());
      return res.redirect('/verified');
    }
    return res.redirect('/failed');
  } catch (err) {
    if (err instanceof NotFoundError) {
      return res.status(404).send('Result token not found');
    }
    if (err instanceof XidentError) {
      return res.status(err.httpStatus || 500).send(err.message);
    }
    return res.status(500).send('Internal server error');
  }
});

// ---------------------------------------------------------------------------
// OPTIONAL: Webhooks — a separate server-to-server notification channel.
// This is NOT the browser callback above. Use raw body for signature checks.
// ---------------------------------------------------------------------------
app.post('/webhooks/xident', express.raw({ type: 'application/json' }), (req, res) => {
  const signature = req.headers['x-xident-signature'] as string;
  const secret = process.env['XIDENT_WEBHOOK_SECRET'] ?? '';

  try {
    const event = xident.webhooks.constructEvent(req.body.toString(), signature, secret);

    switch (event.type) {
      case 'session.success':
        console.log('User verified! Session:', event.data['token']);
        break;
      case 'session.failed':
        console.log('Verification failed:', event.data['token']);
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
