/**
 * Next.js App Router integration example
 *
 * Place this file at: app/api/xident/route.ts
 *
 * Environment variables needed:
 *   XIDENT_SECRET_KEY=sk_live_xxx
 *   XIDENT_WEBHOOK_SECRET=whsec_xxx
 *   NEXT_PUBLIC_APP_URL=https://your-site.com
 *
 * Flow:
 *   1. POST /api/xident            -> create session, return verifyUrl
 *   2. (browser completes the widget)
 *   3. GET  /verify/callback       -> widget redirects the BROWSER here with
 *                                     ?status&token&user_id (see block below)
 *
 * The webhook handler (bottom) is an OPTIONAL, separate server-to-server channel.
 */
import { NextRequest, NextResponse } from 'next/server';
import { Xident, AuthenticationError, RateLimitError, ValidationError } from '@xident/node';

const xident = new Xident(process.env.XIDENT_SECRET_KEY!);

// POST /api/xident — Create a verification session
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const init = await xident.verification.init({
      // A GET route the browser is redirected to (NOT the webhook endpoint).
      callback_url: `${process.env.NEXT_PUBLIC_APP_URL}/verify/callback`,
      // 12 to 25; Xident rounds it up to 12, 15, 18, 21 or 25 (19 is enforced as 21).
      min_age: body.minAge ?? 18,
      // Required: your own identifier for this person. In a real app, take it
      // from your login session, not from the request body.
      user_id: body.userId,
    });

    // init.token is the xit_ init token — only used to build verifyUrl.
    return NextResponse.json({
      token: init.token,
      verifyUrl: init.verifyUrl,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { error: 'Rate limited', retryAfter: err.retryAfter },
        { status: 429 },
      );
    }
    if (err instanceof AuthenticationError) {
      return NextResponse.json(
        { error: 'API key configuration error' },
        { status: 500 },
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Callback handler — place at: app/verify/callback/route.ts
 *
 * The widget redirects the BROWSER here (a GET, not a webhook) with query
 * params: ?status=success|failed|canceled&token=xtk_...&user_id=...
 * Read the xtk_ RESULT token and verify it server-side.
 *
 * import { NextRequest, NextResponse } from 'next/server';
 * import { Xident } from '@xident/node';
 *
 * const xident = new Xident(process.env.XIDENT_SECRET_KEY!);
 *
 * export async function GET(req: NextRequest) {
 *   const params = req.nextUrl.searchParams;
 *   const status = params.get('status');
 *   const token = params.get('token');   // xtk_ result token (NOT init.token)
 *   const userId = params.get('user_id');
 *   const base = process.env.NEXT_PUBLIC_APP_URL!;
 *
 *   if (status === 'canceled' || !token) {
 *     return NextResponse.redirect(`${base}/verify/canceled`);
 *   }
 *
 *   const result = await xident.verification.getResult(token);
 *   if (result.isVerified()) {
 *     // mark `userId` verified in your database
 *     return NextResponse.redirect(`${base}/verified`);
 *   }
 *   return NextResponse.redirect(`${base}/failed`);
 * }
 */

/**
 * OPTIONAL webhook handler — place at: app/api/xident/webhook/route.ts
 *
 * A separate server-to-server channel; NOT the browser callback above.
 *
 * export async function POST(req: NextRequest) {
 *   const body = await req.text();
 *   const signature = req.headers.get('x-xident-signature') ?? '';
 *
 *   try {
 *     const event = xident.webhooks.constructEvent(
 *       body,
 *       signature,
 *       process.env.XIDENT_WEBHOOK_SECRET!,
 *     );
 *
 *     switch (event.type) {
 *       case 'session.success':
 *         // Update user record in your database
 *         break;
 *       case 'session.failed':
 *         // Handle failure
 *         break;
 *     }
 *
 *     return NextResponse.json({ received: true });
 *   } catch {
 *     return NextResponse.json({ error: 'Invalid webhook' }, { status: 400 });
 *   }
 * }
 */
